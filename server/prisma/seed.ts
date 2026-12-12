import path from 'path';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_DEPARTMENTS,
  evaluateShift,
  mapLegacyOffCode,
  normalizeShiftCode,
} from '../src/utils/shiftFormula.util';
import { getWeekByNumber, parseYMD } from '../src/utils/week2027.util';
import { chunkArray } from '../src/utils/batch.util';

const prisma = new PrismaClient();

function extractTeamName(position: string): string | null {
  const match = position.match(/(Tổ\s+[^,]+(?:,\s*BVTV)?)/i);
  return match ? match[1].trim() : null;
}

function getCellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
  }
  return String(val).trim();
}

async function seed() {
  console.log('Bắt đầu khởi tạo dữ liệu HRM Đầm Vạc (2027)...');

  const seedAdminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@2027';
  const seedDeptPassword = process.env.SEED_DEPT_PASSWORD || 'Dept@2027';
  const adminPasswordHash = await bcrypt.hash(seedAdminPassword, 10);
  const managerPasswordHash = await bcrypt.hash(seedDeptPassword, 10);

  // 1. Tạo Admin mặc định
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@damvacgolf.vn' },
    update: { fullName: 'Quản trị viên Hệ thống', role: 'ADMIN', isActive: true },
    create: {
      email: 'admin@damvacgolf.vn',
      passwordHash: adminPasswordHash,
      fullName: 'Quản trị viên Hệ thống',
      role: 'ADMIN',
      departmentId: null,
      isActive: true,
    },
  });

  // 2. Tạo 11 Bộ phận (song song gọn nhẹ) & gom toàn bộ Quy tắc ca + Tài khoản Trưởng BP để batch insert
  const deptByCode = new Map<string, { id: string; code: string }>();
  const allShiftRules: Prisma.DepartmentShiftRuleCreateManyInput[] = [];
  const managerUsersToCreate: Prisma.UserCreateManyInput[] = [];

  for (const def of DEFAULT_DEPARTMENTS) {
    const dept = await prisma.department.upsert({
      where: { code: def.code },
      update: {
        name: def.name,
        extraLunchPerDay: def.extraLunchPerDay,
        extraDinnerPerDay: def.extraDinnerPerDay,
        sortOrder: def.sortOrder,
        isActive: true,
      },
      create: {
        code: def.code,
        name: def.name,
        extraLunchPerDay: def.extraLunchPerDay,
        extraDinnerPerDay: def.extraDinnerPerDay,
        sortOrder: def.sortOrder,
        isActive: true,
      },
    });
    deptByCode.set(dept.code, { id: dept.id, code: dept.code });

    def.rules.forEach((r, idx) => {
      allShiftRules.push({
        departmentId: dept.id,
        shiftCode: r.shiftCode,
        category: r.category,
        countsAsWork: r.countsAsWork,
        workDaysWeight: r.workDaysWeight,
        countsAsLunch: r.countsAsLunch,
        countsAsDinner: r.countsAsDinner,
        description: r.description ?? null,
        sortOrder: idx + 1,
      });
    });

    managerUsersToCreate.push({
      email: def.email,
      passwordHash: managerPasswordHash,
      fullName: def.code === 'BP.HCNS' ? 'Quản lý Phòng HCNS' : def.managerName,
      role: def.code === 'BP.HCNS' ? 'HR_MANAGER' : 'DEPARTMENT_MANAGER',
      departmentId: dept.id,
      isActive: true,
    });
  }

  const hcnsDept = deptByCode.get('BP.HCNS');
  if (hcnsDept) {
    await prisma.user.updateMany({
      where: { email: 'hcns@damvacgolf.vn' },
      data: { role: 'HR_MANAGER', departmentId: hcnsDept.id },
    });
  }

  const deptIds = Array.from(deptByCode.values()).map((d) => d.id);
  await prisma.$transaction(async (tx) => {
    await tx.departmentShiftRule.deleteMany({
      where: { departmentId: { in: deptIds } },
    });
    for (const chunk of chunkArray(allShiftRules, 500)) {
      await tx.departmentShiftRule.createMany({ data: chunk, skipDuplicates: true });
    }
    await tx.user.createMany({
      data: managerUsersToCreate,
      skipDuplicates: true,
    });
  });

  console.log(`Đã khởi tạo ${deptByCode.size} bộ phận + ${allShiftRules.length} quy tắc ca + 12 tài khoản.`);

  // 3. Gom nhân sự & lịch mẫu Tuần 01–02 năm 2027 để batch insert bằng createMany
  const sampleExcelPath = path.resolve(__dirname, '../../docs/samples/CA_TONG_MAU_TUAN_49_2026.xlsx');
  const week1 = getWeekByNumber(1, 2027)!;
  const week2 = getWeekByNumber(2, 2027)!;

  interface SeedEmpSpec {
    employeeCode: string;
    fullName: string;
    departmentId: string;
    departmentCode: string;
    teamName: string | null;
    position: string;
    includeInLunch: boolean;
    includeInDinner: boolean;
    sortOrder: number;
    sampleCodes: string[];
    compOffText: string;
    annualLeaveText: string;
    note: string;
  }

  const isNumericText = (s: string) => /^\d+(\.\d+)?$/.test(s.trim());
  const empSpecs: SeedEmpSpec[] = [];

  if (fs.existsSync(sampleExcelPath)) {
    console.log('Phát hiện file mẫu Excel thực tế -> Đang đọc danh sách nhân sự & lịch mẫu...');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(sampleExcelPath);
    const sheet = wb.worksheets[0];

    let empCounter = 1;
    const deptSortCounter = new Map<string, number>();

    for (let r = 10; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const fullName = getCellText(row.getCell(1));
      const bpCode = getCellText(row.getCell(2));
      const position = getCellText(row.getCell(3)) || 'Nhân viên';

      if (!fullName || !bpCode.startsWith('BP.')) continue;
      const dept = deptByCode.get(bpCode);
      if (!dept) continue;

      const sortOrder = (deptSortCounter.get(bpCode) ?? 0) + 1;
      deptSortCounter.set(bpCode, sortOrder);

      const empCode = `HRL${String(empCounter++).padStart(3, '0')}`;
      const includeInLunch = !(bpCode === 'BP.HCNS' && sortOrder === 1);

      const sampleCodes: string[] = [];
      for (let colIdx = 4; colIdx <= 10; colIdx++) {
        sampleCodes.push(mapLegacyOffCode(normalizeShiftCode(getCellText(row.getCell(colIdx)))));
      }

      const rawNb = getCellText(row.getCell(11));
      const rawNp = getCellText(row.getCell(12));
      const rawNote = getCellText(row.getCell(13));

      empSpecs.push({
        employeeCode: empCode,
        fullName,
        departmentId: dept.id,
        departmentCode: dept.code,
        teamName: extractTeamName(position),
        position,
        includeInLunch,
        includeInDinner: true,
        sortOrder,
        sampleCodes,
        compOffText: isNumericText(rawNb) ? rawNb : '',
        annualLeaveText: isNumericText(rawNp) ? rawNp : '',
        note: rawNote,
      });
    }
  } else {
    console.log('Không tìm thấy file Excel mẫu -> Khởi tạo 22 nhân sự mẫu (2 NV / bộ phận)...');
    let idx = 1;
    for (const def of DEFAULT_DEPARTMENTS) {
      const dept = deptByCode.get(def.code)!;
      for (let i = 1; i <= 2; i++) {
        const empCode = `HRL${String(idx++).padStart(3, '0')}`;
        empSpecs.push({
          employeeCode: empCode,
          fullName: i === 1 ? `Trưởng ${def.code}` : `Nhân viên ${def.code} ${i}`,
          departmentId: dept.id,
          departmentCode: dept.code,
          teamName: null,
          position: i === 1 ? 'TBP' : 'Nhân viên',
          includeInLunch: !(def.code === 'BP.HCNS' && i === 1),
          includeInDinner: true,
          sortOrder: i,
          sampleCodes: ['HC', 'HC', 'HC', 'HC', 'HC', 'HC', 'NT'],
          compOffText: '',
          annualLeaveText: '',
          note: '',
        });
      }
    }
  }

  // Batch create employees (skipDuplicates nếu đã tồn tại)
  const employeeCreateData: Prisma.EmployeeCreateManyInput[] = empSpecs.map((e) => ({
    employeeCode: e.employeeCode,
    fullName: e.fullName,
    departmentId: e.departmentId,
    teamName: e.teamName,
    position: e.position,
    includeInLunch: e.includeInLunch,
    includeInDinner: e.includeInDinner,
    sortOrder: e.sortOrder,
    status: 'ACTIVE',
    employmentType: 'FULL_TIME',
    joinDate: parseYMD('2026-01-01'),
    contractDate: parseYMD('2026-01-01'),
  }));

  for (const chunk of chunkArray(employeeCreateData, 500)) {
    await prisma.employee.createMany({ data: chunk, skipDuplicates: true });
  }

  const dbEmployees = await prisma.employee.findMany({
    where: { employeeCode: { in: empSpecs.map((e) => e.employeeCode) } },
    select: { id: true, employeeCode: true },
  });
  const empIdByCode = new Map(dbEmployees.map((e) => [e.employeeCode, e.id]));

  // Gom toàn bộ lịch FULL 7 NGÀY (Thứ 2 -> Chủ Nhật) của Tuần 01 & Tuần 02 vào mảng lớn
  const scheduleRows: Prisma.DailyScheduleCreateManyInput[] = [];
  const metaRows: Prisma.WeeklyEmployeeMetaCreateManyInput[] = [];

  for (const spec of empSpecs) {
    const employeeId = empIdByCode.get(spec.employeeCode);
    if (!employeeId) continue;

    const targetDays: Array<{ date: string; code: string }> = [];
    week1.days.forEach((d, idx) => {
      if (spec.sampleCodes[idx]) {
        targetDays.push({ date: d.date, code: spec.sampleCodes[idx] });
      }
    });
    week2.days.forEach((d, idx) => {
      if (spec.sampleCodes[idx]) {
        targetDays.push({ date: d.date, code: spec.sampleCodes[idx] });
      }
    });

    for (const item of targetDays) {
      const evaluated = evaluateShift({
        departmentCode: spec.departmentCode,
        rawShiftCode: item.code,
        includeInLunch: spec.includeInLunch,
        includeInDinner: spec.includeInDinner,
      });
      scheduleRows.push({
        employeeId,
        workDate: parseYMD(item.date),
        shiftCode: evaluated.normalizedCode,
        isWorking: evaluated.isWorking,
        workUnits: evaluated.workUnits,
        hasLunch: evaluated.hasLunch,
        hasDinner: evaluated.hasDinner,
        isManualMealOverride: false,
        updatedById: adminUser.id,
      });
    }

    if (spec.compOffText || spec.annualLeaveText || spec.note) {
      for (const wk of [week1.weekNumber, week2.weekNumber]) {
        metaRows.push({
          employeeId,
          year: 2027,
          weekNumber: wk,
          compOffText: spec.compOffText || null,
          annualLeaveText: spec.annualLeaveText || null,
          note: spec.note || null,
        });
      }
    }
  }

  const allSeededEmpIds = Array.from(empIdByCode.values());
  const allSeededDates = [...week1.days, ...week2.days].map((d) => parseYMD(d.date));

  await prisma.$transaction(async (tx) => {
    await tx.dailySchedule.deleteMany({
      where: {
        employeeId: { in: allSeededEmpIds },
        workDate: { in: allSeededDates },
      },
    });
    for (const chunk of chunkArray(scheduleRows, 500)) {
      await tx.dailySchedule.createMany({
        data: chunk,
        skipDuplicates: true,
      });
    }

    if (metaRows.length > 0) {
      await tx.weeklyEmployeeMeta.deleteMany({
        where: {
          employeeId: { in: allSeededEmpIds },
          year: 2027,
          weekNumber: { in: [week1.weekNumber, week2.weekNumber] },
        },
      });
      for (const chunk of chunkArray(metaRows, 500)) {
        await tx.weeklyEmployeeMeta.createMany({
          data: chunk,
          skipDuplicates: true,
        });
      }
    }
  });

  console.log(
    `Đã nạp thành công ${empSpecs.length} nhân sự, ${scheduleRows.length} ô lịch (Full 7 ngày Tuần 01–02/2027) & ${metaRows.length} dòng NB/NP!`
  );
  console.log('Seed hoàn tất!');
}

seed()
  .catch((e) => {
    console.error('Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
