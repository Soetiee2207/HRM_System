import { useState } from 'react';
import { Upload } from 'lucide-react';
import { toast } from 'sonner';
import { http, getApiErrorMessage } from '@/api/http';
import { Badge, Button, Label, Modal } from '@/components/ui/primitives';

interface PreviewResult {
  dryRun: boolean;
  week: string;
  totalEmployeesParsed: number;
  departments: Array<{ code: string; employeeCount: number; newDepartments: boolean }>;
}

export function ExcelImportModal({
  open,
  onClose,
  year,
  weekNumber,
  weekLabel,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  year: number;
  weekNumber: number;
  weekLabel: string;
  onSuccess: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [loading, setLoading] = useState(false);

  const runImport = async (dryRun: boolean) => {
    if (!file) {
      toast.error('Vui lòng chọn file Excel (.xlsx).');
      return;
    }
    setLoading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('year', String(year));
      form.append('weekNumber', String(weekNumber));
      form.append('dryRun', String(dryRun));

      const res = await http.post('/excel/import', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (dryRun) {
        setPreview(res.data.data);
      } else {
        const d = res.data.data;
        toast.success(
          `Đã import thành công ${d.totalEmployeesParsed} nhân sự (${d.updatedSchedules} ô lịch).`
        );
        setFile(null);
        setPreview(null);
        onSuccess();
        onClose();
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import Lịch Từ File Excel Công Ty"
      description={`Dữ liệu sẽ được nạp vào ${weekLabel}. Hỗ trợ đúng cấu trúc mẫu CA TỔNG TUẦN.`}
    >
      <div className="space-y-4">
        <div>
          <Label>Chọn file Excel (.xlsx)</Label>
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
            }}
            className="block w-full rounded-md border border-zinc-200 px-3 py-2 text-xs text-zinc-700 file:mr-3 file:rounded file:border-0 file:bg-zinc-100 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-zinc-900 hover:file:bg-zinc-200"
          />
        </div>

        {preview && (
          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900">
                Kết quả đọc thử ({preview.totalEmployeesParsed} nhân sự)
              </span>
              <Badge tone="info">{preview.departments.length} bộ phận</Badge>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto text-xs">
              {preview.departments.map((d) => (
                <div
                  key={d.code}
                  className="flex items-center justify-between border-b border-zinc-200/70 py-1 last:border-0"
                >
                  <span className="font-medium text-zinc-800">{d.code}</span>
                  <div className="flex items-center gap-2">
                    {d.newDepartments && <Badge tone="warning">Bộ phận mới</Badge>}
                    <span className="tabular-nums text-zinc-600">{d.employeeCount} NV</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="outline"
            disabled={!file || loading}
            onClick={() => runImport(true)}
          >
            Kiểm tra trước
          </Button>
          <Button
            disabled={!file || loading}
            onClick={() => runImport(false)}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{loading ? 'Đang xử lý...' : 'Xác nhận Import'}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
