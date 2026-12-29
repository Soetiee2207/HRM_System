import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileArchive,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage, http } from '@/api/http';
import { formatDateTimeDMY } from '@/lib/dateFormat';
import { Badge, Button, Input, Label, Modal, Select } from '@/components/ui/primitives';

interface BackupCounts {
  departments: number;
  shiftRules: number;
  employees: number;
  users: number;
  schedules: number;
  weeklyMetas: number;
  weekLocks: number;
  scheduleAuditLogs: number;
  overtimeRecords?: number;
  timesheetEntries?: number;
  timesheetPeriodLocks?: number;
}

interface RestorePreviewData {
  schemaVersion: 1 | 2;
  exportedAt: string;
  year: number;
  checksum: string | null;
  checksumValid: boolean | null;
  fileCounts: BackupCounts;
  currentDbCounts: BackupCounts;
}

interface RestoreResultData {
  mode: 'MERGE_UPSERT' | 'REPLACE_YEAR';
  year: number;
  durationMs: number;
  restored: BackupCounts;
}

const COUNT_LABELS: Array<{ key: keyof BackupCounts; label: string }> = [
  { key: 'departments', label: 'Bộ phận' },
  { key: 'shiftRules', label: 'Quy tắc mã ca' },
  { key: 'employees', label: 'Nhân sự' },
  { key: 'schedules', label: 'Lịch ca theo ngày' },
  { key: 'weeklyMetas', label: 'Ghi chú / Meta tuần' },
  { key: 'weekLocks', label: 'Khóa tuần bộ phận' },
  { key: 'scheduleAuditLogs', label: 'Nhật ký chỉnh sửa (Audit Log)' },
  { key: 'overtimeRecords', label: 'Phiếu tăng ca làm việc' },
  { key: 'timesheetEntries', label: 'Bảng chấm công HCNS (ô ngày)' },
];

