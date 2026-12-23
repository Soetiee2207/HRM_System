export type ZaloReplyTemplateKey =
  | 'HELP'
  | 'LEAVE_AUTO_APPROVED'
  | 'LEAVE_PENDING'
  | 'CANCEL'
  | 'AMEND'
  | 'LOOKUP';

export interface ZaloTemplateVariableMeta {
  key: string;
  label: string;
  sample: string;
}

export interface ZaloReplyTemplateMeta {
  key: ZaloReplyTemplateKey;
  commandLabel: string;
  title: string;
  description: string;
  variables: ZaloTemplateVariableMeta[];
}

export interface ZaloCommandGuideItem {
  group: 'Hỗ trợ' | 'Báo nghỉ' | 'Đổi / Hủy lịch' | 'Tra cứu';
  code: string;
  name: string;
  syntax: string;
  example: string;
  note: string;
}

export const ZALO_COMMAND_GUIDE: ZaloCommandGuideItem[] = [
  {
    group: 'Hỗ trợ',
    code: 'hd',
    name: 'Xem hướng dẫn cú pháp',
    syntax: 'hd',
    example: 'hd',
    note: 'Bot gửi lại bảng hướng dẫn báo nghỉ dành cho nhóm Quản lý (không cần lệnh dk).',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnt',
    name: 'Nghỉ tuần (NT)',
    syntax: 'xnt <mã caddie> <ngày>',
    example: 'xnt 03 25/12',
    note: 'Bắt buộc kèm Mã Caddie (03, 05, 137...). Tối đa 1 buổi NT/tuần. Hỗ trợ nhắn nhiều dòng cho nhiều Caddie.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnp',
    name: 'Nghỉ phép năm cả ngày (NP)',
    syntax: 'xnp <mã caddie> <ngày> <lý do>',
    example: 'xnp 03 25/12 việc gia đình',
    note: 'Bắt buộc kèm Mã Caddie, không dùng Mã NV (9xxx). Nên ghi rõ lý do để Phòng HCNS dễ đối chiếu.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnp (0,5)',
    name: 'Nghỉ nửa ngày phép (1/2P)',
    syntax: 'xnp <mã caddie> <ngày> 0,5 <lý do>',
    example: 'xnp 03 25/12 0,5 khám bệnh',
    note: 'Hỗ trợ viết 0,5 / 0.5 / 1/2 / nửa. Tính 0,5 ngày phép năm.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnp (nhiều ngày)',
    name: 'Nghỉ liên tiếp hoặc nhiều ngày rời',
    syntax: 'xnp <mã caddie> <từ>-<đến> <lý do>',
    example: 'xnp 03 25/12-27/12 về quê',
    note: 'Ngày rời nhau cách bằng dấu phẩy: xnp 03 25/12, 27/12 việc nhà.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnkl / xnol',
    name: 'Nghỉ không lương (NKL)',
    syntax: 'xnkl <mã caddie> <ngày> <lý do>',
    example: 'xnkl 03 26/12 bận việc riêng',
    note: 'Ghi nhận không hưởng lương, không trừ phép năm.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnb',
    name: 'Nghỉ bù giờ (NBG)',
    syntax: 'xnb <mã caddie> <ngày> <lý do>',
    example: 'xnb 03 28/12 nghỉ bù tăng ca',
    note: 'Nghỉ bù từ quỹ giờ làm thêm / tăng ca.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnl',
    name: 'Nghỉ lễ (NL)',
    syntax: 'xnl <mã caddie> <ngày>',
    example: 'xnl 03 01/01',
    note: 'Đăng ký nghỉ ngày lễ theo lịch công ty.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnbl',
    name: 'Nghỉ bù lễ (NBL)',
    syntax: 'xnbl <mã caddie> <ngày>',
    example: 'xnbl 03 05/01',
    note: 'Nghỉ bù cho ngày đi làm trong dịp lễ.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnbt',
    name: 'Nghỉ bù tuần (NBT)',
    syntax: 'xnbt <mã caddie> <ngày>',
    example: 'xnbt 03 06/01',
    note: 'Nghỉ bù cho ngày nghỉ tuần chưa sử dụng.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xno',
    name: 'Nghỉ ốm (NỐ)',
    syntax: 'xno <mã caddie> <ngày> <lý do>',
    example: 'xno 03 25/12 sốt cảm',
    note: 'Có thể kèm giấy khám bệnh gửi Phòng HCNS đối chiếu.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnco',
    name: 'Nghỉ con ốm (NCỐ)',
    syntax: 'xnco <mã caddie> <ngày> <lý do>',
    example: 'xnco 03 25/12 đưa con khám',
    note: 'Ghi nhận chế độ nghỉ con ốm.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnbh',
    name: 'Nghỉ bảo hiểm (NBH)',
    syntax: 'xnbh <mã caddie> <ngày> <lý do>',
    example: 'xnbh 03 25/12 nghỉ hưởng BHXH',
    note: 'Ghi nhận nghỉ theo chế độ BHXH.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnts',
    name: 'Nghỉ thai sản (NTS)',
    syntax: 'xnts <mã caddie> <ngày> <lý do>',
    example: 'xnts 03 01/02 nghỉ thai sản',
    note: 'Ghi nhận nghỉ chế độ thai sản.',
  },
  {
    group: 'Đổi / Hủy lịch',
    code: 'huy',
    name: 'Hủy ngày nghỉ đã báo',
    syntax: 'huy <mã lệnh> <mã caddie> <ngày>',
    example: 'huy xnp 03 25/12',
    note: 'Hủy lịch nghỉ trên hệ thống và đơn chờ/đã duyệt cùng ngày.',
  },
  {
    group: 'Đổi / Hủy lịch',
    code: 'dc',
    name: 'Đổi ngày nghỉ sang ngày khác',
    syntax: 'dc <mã lệnh> <mã caddie> <ngày cũ> sang <ngày mới>',
    example: 'dc xnp 03 25/12 sang 27/12',
    note: 'Chuyển lịch nghỉ từ ngày cũ sang ngày mới cho Phòng HCNS cập nhật.',
  },
  {
    group: 'Tra cứu',
    code: 'tracuu',
    name: 'Tra cứu quỹ phép năm còn lại',
    syntax: 'tracuu <mã caddie>',
    example: 'tracuu 03',
    note: 'Bắt buộc kèm Mã Caddie cần tra cứu quỹ phép năm.',
  },
];

