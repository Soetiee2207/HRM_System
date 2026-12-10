import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const serverEnvPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath });
}
dotenv.config();

// Ưu tiên DIRECT_URL khi chạy CLI để tránh giới hạn connection pooler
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
  const { prisma } = await import('../config/db');
  const { createBackupSnapshot, serializeBackupPayload } = await import(
    '../modules/backup/backup.service'
  );
  const { uploadBackupToGoogleDrive } = await import('./gdriveBackup.util');

  const year = Number(getArg('year', '2027')) || 2027;
  const outDirArg = getArg('out', 'backups')!;
  const repoRoot = path.resolve(__dirname, '../../../');
  const outDir = path.isAbsolute(outDirArg)
    ? outDirArg
    : path.resolve(repoRoot, outDirArg);
  const includeUsers = getArg('include-users', 'false') === 'true';
  const includeAuditLogs = getArg('include-audit-logs', 'true') !== 'false';
  const format = getArg('format', 'gzip') === 'json' ? 'json' : 'gzip';
  const uploadGdrive = getArg('upload-gdrive', 'false') === 'true';

  console.log(`[backup-cli] Đang tạo bản sao lưu năm ${year} (format=${format})...`);
  const payload = await createBackupSnapshot({
    year,
    includeUsers,
    includeAuditLogs,
  });

  const buffer = serializeBackupPayload(payload, format);
  fs.mkdirSync(outDir, { recursive: true });

  const now = new Date();
  const stamp = `${now.toISOString().slice(0, 10)}_${now.toISOString().slice(11, 16).replace(':', '')}`;
  const ext = format === 'gzip' ? 'json.gz' : 'json';
  const filename = `HRM_BACKUP_${year}_${stamp}.${ext}`;
  const outPath = path.join(outDir, filename);
  const shaPath = `${outPath}.sha256`;

  fs.writeFileSync(outPath, buffer);
  fs.writeFileSync(shaPath, `${payload.checksum}  ${filename}\n`, 'utf8');

  console.log(`[backup-cli] Đã lưu: ${outPath} (${(buffer.length / 1024).toFixed(1)} KB)`);
  console.log(`[backup-cli] Counts:`, JSON.stringify(payload.counts));
  console.log(`[backup-cli] SHA-256: ${payload.checksum}`);

  if (uploadGdrive) {
    const folderId = (process.env.GDRIVE_FOLDER_ID || process.env.GOOGLE_DRIVE_FOLDER_ID)?.trim();
    const clientId = (process.env.GDRIVE_CLIENT_ID || process.env.GOOGLE_DRIVE_CLIENT_ID)?.trim();
    const clientSecret = (
      process.env.GDRIVE_CLIENT_SECRET || process.env.GOOGLE_DRIVE_CLIENT_SECRET
    )?.trim();
    const refreshToken = (
      process.env.GDRIVE_REFRESH_TOKEN || process.env.GOOGLE_DRIVE_REFRESH_TOKEN
    )?.trim();
    const saJson = process.env.GDRIVE_SERVICE_ACCOUNT_JSON?.trim();

    const hasOAuth = !!(clientId && clientSecret && refreshToken);
    if (!folderId || (!hasOAuth && !saJson)) {
      console.log(
        '[backup-cli] Bỏ qua upload Google Drive (cần GDRIVE_FOLDER_ID + [GDRIVE_CLIENT_ID/SECRET/REFRESH_TOKEN hoặc GDRIVE_SERVICE_ACCOUNT_JSON]).'
      );
    } else {
      const res = await uploadBackupToGoogleDrive({
        folderId,
        clientId,
        clientSecret,
        refreshToken,
        serviceAccountJson: saJson,
        filename,
        contentType: format === 'gzip' ? 'application/gzip' : 'application/json',
        buffer,
        retentionDays: 30,
      });
      console.log(
        `[backup-cli] Đã upload Google Drive (fileId=${res.fileId}, phương thức=${hasOAuth ? 'OAuth2' : 'ServiceAccount'}, đã dọn ${res.deletedOldCount} bản cũ >30 ngày).`
      );
    }
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('[backup-cli] Lỗi:', err);
  process.exit(1);
});
