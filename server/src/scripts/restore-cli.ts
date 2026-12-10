import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const serverEnvPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath });
}
dotenv.config();

if (process.env.DIRECT_URL) {
  process.env.DATABASE_URL = process.env.DIRECT_URL;
}

function getArg(name: string, fallback?: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (hit) return hit.slice(prefix.length);
  return fallback;
}

async function main() {
  const fileArg = getArg('file');
  if (!fileArg) {
    console.error('Thiếu tham số --file=<đường_dẫn_file_backup>');
    process.exit(1);
  }

  const repoRoot = path.resolve(__dirname, '../../../');
  const filePath = path.isAbsolute(fileArg)
    ? fileArg
    : fs.existsSync(path.resolve(process.cwd(), fileArg))
      ? path.resolve(process.cwd(), fileArg)
      : path.resolve(repoRoot, fileArg);
  if (!fs.existsSync(filePath)) {
    console.error(`Không tìm thấy file: ${filePath}`);
    process.exit(1);
  }

  const rawMode = getArg('mode', 'MERGE_UPSERT');
  if (rawMode !== 'MERGE_UPSERT' && rawMode !== 'REPLACE_YEAR') {
    console.error('Tham số --mode phải là MERGE_UPSERT hoặc REPLACE_YEAR');
    process.exit(1);
  }
  const dryRun = process.argv.includes('--dry-run');
  const confirmText = getArg('confirm');

  const { prisma } = await import('../config/db');
  const { executeBackupRestore, previewBackupRestore } = await import(
    '../modules/backup/backup.service'
  );

  const buffer = fs.readFileSync(filePath);
  const preview = await previewBackupRestore(buffer);
  console.log('[restore-cli] Thông tin file sao lưu:');
  console.log(JSON.stringify(preview, null, 2));

  if (preview.checksumValid === false) {
    console.error('[restore-cli] Dừng: Checksum SHA-256 không khớp!');
    await prisma.$disconnect();
    process.exit(1);
  }

  if (dryRun) {
    console.log('[restore-cli] Chế độ --dry-run: Không ghi dữ liệu vào database.');
    await prisma.$disconnect();
    return;
  }

  const result = await executeBackupRestore({
    buffer,
    mode: rawMode,
    confirmText,
  });
  console.log('[restore-cli] Khôi phục hoàn tất:');
  console.log(JSON.stringify(result, null, 2));

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('[restore-cli] Lỗi:', err);
  process.exit(1);
});