export const DEFAULT_ZALO_REPLY_TEMPLATES: Record<ZaloReplyTemplateKey, string> = {
  HELP: [
    '📋 PHÒNG HÀNH CHÍNH - NHÂN SỰ (HCNS) — HƯỚNG DẪN BÁO NGHỈ CADDIE',
    '────────────────────────',
    'Nhóm Quản lý (Trưởng/Phó BP, Tổ trưởng/Tổ phó) nhắn trực tiếp, KHÔNG cần lệnh dk.',
    'Luôn kèm Mã Caddie (03, 05, 137... — KHÔNG dùng Mã NV 9xxx).',
    'Có thể nhắn nhiều dòng trong 1 tin nhắn để báo nghỉ cho nhiều Caddie.',
    '',
    '1. Báo nghỉ:',
    '   • Nghỉ tuần (NT):        xnt 03 25/12',
    '   • Nghỉ phép (NP):        xnp 03 25/12 việc gia đình',
    '   • Nửa phép (1/2P):       xnp 03 25/12 0,5 lý do',
    '   • Nhiều ngày liên tiếp:  xnp 03 25/12-27/12 về quê',
    '   • Ngày rời:              xnp 03 25/12, 27/12 lý do',
    '   • Không lương (NKL):     xnkl 03 25/12 lý do',
    '   • Bù giờ (NBG):          xnb 03 25/12 lý do',
    '   • Lễ / Bù lễ / Bù tuần:  xnl / xnbl / xnbt 03 25/12',
    '   • Ốm / Con ốm / BH / TS: xno / xnco / xnbh / xnts 03 25/12 lý do',
    '',
    '2. Đổi / Hủy lịch nghỉ:',
    '   • Hủy: huy xnp 03 25/12   |  Đổi: dc xnp 03 25/12 sang 27/12',
    '',
    '3. Tra cứu phép năm:',
    '   • tracuu 03',
    '',
    'Ví dụ báo nhiều Caddie trong 1 tin:',
    '   xnt 03 25/12',
    '   xnp 05 25/12 việc gia đình',
    '',
    '⚠ Bot chỉ áp dụng cho nhân sự Caddie. Bộ phận khác & Quản lý thao tác trên Lịch chia ca tuần HRM.',
  ].join('\n'),

  LEAVE_AUTO_APPROVED: [
    '✅ PHÒNG HÀNH CHÍNH - NHÂN SỰ (HCNS) ĐÃ GHI NHẬN & ĐANG XỬ LÝ{{simSuffix}}',
    '────────────────────────',
    '• Trạng thái: {{status}}',
    '• Caddie: #{{caddieNumber}} — {{fullName}}',
    '• Mã nhân viên: {{employeeCode}}',
    '• Bộ phận: {{departmentCode}}',
    '• Loại nghỉ: {{leaveLabel}} ({{shiftCode}})',
    '• Ngày nghỉ: {{dates}}',
    '• Số lượng: {{daysCount}}',
    '{{reasonLine}}',
    '{{refCodeLine}}',
    '• Người báo (Zalo): {{zaloDisplayName}}',
    '• Thời gian ghi nhận: {{recordedAt}}',
    '{{balanceLine}}',
    '{{warningLine}}',
    '────────────────────────',
    'Vui lòng kiểm tra lại thông tin trên. Nếu có nhầm lẫn, nhắn "huy {{command}} {{caddieNumber}} {{firstDate}}" hoặc liên hệ Phòng HCNS.',
  ].join('\n'),

  LEAVE_PENDING: [
    '📩 PHÒNG HÀNH CHÍNH - NHÂN SỰ (HCNS) ĐÃ GHI NHẬN — ĐANG XỬ LÝ{{simSuffix}}',
    '────────────────────────',
    '• Trạng thái: {{status}}',
    '• Caddie: #{{caddieNumber}} — {{fullName}}',
    '• Mã nhân viên: {{employeeCode}}',
    '• Bộ phận: {{departmentCode}}',
    '• Loại nghỉ: {{leaveLabel}} ({{shiftCode}})',
    '• Ngày nghỉ: {{dates}}',
    '• Số lượng: {{daysCount}}',
    '{{reasonLine}}',
    '{{refCodeLine}}',
    '• Người báo (Zalo): {{zaloDisplayName}}',
    '• Thời gian ghi nhận: {{recordedAt}}',
    '{{balanceLine}}',
    '{{warningLine}}',
    '────────────────────────',
    'Yêu cầu đã được chuyển tới Phòng Hành chính - Nhân sự kiểm tra chéo và phê duyệt.',
  ].join('\n'),

  CANCEL: [
    '🗑 PHÒNG HÀNH CHÍNH - NHÂN SỰ (HCNS) ĐÃ GHI NHẬN HỦY LỊCH NGHỈ{{simSuffix}}',
    '────────────────────────',
    '• Trạng thái: {{status}}',
    '• Caddie: #{{caddieNumber}} — {{fullName}}',
    '• Mã nhân viên: {{employeeCode}}',
    '• Bộ phận: {{departmentCode}}',
    '• Loại nghỉ đã hủy: {{leaveLabel}} ({{shiftCode}})',
    '• Ngày hủy: {{dates}}',
    '• Người báo (Zalo): {{zaloDisplayName}}',
    '• Thời gian ghi nhận: {{recordedAt}}',
    '────────────────────────',
    'Nếu cần kiểm tra lại bảng phép/chấm công, vui lòng liên hệ Phòng Hành chính - Nhân sự.',
  ].join('\n'),

  AMEND: [
    '🔄 PHÒNG HÀNH CHÍNH - NHÂN SỰ (HCNS) ĐÃ GHI NHẬN ĐỔI LỊCH NGHỈ{{simSuffix}}',
    '────────────────────────',
    '• Trạng thái: {{status}}',
    '• Caddie: #{{caddieNumber}} — {{fullName}}',
    '• Mã nhân viên: {{employeeCode}}',
    '• Bộ phận: {{departmentCode}}',
    '• Loại nghỉ: {{leaveLabel}} ({{shiftCode}})',
    '• Từ ngày cũ: {{oldDate}}  →  Sang ngày mới: {{newDate}}',
    '• Người báo (Zalo): {{zaloDisplayName}}',
    '• Thời gian ghi nhận: {{recordedAt}}',
    '────────────────────────',
    'Phòng Hành chính - Nhân sự đang cập nhật và đối chiếu dữ liệu. Nếu có sai sót vui lòng báo lại.',
  ].join('\n'),

  LOOKUP: [
    '📊 PHÒNG HÀNH CHÍNH - NHÂN SỰ (HCNS) — TRA CỨU PHÉP NĂM {{year}}',
    '────────────────────────',
    '• Caddie: #{{caddieNumber}} — {{fullName}}',
    '• Mã nhân viên: {{employeeCode}}',
    '• Bộ phận: {{departmentCode}}',
    '• Tổng phép năm: {{totalEntitlement}} ngày (P.năm: {{annualEntitlement}}, Thâm niên: {{seniorityDays}}, Tồn: {{carryOverDays}})',
    '• Đã nghỉ (TN): {{usedDays}} ngày',
    '• Còn khả dụng đến nay: {{availableNow}} ngày',
    '• Còn lại cả năm: {{fullYearRemaining}} ngày',
    '• Nghỉ tuần (NT) đã ghi: {{weeklyOffDays}} ngày',
    '• Thời gian tra cứu: {{recordedAt}}',
    '────────────────────────',
    'Số liệu đồng bộ từ Bảng phép năm HRM. Thắc mắc vui lòng liên hệ Phòng Hành chính - Nhân sự.',
  ].join('\n'),
};

