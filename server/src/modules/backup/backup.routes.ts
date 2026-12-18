import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../../middlewares/auth.middleware';
import { requirePermission } from '../../middlewares/rbac.middleware';
import { asyncHandler } from '../../utils/asyncHandler';
import { Errors } from '../../utils/errors';
import { recordSystemLog } from '../../utils/systemLog.util';
import {
  createBackupSnapshot,
  executeBackupRestore,
  previewBackupRestore,
  serializeBackupPayload,
} from './backup.service';
import { BackupFormat, RestoreMode } from './backup.types';

const router = Router();
router.use(authenticate);
router.use(requirePermission('system.backup_restore'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB (trên Vercel ưu tiên tải/upload .json.gz < 4.5MB)
});

router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const year = Number(req.query.year) || 2027;
    const format: BackupFormat = req.query.format === 'json' ? 'json' : 'gzip';
    const includeAuditLogs = req.query.includeAuditLogs !== 'false';

    const payload = await createBackupSnapshot({
      year,
      includeUsers: false,
      includeAuditLogs,
    });

    const buffer = serializeBackupPayload(payload, format);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const ext = format === 'gzip' ? 'json.gz' : 'json';
    const filename = `HRM_BACKUP_${year}_${dateStamp}.${ext}`;

    res.setHeader('X-Backup-Checksum', payload.checksum);
    res.setHeader('X-Backup-Schema-Version', String(payload.schemaVersion));
    res.setHeader(
      'Content-Type',
      format === 'gzip' ? 'application/gzip' : 'application/json; charset=utf-8'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await recordSystemLog({
      req,
      module: 'BACKUP',
      action: 'EXPORT_BACKUP',
      targetType: 'Backup',
      targetLabel: filename,
      summary: `Xuất file sao lưu ${filename} (${format}, năm ${year})`,
      metadata: { year, format, includeAuditLogs, checksum: payload.checksum },
    });
    res.send(buffer);
  })
);

router.post(
  '/restore/preview',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw Errors.validation('Vui lòng chọn file sao lưu (.json hoặc .json.gz).');
    }

    const preview = await previewBackupRestore(req.file.buffer);
    res.json({ success: true, data: preview });
  })
);

router.post(
  '/restore',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw Errors.validation('Vui lòng chọn file sao lưu (.json hoặc .json.gz).');
    }

    const rawMode = typeof req.body.mode === 'string' ? req.body.mode : 'MERGE_UPSERT';
    if (rawMode !== 'MERGE_UPSERT' && rawMode !== 'REPLACE_YEAR') {
      throw Errors.validation('Chế độ khôi phục không hợp lệ (chọn MERGE_UPSERT hoặc REPLACE_YEAR).');
    }
    const mode: RestoreMode = rawMode;
    const confirmText = typeof req.body.confirmText === 'string' ? req.body.confirmText : undefined;

    const result = await executeBackupRestore({
      buffer: req.file.buffer,
      mode,
      confirmText,
    });

    await recordSystemLog({
      req,
      module: 'BACKUP',
      action: 'RESTORE_BACKUP',
      severity: 'WARNING',
      targetType: 'Backup',
      targetLabel: req.file.originalname,
      summary: `Khôi phục dữ liệu từ ${req.file.originalname} (chế độ ${mode})`,
      metadata: { mode, filename: req.file.originalname },
    });

    res.json({ success: true, data: result });
  })
);

export const backupRouter = router;
