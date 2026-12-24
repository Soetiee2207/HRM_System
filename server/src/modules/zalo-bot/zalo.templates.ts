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
    syntax: '<mã caddie> xnt <ngày>',
    example: '03 xnt 24/12',
    note: 'Tối đa 1 buổi NT/tuần. Nhắn nhóm không cần lý do, hỗ trợ nhiều dòng.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnp',
    name: 'Nghỉ phép năm cả ngày (NP)',
    syntax: '<mã caddie> xnp <ngày>',
    example: '03 xnp 24/12',
    note: 'Nhắn nhóm không cần ghi lý do. Dùng Mã Caddie (03, 05, 137...).',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnp (0,5)',
    name: 'Nghỉ nửa ngày phép (1/2P)',
    syntax: '<mã caddie> xnp <ngày> 0,5',
    example: '03 xnp 24/12 0,5',
    note: 'Hỗ trợ viết 0,5 / 0.5 / 1/2 / nửa. Tính 0,5 ngày phép năm.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnp (nhiều ngày)',
    name: 'Nghỉ liên tiếp hoặc nhiều ngày rời',
    syntax: '<mã caddie> xnp <từ>-<đến>',
    example: '03 xnp 24/12-26/12',
    note: 'Ngày rời nhau cách bằng dấu phẩy: 03 xnp 24/12, 26/12.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnkl / xnol',
    name: 'Nghỉ không lương (NKL)',
    syntax: '<mã caddie> xnkl <ngày>',
    example: '03 xnkl 24/12',
    note: 'Không trừ phép năm. Không cần lý do.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnb',
    name: 'Nghỉ bù giờ (NBG)',
    syntax: '<mã caddie> xnb <ngày>',
    example: '03 xnb 24/12',
    note: 'Nghỉ bù từ quỹ giờ tăng ca. Không cần lý do.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnl',
    name: 'Nghỉ lễ (NL)',
    syntax: '<mã caddie> xnl <ngày>',
    example: '03 xnl 01/01',
    note: 'Đăng ký nghỉ ngày lễ theo lịch công ty.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnbl',
    name: 'Nghỉ bù lễ (NBL)',
    syntax: '<mã caddie> xnbl <ngày>',
    example: '03 xnbl 05/01',
    note: 'Nghỉ bù cho ngày đi làm trong dịp lễ.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnbt',
    name: 'Nghỉ bù tuần (NBT)',
    syntax: '<mã caddie> xnbt <ngày>',
    example: '03 xnbt 06/01',
    note: 'Nghỉ bù cho ngày nghỉ tuần chưa sử dụng.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xno',
    name: 'Nghỉ ốm (NỐ)',
    syntax: '<mã caddie> xno <ngày>',
    example: '03 xno 24/12',
    note: 'Ghi nhận nghỉ ốm. Không cần lý do.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnco',
    name: 'Nghỉ con ốm (NCỐ)',
    syntax: '<mã caddie> xnco <ngày>',
    example: '03 xnco 24/12',
    note: 'Ghi nhận chế độ nghỉ con ốm. Không cần lý do.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnbh',
    name: 'Nghỉ bảo hiểm (NBH)',
    syntax: '<mã caddie> xnbh <ngày>',
    example: '03 xnbh 24/12',
    note: 'Ghi nhận nghỉ theo chế độ BHXH. Không cần lý do.',
  },
  {
    group: 'Báo nghỉ',
    code: 'xnts',
    name: 'Nghỉ thai sản (NTS)',
    syntax: '<mã caddie> xnts <ngày>',
    example: '03 xnts 01/02',
    note: 'Ghi nhận nghỉ chế độ thai sản. Không cần lý do.',
  },
  {
    group: 'Đổi / Hủy lịch',
    code: 'huy',
    name: 'Hủy ngày nghỉ đã báo',
    syntax: '<mã caddie> huy <mã lệnh> <ngày>',
    example: '03 huy xnp 24/12',
    note: 'Hoặc rút gọn: 03 huy 24/12.',
  },
  {
    group: 'Đổi / Hủy lịch',
    code: 'dc',
    name: 'Đổi ngày nghỉ sang ngày khác',
    syntax: '<mã caddie> dc <mã lệnh> <ngày cũ> sang <ngày mới>',
    example: '03 dc xnp 24/12 sang 27/12',
    note: 'Chuyển lịch nghỉ từ ngày cũ sang ngày mới.',
  },
  {
    group: 'Tra cứu',
    code: 'tracuu',
    name: 'Tra cứu quỹ phép năm còn lại',
    syntax: '<mã caddie> tracuu',
    example: '03 tracuu',
    note: 'Xem nhanh số phép còn lại của Caddie.',
  },
];

export const DEFAULT_ZALO_REPLY_TEMPLATES: Record<ZaloReplyTemplateKey, string> = {
  HELP: [
    '📋 HƯỚNG DẪN BÁO NGHỈ CADDIE (BP.HCNS)',
    'Cú pháp: <Số caddie> <Lệnh> <Ngày> (KHÔNG cần lý do)',
    '• Nghỉ tuần: 03 xnt 24/12',
    '• Nghỉ phép: 03 xnp 24/12 (nửa ngày: 03 xnp 24/12 0,5)',
    '• Nhiều ngày: 03 xnp 24/12-26/12 hoặc 03 xnp 24/12, 26/12',
    '• Loại khác: xnkl / xnb / xnl / xnbl / xnbt / xno / xnco / xnbh / xnts',
    '• Hủy nghỉ: 03 huy 24/12 hoặc 03 huy xnp 24/12',
    '• Đổi ngày: 03 dc xnp 24/12 sang 27/12',
    '• Tra cứu phép: 03 tracuu',
    '',
    'Ví dụ nhắn nhiều người:',
    '03 xnp 24/12',
    '12 xnt 24/12',
  ].join('\n'),

  LEAVE_AUTO_APPROVED: [
    'BP.HCNS xác nhận:',
    '{{fullName}} - #{{caddieNumber}} - {{leaveLabel}} ({{shiftCode}}) - {{dates}}',
  ].join('\n'),

  LEAVE_PENDING: [
    'BP.HCNS đã tiếp nhận (chờ duyệt):',
    '{{fullName}} - #{{caddieNumber}} - {{leaveLabel}} ({{shiftCode}}) - {{dates}}',
  ].join('\n'),

  CANCEL: [
    'BP.HCNS xác nhận hủy:',
    '{{fullName}} - #{{caddieNumber}} - {{leaveLabel}} - {{dates}}',
  ].join('\n'),

  AMEND: [
    'BP.HCNS xác nhận đổi ngày:',
    '{{fullName}} - #{{caddieNumber}} - {{leaveLabel}} - {{oldDate}} → {{newDate}}',
  ].join('\n'),

  LOOKUP: [
    'BP.HCNS thông tin phép năm {{year}}:',
    '{{fullName}} - #{{caddieNumber}} - Còn lại: {{fullYearRemaining}} ngày (Đã nghỉ: {{usedDays}}/{{totalEntitlement}})',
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
