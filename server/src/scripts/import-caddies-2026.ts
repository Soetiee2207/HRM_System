import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import { PrismaClient } from '@prisma/client';
import { applyCaddiesImport, parseCaddiesFromWorkbook } from '../utils/caddieImport.util';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const DEFAULT_EXCEL_PATH = 'C:\\Users\\HRL.IT02\\Downloads\\PHÉP NĂM 2026.xlsx';

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const fileArg = args.find((a) => a.startsWith('--file='));
  const filePath = fileArg
    ? fileArg.slice('--file='.length).replace(/^["']|["']$/g, '')
    : DEFAULT_EXCEL_PATH;

  if (!fs.existsSync(filePath)) {
    throw new Error(`Không tìm thấy file Excel tại: ${filePath}`);
  }

  console.log(`\n=== IMPORT CADDIE FULL-TIME & PART-TIME (${apply ? 'APPLY' : 'DRY-RUN'}) ===`);
  console.log(`File: ${filePath}`);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const parsed = parseCaddiesFromWorkbook(wb);

  console.log(`- Caddie Full-Time (Sheet FULL): ${parsed.fullTimeCaddies.length} người`);
  console.log(`- Caddie Part-Time (Sheet PART): ${parsed.partTimeCaddies.length} người`);
  console.log(`- Tổng cộng Caddie: ${parsed.fullTimeCaddies.length + parsed.partTimeCaddies.length} người`);
  console.log(`- Trùng số Caddie: ${parsed.duplicateCaddieNumbers.length}`);

  console.log('\nMẫu Caddie Full-Time (3 người đầu):');
  for (const c of parsed.fullTimeCaddies.slice(0, 3)) {
    console.log(
      `  Cad #${c.caddieNumber} | [${c.employeeCode}] ${c.fullName} | HĐLĐ: ${c.contractDateYMD} | P.Năm: ${c.annualEntitlement} | P.Tồn: ${c.carryOverDays}`
    );
  }
  console.log('Mẫu Caddie Part-Time (3 người đầu):');
  for (const c of parsed.partTimeCaddies.slice(0, 3)) {
    console.log(
      `  Cad #${c.caddieNumber} | [${c.employeeCode}] ${c.fullName} | P.Năm: ${c.annualEntitlement}`
    );
  }

  if (!apply) {
    console.log('\n[DRY-RUN] Chưa ghi DB. Chạy thêm --apply để thực thi.');
    return;
  }

  const prisma = new PrismaClient();
  try {
    const result = await applyCaddiesImport({
      prisma,
      parsed,
      primaryYear: 2026,
      syncYears: [2026, 2027],
      sampleCaddieNumber: '01',
      samplePin: '1234',
    });
    console.log('\n=== IMPORT CADDIE THÀNH CÔNG ===');
    console.log(result);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Lỗi import Caddie:', err);
  process.exit(1);
});
