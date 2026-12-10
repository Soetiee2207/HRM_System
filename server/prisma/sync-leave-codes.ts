import { Prisma, PrismaClient } from '@prisma/client';
import {
  DEFAULT_DEPARTMENTS,
  mapLegacyOffCode,
  STANDARD_OFF_CODES,
} from '../src/utils/shiftFormula.util';
import { chunkArray } from '../src/utils/batch.util';

const prisma = new PrismaClient();

async function syncLeaveCodes() {
  console.log('Bắt đầu đồng bộ 11 mã nghỉ chuẩn & ca đêm C lên Database...');

  // 1. Đồng bộ bảng DepartmentShiftRule cho 11 bộ phận chuẩn
  const dbDepartments = await prisma.department.findMany({
    select: { id: true, code: true },
  });
  const deptIdByCode = new Map(dbDepartments.map((d) => [d.code, d.id]));

  const defaultDeptIds: string[] = [];
  const rulesToInsert: Prisma.DepartmentShiftRuleCreateManyInput[] = [];

  for (const def of DEFAULT_DEPARTMENTS) {
    const deptId = deptIdByCode.get(def.code);
    if (!deptId) {
      console.warn(`Cảnh báo: Chưa tìm thấy bộ phận ${def.code} trong DB, bỏ qua sync rules.`);
      continue;
    }
    defaultDeptIds.push(deptId);
    def.rules.forEach((r, idx) => {
      rulesToInsert.push({
        departmentId: deptId,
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
  }

  await prisma.$transaction(async (tx) => {
    if (defaultDeptIds.length > 0) {
      await tx.departmentShiftRule.deleteMany({
        where: { departmentId: { in: defaultDeptIds } },
      });
      for (const chunk of chunkArray(rulesToInsert, 500)) {
        await tx.departmentShiftRule.createMany({
          data: chunk,
          skipDuplicates: true,
        });
      }
    }
  });

  console.log(
    `Đã cập nhật ${rulesToInsert.length} quy tắc ca/nghỉ chuẩn cho ${defaultDeptIds.length} bộ phận (gồm đúng ${STANDARD_OFF_CODES.length} mã nghỉ chuẩn + ca đêm C).`
  );

  // 2. Quy đổi an toàn dữ liệu lịch cũ trong daily_schedules mà không làm mất lịch đã nhập
  const distinctCodes = await prisma.dailySchedule.findMany({
    distinct: ['shiftCode'],
    select: { shiftCode: true },
  });

  const legacyMappings: Array<{ from: string; to: string }> = [];
  for (const item of distinctCodes) {
    const mapped = mapLegacyOffCode(item.shiftCode);
    if (mapped && mapped !== item.shiftCode) {
      legacyMappings.push({ from: item.shiftCode, to: mapped });
    }
  }

  let totalMigratedRows = 0;
  if (legacyMappings.length === 0) {
    console.log('Không phát hiện mã nghỉ cũ cần quy đổi trong daily_schedules.');
  } else {
    for (const m of legacyMappings) {
      const resNoOverride = await prisma.dailySchedule.updateMany({
        where: { shiftCode: m.from, isManualMealOverride: false },
        data: {
          shiftCode: m.to,
          isWorking: false,
          workUnits: 0,
          hasLunch: false,
          hasDinner: false,
        },
      });
      const resWithOverride = await prisma.dailySchedule.updateMany({
        where: { shiftCode: m.from, isManualMealOverride: true },
        data: {
          shiftCode: m.to,
          isWorking: false,
          workUnits: 0,
        },
      });
      const count = resNoOverride.count + resWithOverride.count;
      totalMigratedRows += count;
      console.log(`  - Quy đổi "${m.from}" -> "${m.to}": ${count} ô lịch`);
    }
  }

  console.log(`Hoàn tất đồng bộ DB! Tổng số ô lịch đã quy đổi sang mã chuẩn: ${totalMigratedRows}.`);
}

syncLeaveCodes()
  .catch((err) => {
    console.error('Lỗi khi đồng bộ mã nghỉ:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
