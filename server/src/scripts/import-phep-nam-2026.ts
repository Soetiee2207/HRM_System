import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import { PrismaClient } from '@prisma/client';
import {
  buildPhepNamImportPlan,
  executePhepNamImportPlan,
} from '../utils/phepNamImport.util';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const DEFAULT_EXCEL_PATH = 'C:\\Users\\HRL.IT02\\Downloads\\PHÉP NĂM 2026.xlsx';

function parseArgs(argv: string[]) {
  let filePath = DEFAULT_EXCEL_PATH;
  let primaryYear = 2026;
  let syncYears: number[] = [2026, 2027];
  let apply = false;

  for (const arg of argv) {
    if (arg.startsWith('--file=')) {
      filePath = arg.slice('--file='.length).replace(/^["']|["']$/g, '');
    } else if (arg.startsWith('--year=')) {
      primaryYear = Number(arg.slice('--year='.length)) || 2026;
    } else if (arg.startsWith('--sync-years=')) {
      syncYears = arg
        .slice('--sync-years='.length)
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 2024 && n <= 2035);
    } else if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    }
  }

  return { filePath, primaryYear, syncYears, apply };
}

async function main() {
  const { filePath, primaryYear, syncYears, apply } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(filePath)) {
    throw new Error(`Không tìm thấy file Excel tại: ${filePath}`);
  }

  const prisma = new PrismaClient();
  try {
    console.log(`\n=== IMPORT PHÉP NĂM (${apply ? 'APPLY MODE' : 'DRY-RUN MODE'}) ===`);
    console.log(`File: ${filePath}`);
    console.log(`Năm chính: ${primaryYear} | Đồng bộ cấu hình năm: ${syncYears.join(', ')}`);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(filePath);

    const plan = await buildPhepNamImportPlan({
      prisma,
      workbook: wb,
      primaryYear,
      syncYears,
      createMissing: true,
    });

    console.log('\n--- TỔNG QUAN KẾ HOẠCH ---');
    console.log(`Sheet: ${plan.sheetName}`);
    console.log(`Tổng dòng đọc từ Excel: ${plan.totalDataRows}`);
    console.log(`Số caddie thường bị bỏ qua (chỉ giữ TBP/PBP): ${plan.skippedCaddiesCount}`);
    console.log(`Tổng nhân sự hợp lệ sau lọc: ${plan.acceptedRowsCount}`);
    console.log(`  -> Cập nhật NV hiện có (giữ UUID): ${plan.updateCount}`);
    console.log(`  -> Tạo mới NV: ${plan.createCount}`);
    console.log(`  -> Bỏ qua do thiếu Mã NV: ${plan.skippedMissingCodeCount}`);

    if (plan.duplicateCodesInFile.length > 0) {
      console.log(`\n[CẢNH BÁO] Trùng Mã NV trong file Excel: ${plan.duplicateCodesInFile.join(', ')}`);
    }
    if (plan.unknownDepts.length > 0) {
      console.log(`\n[CẢNH BÁO] Bộ phận chưa có trong DB (${plan.unknownDepts.length}):`, plan.unknownDepts);
    }
    if (plan.missingCodeRows.length > 0) {
      console.log(`\n[LƯU Ý] Dòng thiếu Mã NV (${plan.missingCodeRows.length}):`);
      for (const r of plan.missingCodeRows) {
        console.log(`  - Dòng ${r.excelRow}: ${r.fullName} (${r.deptCode}) | Mã cũ DB: ${r.matchedOldCode ?? 'Chưa có'}`);
      }
    }
    if (plan.missingContractDateRows.length > 0) {
      console.log(`\n[LƯU Ý] Dòng thiếu Ngày ký HĐLĐ (${plan.missingContractDateRows.length}):`);
      for (const r of plan.missingContractDateRows) {
        console.log(`  - Dòng ${r.excelRow}: [${r.employeeCode}] ${r.fullName} (${r.deptCode})`);
      }
    }
    if (plan.dbOnlyEmployees.length > 0) {
      console.log(`\n[ĐỐI CHIẾU] Nhân sự có trong DB nhưng không có trong sheet FULL (${plan.dbOnlyEmployees.length}):`);
      for (const e of plan.dbOnlyEmployees) {
        console.log(`  - [${e.employeeCode}] ${e.fullName} (${e.deptCode})`);
      }
    }

    console.log('\n--- MẪU KIỂM CHỨNG 8 NHÂN SỰ (GỒM BP.HCNS, BP.MUA HÀNG, BP.CADDIE) ---');
    const sampleItems = [
      ...plan.actions.filter((a) => a.deptCode === 'BP.HCNS').slice(0, 3),
      ...plan.actions.filter((a) => a.fullName.toLowerCase().includes('thu hằng')),
      ...plan.actions.filter((a) => a.deptCode === 'BP.Caddie'),
    ];
    for (const s of sampleItems.slice(0, 8)) {
      console.log(
        `  - ${s.action} | ${s.deptCode} | ${s.fullName} | ${s.oldEmployeeCode ?? 'NEW'} -> ${s.newEmployeeCode} | HĐLĐ: ${s.contractDateYMD ?? 'null'} | ${s.yearsOfService ?? '?'} năm => Thâm niên: +${s.seniorityDays ?? '?'} ngày | P.Tồn: ${s.carryOverDays}`
      );
    }

    if (!apply) {
      console.log('\n[DRY-RUN HOÀN TẤT] Chưa ghi vào DB. Chạy thêm cờ --apply để thực thi.');
      return;
    }

    const result = await executePhepNamImportPlan({
      prisma,
      plan,
      updatedById: null,
    });
    console.log('\n=== ĐÃ IMPORT THÀNH CÔNG VÀO DATABASE ===');
    console.log(result);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Lỗi import:', err);
  process.exit(1);
});