export function BackupRestoreModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'backup' | 'restore'>('backup');

  // Tab 1: Backup state
  const [year, setYear] = useState<number>(2027);
  const [format, setFormat] = useState<'gzip' | 'json'>('gzip');
  const [includeAuditLogs, setIncludeAuditLogs] = useState<boolean>(true);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [lastChecksum, setLastChecksum] = useState<string | null>(null);

  // Tab 2: Restore state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewing, setPreviewing] = useState<boolean>(false);
  const [preview, setPreview] = useState<RestorePreviewData | null>(null);
  const [restoreMode, setRestoreMode] = useState<'MERGE_UPSERT' | 'REPLACE_YEAR'>('MERGE_UPSERT');
  const [confirmText, setConfirmText] = useState<string>('');
  const [restoring, setRestoring] = useState<boolean>(false);
  const [restoreResult, setRestoreResult] = useState<RestoreResultData | null>(null);

  const handleDownloadBackup = async () => {
    setDownloading(true);
    try {
      const res = await http.get('/backup/export', {
        params: { year, format, includeAuditLogs },
        responseType: 'blob',
        timeout: 60000,
      });
      const checksumHeader = res.headers['x-backup-checksum'] as string | undefined;
      if (checksumHeader) setLastChecksum(checksumHeader);

      const ext = format === 'gzip' ? 'json.gz' : 'json';
      const contentType =
        format === 'gzip' ? 'application/gzip' : 'application/json;charset=utf-8';
      const blob = new Blob([res.data], { type: contentType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `HRM_BACKUP_${year}_${new Date().toISOString().slice(0, 10)}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);

      toast.success(
        checksumHeader
          ? `Đã tải bản sao lưu (${ext}). SHA-256: ${checksumHeader.slice(0, 12)}...`
          : `Đã tải bản sao lưu dữ liệu năm ${year}.`
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const handleSelectRestoreFile = async (file: File | null) => {
    setSelectedFile(file);
    setPreview(null);
    setRestoreResult(null);
    setConfirmText('');
    if (!file) return;

    setPreviewing(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await http.post('/backup/restore/preview', formData, { timeout: 60000 });
      setPreview(res.data.data as RestorePreviewData);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
      setSelectedFile(null);
    } finally {
      setPreviewing(false);
    }
  };

  const expectedConfirm = preview ? `RESTORE-${preview.year}` : 'RESTORE-2027';
  const canSubmitRestore =
    !!selectedFile &&
    !!preview &&
    preview.checksumValid !== false &&
    !restoring &&
    (restoreMode === 'MERGE_UPSERT' || confirmText.trim().toUpperCase() === expectedConfirm);

  const handleExecuteRestore = async () => {
    if (!selectedFile || !preview) return;
    setRestoring(true);
    setRestoreResult(null);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('mode', restoreMode);
      if (restoreMode === 'REPLACE_YEAR') {
        formData.append('confirmText', confirmText.trim());
      }
      const res = await http.post('/backup/restore', formData, { timeout: 60000 });
      const data = res.data.data as RestoreResultData;
      setRestoreResult(data);
      toast.success(
        `Khôi phục dữ liệu năm ${data.year} thành công (${data.restored.schedules} lịch ngày, ${data.durationMs}ms).`
      );

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['schedules'] }),
        queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
        queryClient.invalidateQueries({ queryKey: ['employees'] }),
        queryClient.invalidateQueries({ queryKey: ['departments-list'] }),
        queryClient.invalidateQueries({ queryKey: ['week-locks'] }),
      ]);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Sao lưu & Khôi phục Dữ liệu Hệ thống"
      description="Tải bản sao lưu nén toàn bộ bảng dữ liệu kèm mã kiểm tra SHA-256 hoặc khôi phục lại từ file sao lưu."
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-1">
          <button
            type="button"
            onClick={() => setTab('backup')}
            className={`flex-1 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'backup'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5" />
              Sao lưu dữ liệu (Backup)
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('restore')}
            className={`flex-1 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'restore'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              Kiểm tra &amp; Khôi phục (Restore)
            </span>
          </button>
        </div>

        {tab === 'backup' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label>Năm dữ liệu</Label>
                <Select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="h-8 text-xs"
                >
                  <option value={2027}>Năm 2027</option>
                  <option value={2026}>Năm 2026</option>
                </Select>
              </div>
              <div>
                <Label>Định dạng file</Label>
                <Select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'gzip' | 'json')}
                  className="h-8 text-xs"
                >
                  <option value="gzip">.json.gz (Nén nhỏ gọn — Khuyên dùng)</option>
                  <option value="json">.json (Văn bản thuần)</option>
                </Select>
              </div>
            </div>

            <label className="flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAuditLogs}
                onChange={(e) => setIncludeAuditLogs(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-600"
              />
              <span>Bao gồm toàn bộ nhật ký chỉnh sửa ca (Schedule Audit Log)</span>
            </label>

            <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-900 space-y-1">
              <div className="flex items-center gap-1.5 font-medium">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <span>Phạm vi dữ liệu được đóng gói (Schema v2)</span>
              </div>
              <p className="text-emerald-800/90">
                Bao gồm 11 Bộ phận, Quy tắc mã ca/suất ăn, Hồ sơ nhân sự, Lịch ca theo ngày, Ghi chú tuần, Khóa sổ tuần và Nhật ký chỉnh sửa — kèm chữ ký toàn vẹn SHA-256.
              </p>
            </div>

            {lastChecksum && (
              <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600 font-mono break-all">
                SHA-256 gần nhất: {lastChecksum}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={onClose}>
                Đóng
              </Button>
              <Button size="sm" disabled={downloading} onClick={handleDownloadBackup}>
                <DatabaseBackup className="h-3.5 w-3.5" />
                <span>{downloading ? 'Đang tạo bản sao lưu...' : 'Tải bản sao lưu ngay'}</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <Label>Chọn file sao lưu (.json.gz hoặc .json)</Label>
              <label className="flex flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-zinc-300 bg-zinc-50/70 px-4 py-4 text-center hover:border-emerald-400 hover:bg-emerald-50/30 transition-colors cursor-pointer">
                <FileArchive className="h-5 w-5 text-emerald-700" />
                <span className="text-xs font-medium text-zinc-800">
                  {selectedFile
                    ? `${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`
                    : 'Bấm để chọn file HRM_BACKUP_*.json.gz hoặc .json'}
                </span>
                <span className="text-[11px] text-zinc-500">
                  Khuyên dùng file nén .json.gz để upload nhanh và ổn định trên Vercel.
                </span>
                <input
                  type="file"
                  accept=".json,.gz,.json.gz,application/json,application/gzip"
                  className="hidden"
                  onChange={(e) => handleSelectRestoreFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            {previewing && (
              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
                Đang giải nén và kiểm tra tính toàn vẹn file sao lưu...
              </div>
            )}

            {preview && (
              <div className="space-y-3 rounded-md border border-zinc-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-zinc-700">
                    <span className="font-semibold">Schema v{preview.schemaVersion}</span>
                    {' · '}Năm <span className="font-semibold">{preview.year}</span>
                    {' · '}Xuất lúc{' '}
                    <span className="font-medium">
                      {formatDateTimeDMY(preview.exportedAt)}
                    </span>
                  </div>
                  {preview.checksumValid === true ? (
                    <Badge tone="success">
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                      SHA-256 hợp lệ
                    </Badge>
                  ) : preview.checksumValid === false ? (
                    <Badge tone="danger">
                      <AlertTriangle className="mr-1 h-3 w-3" />
                      Sai mã SHA-256 (Bị hỏng)
                    </Badge>
                  ) : (
                    <Badge tone="warning">File v1 (Không có checksum)</Badge>
                  )}
                </div>

                <div className="overflow-hidden rounded border border-zinc-200">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-50 text-zinc-600">
                      <tr>
                        <th className="px-2.5 py-1.5 text-left font-medium">Bảng dữ liệu</th>
                        <th className="px-2.5 py-1.5 text-right font-medium tabular-nums">
                          Trong file
                        </th>
                        <th className="px-2.5 py-1.5 text-right font-medium tabular-nums">
                          DB hiện tại
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {COUNT_LABELS.map((item) => (
                        <tr key={item.key}>
                          <td className="px-2.5 py-1 text-zinc-700">{item.label}</td>
                          <td className="px-2.5 py-1 text-right font-medium text-zinc-900 tabular-nums">
                            {(preview.fileCounts[item.key] ?? 0).toLocaleString('vi-VN')}
                          </td>
                          <td className="px-2.5 py-1 text-right text-zinc-500 tabular-nums">
                            {(preview.currentDbCounts[item.key] ?? 0).toLocaleString('vi-VN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <Label>Chế độ khôi phục</Label>
                  <Select
                    value={restoreMode}
                    onChange={(e) => {
                      setRestoreMode(e.target.value as 'MERGE_UPSERT' | 'REPLACE_YEAR');
                      setConfirmText('');
                    }}
                    className="h-8 text-xs"
                  >
                    <option value="MERGE_UPSERT">
                      Gộp &amp; cập nhật an toàn (MERGE_UPSERT — không xóa dữ liệu mới hơn)
                    </option>
                    <option value="REPLACE_YEAR">
                      Thay thế toàn bộ dữ liệu năm {preview.year} (REPLACE_YEAR — xóa năm cũ nạp lại)
                    </option>
                  </Select>
                </div>

                {restoreMode === 'REPLACE_YEAR' && (
                  <div className="space-y-2 rounded-md border border-rose-200 bg-rose-50/70 p-2.5">
                    <p className="text-xs text-rose-800">
                      Cảnh báo: Chế độ này sẽ xóa toàn bộ lịch, meta tuần, khóa tuần và audit log năm{' '}
                      <span className="font-semibold">{preview.year}</span> hiện tại trước khi nạp lại từ file. Nhập{' '}
                      <code className="rounded bg-rose-100 px-1 py-0.5 font-mono font-semibold">
                        {expectedConfirm}
                      </code>{' '}
                      để xác nhận:
                    </p>
                    <Input
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder={expectedConfirm}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            {restoreResult && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                Đã khôi phục xong trong <span className="font-semibold">{restoreResult.durationMs}ms</span>:{' '}
                {restoreResult.restored.departments} bộ phận, {restoreResult.restored.employees} nhân sự,{' '}
                {restoreResult.restored.schedules} lịch ngày, {restoreResult.restored.weeklyMetas} meta tuần.
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={onClose}>
                Đóng
              </Button>
              <Button
                variant={restoreMode === 'REPLACE_YEAR' ? 'danger' : 'primary'}
                size="sm"
                disabled={!canSubmitRestore}
                onClick={handleExecuteRestore}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{restoring ? 'Đang khôi phục...' : 'Thực hiện khôi phục'}</span>
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