const COMMON_PERSON_VARS: ZaloTemplateVariableMeta[] = [
  { key: 'caddieNumber', label: 'Mã Caddie', sample: '03' },
  { key: 'employeeCode', label: 'Mã NV', sample: '9069' },
  { key: 'fullName', label: 'Họ và tên', sample: 'Trần Thị Hồng Nhung' },
  { key: 'departmentCode', label: 'Bộ phận', sample: 'BP.Caddie' },
  { key: 'zaloDisplayName', label: 'Tên Zalo gửi', sample: 'Hồng Nhung' },
  { key: 'recordedAt', label: 'Thời gian ghi nhận', sample: '22/12/2026 16:25' },
  { key: 'simSuffix', label: 'Nhãn mô phỏng', sample: '' },
];

export const ZALO_REPLY_TEMPLATE_META: ZaloReplyTemplateMeta[] = [
  {
    key: 'LEAVE_AUTO_APPROVED',
    commandLabel: 'xnt, xnp, xnkl, xnb, xnl, xnbl, xnbt, xno, xnco, xnbh, xnts',
    title: 'Báo nghỉ (Ghi nhận trực tiếp)',
    description: 'Dùng khi Bot ở chế độ ghi thẳng vào Bảng phép & Chấm công (hoặc lệnh NT không cần duyệt).',
    variables: [
      ...COMMON_PERSON_VARS,
      { key: 'status', label: 'Trạng thái xử lý', sample: 'Đã ghi nhận trực tiếp vào Bảng phép & Chấm công' },
      { key: 'leaveLabel', label: 'Tên loại nghỉ', sample: 'Nghỉ phép năm' },
      { key: 'shiftCode', label: 'Mã ca nghỉ', sample: 'NP' },
      { key: 'command', label: 'Mã lệnh', sample: 'xnp' },
      { key: 'dates', label: 'Danh sách ngày nghỉ', sample: '25/12/2026' },
      { key: 'firstDate', label: 'Ngày đầu tiên (dd/MM)', sample: '25/12' },
      { key: 'daysCount', label: 'Số ngày/buổi', sample: '1 ngày' },
      { key: 'reason', label: 'Lý do', sample: 'việc gia đình' },
      { key: 'reasonLine', label: 'Dòng lý do (tự ẩn nếu trống)', sample: '• Lý do: việc gia đình' },
      { key: 'refCodeLine', label: 'Dòng mã tham chiếu', sample: '• Mã tham chiếu: #A1B2C3' },
      { key: 'balanceLine', label: 'Dòng phép còn lại', sample: '• Phép còn lại cả năm 2026: 11 ngày' },
      { key: 'warningLine', label: 'Dòng cảnh báo bỏ qua', sample: '' },
    ],
  },
  {
    key: 'LEAVE_PENDING',
    commandLabel: 'xnp, xnkl, xnb, xnl, xnbl, xnbt, xno, xnco, xnbh, xnts',
    title: 'Báo nghỉ (Chờ HCNS duyệt)',
    description: 'Dùng khi Bot ở chế độ REQUIRE_APPROVAL — tạo đơn chờ Phòng Hành chính - Nhân sự duyệt.',
    variables: [
      ...COMMON_PERSON_VARS,
      { key: 'status', label: 'Trạng thái xử lý', sample: 'Đang chờ Phòng Hành chính - Nhân sự duyệt' },
      { key: 'leaveLabel', label: 'Tên loại nghỉ', sample: 'Nghỉ phép năm' },
      { key: 'shiftCode', label: 'Mã ca nghỉ', sample: 'NP' },
      { key: 'command', label: 'Mã lệnh', sample: 'xnp' },
      { key: 'dates', label: 'Danh sách ngày nghỉ', sample: '25/12/2026' },
      { key: 'firstDate', label: 'Ngày đầu tiên (dd/MM)', sample: '25/12' },
      { key: 'daysCount', label: 'Số ngày/buổi', sample: '1 ngày' },
      { key: 'reason', label: 'Lý do', sample: 'việc gia đình' },
      { key: 'reasonLine', label: 'Dòng lý do (tự ẩn nếu trống)', sample: '• Lý do: việc gia đình' },
      { key: 'refCodeLine', label: 'Dòng mã tham chiếu', sample: '• Mã tham chiếu: #A1B2C3' },
      { key: 'balanceLine', label: 'Dòng phép còn lại', sample: '• Phép còn lại cả năm 2026: 11 ngày' },
      { key: 'warningLine', label: 'Dòng cảnh báo bỏ qua', sample: '' },
    ],
  },
  {
    key: 'CANCEL',
    commandLabel: 'huy',
    title: 'Hủy lịch nghỉ',
    description: 'Phản hồi khi Caddie hủy một hoặc nhiều ngày nghỉ đã đăng ký.',
    variables: [
      ...COMMON_PERSON_VARS,
      { key: 'status', label: 'Trạng thái xử lý', sample: 'Đã hủy trên hệ thống & đang cập nhật đối chiếu' },
      { key: 'leaveLabel', label: 'Tên loại nghỉ', sample: 'Nghỉ phép năm' },
      { key: 'shiftCode', label: 'Mã ca nghỉ', sample: 'NP' },
      { key: 'dates', label: 'Ngày hủy', sample: '25/12/2026' },
    ],
  },
  {
    key: 'AMEND',
    commandLabel: 'dc',
    title: 'Đổi ngày nghỉ',
    description: 'Phản hồi khi Caddie chuyển lịch nghỉ từ ngày cũ sang ngày mới.',
    variables: [
      ...COMMON_PERSON_VARS,
      { key: 'status', label: 'Trạng thái xử lý', sample: 'Đã chuyển ngày nghỉ & đang cập nhật đối chiếu' },
      { key: 'leaveLabel', label: 'Tên loại nghỉ', sample: 'Nghỉ phép năm' },
      { key: 'shiftCode', label: 'Mã ca nghỉ', sample: 'NP' },
      { key: 'oldDate', label: 'Ngày cũ', sample: '25/12/2026' },
      { key: 'newDate', label: 'Ngày mới', sample: '27/12/2026' },
    ],
  },
  {
    key: 'LOOKUP',
    commandLabel: 'tracuu',
    title: 'Tra cứu phép năm còn lại',
    description: 'Phản hồi thống kê đầy đủ quỹ phép năm hiện tại của Caddie.',
    variables: [
      ...COMMON_PERSON_VARS,
      { key: 'year', label: 'Năm phép', sample: '2027' },
      { key: 'totalEntitlement', label: 'Tổng phép năm', sample: '12' },
      { key: 'annualEntitlement', label: 'Phép năm chuẩn', sample: '12' },
      { key: 'seniorityDays', label: 'Thâm niên', sample: '0' },
      { key: 'carryOverDays', label: 'Phép tồn', sample: '0' },
      { key: 'usedDays', label: 'Đã nghỉ (TN)', sample: '2' },
      { key: 'availableNow', label: 'Khả dụng đến nay', sample: '10' },
      { key: 'fullYearRemaining', label: 'Còn lại cả năm', sample: '10' },
      { key: 'weeklyOffDays', label: 'Nghỉ tuần (NT)', sample: '4' },
    ],
  },
  {
    key: 'HELP',
    commandLabel: 'hd / intro',
    title: 'Hướng dẫn cú pháp',
    description: 'Nội dung gửi lại khi Caddie nhắn "hd" hoặc "intro" trong nhóm Zalo.',
    variables: [],
  },
];

export const ZALO_TEMPLATE_KEYS = Object.keys(
  DEFAULT_ZALO_REPLY_TEMPLATES
) as ZaloReplyTemplateKey[];

export function mergeReplyTemplates(
  raw: Record<string, unknown> | null | undefined
): Record<ZaloReplyTemplateKey, string> {
  const result = { ...DEFAULT_ZALO_REPLY_TEMPLATES };
  if (!raw || typeof raw !== 'object') return result;
  for (const key of ZALO_TEMPLATE_KEYS) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      result[key] = val.trim();
    }
  }
  return result;
}

export function renderReplyTemplate(
  template: string,
  variables: Record<string, string | number | null | undefined>
): string {
  const outLines: string[] = [];
  for (const rawLine of template.split('\n')) {
    const isStandalonePlaceholder = /^\{\{\s*[a-zA-Z0-9_]+\s*\}\}$/.test(rawLine.trim());
    const replaced = rawLine.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
      const val = variables[key];
      if (val === null || val === undefined) return '';
      return String(val);
    });
    if (isStandalonePlaceholder && replaced.trim().length === 0) {
      continue;
    }
    outLines.push(replaced);
  }
  return outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
