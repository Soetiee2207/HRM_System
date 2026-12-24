export type ZaloCommandKey =
  | 'HELP'
  | 'NT'
  | 'NP'
  | 'NKL'
  | 'NBG'
  | 'NL'
  | 'NBL'
  | 'NBT'
  | 'NO'
  | 'NCO'
  | 'NBH'
  | 'NTS'
  | 'CANCEL'
  | 'AMEND'
  | 'LOOKUP';

export const ZALO_COMMAND_KEYS: ZaloCommandKey[] = [
  'HELP',
  'NT',
  'NP',
  'NKL',
  'NBG',
  'NL',
  'NBL',
  'NBT',
  'NO',
  'NCO',
  'NBH',
  'NTS',
  'CANCEL',
  'AMEND',
  'LOOKUP',
];

export const DEFAULT_ZALO_COMMAND_ALIASES: Record<ZaloCommandKey, string[]> = {
  HELP: ['hd', 'intro'],
  NT: ['xnt'],
  NP: ['xnp'],
  NKL: ['xnkl', 'xnol'],
  NBG: ['xnb'],
  NL: ['xnl'],
  NBL: ['xnbl'],
  NBT: ['xnbt'],
  NO: ['xno'],
  NCO: ['xnco'],
  NBH: ['xnbh'],
  NTS: ['xnts'],
  CANCEL: ['huy'],
  AMEND: ['dc'],
  LOOKUP: ['tracuu'],
};

export const COMMAND_KEY_TO_SHIFT: Partial<Record<ZaloCommandKey, string>> = {
  NT: 'NT',
  NP: 'NP',
  NKL: 'NKL',
  NBG: 'NBG',
  NL: 'NL',
  NBL: 'NBL',
  NBT: 'NBT',
  NO: 'NỐ',
  NCO: 'NCỐ',
  NBH: 'NBH',
  NTS: 'NTS',
};

const ALIAS_TOKEN_RE = /^[a-z0-9_-]{1,20}$/;

export function parseAliasListInput(raw: string | string[]): string[] {
  const parts = Array.isArray(raw) ? raw : raw.split(',');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const clean = String(p).trim().toLowerCase().replace(/^[/!]/, '');
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function mergeCommandAliases(
  raw: Record<string, unknown> | null | undefined
): Record<ZaloCommandKey, string[]> {
  const result: Record<ZaloCommandKey, string[]> = {} as Record<ZaloCommandKey, string[]>;
  for (const key of ZALO_COMMAND_KEYS) {
    result[key] = [...DEFAULT_ZALO_COMMAND_ALIASES[key]];
  }
  if (!raw || typeof raw !== 'object') return result;

  for (const key of ZALO_COMMAND_KEYS) {
    const val = raw[key];
    if (Array.isArray(val)) {
      const cleaned = parseAliasListInput(val.filter((v): v is string => typeof v === 'string'))
        .filter((t) => ALIAS_TOKEN_RE.test(t));
      if (cleaned.length > 0) result[key] = cleaned;
    } else if (typeof val === 'string') {
      const cleaned = parseAliasListInput(val).filter((t) => ALIAS_TOKEN_RE.test(t));
      if (cleaned.length > 0) result[key] = cleaned;
    }
  }
  return result;
}

export function validateCommandAliases(
  raw: Record<string, unknown>
): { ok: true; value: Record<ZaloCommandKey, string[]> } | { ok: false; error: string } {
  const merged = mergeCommandAliases(null);
  const used = new Map<string, ZaloCommandKey>();

  for (const key of ZALO_COMMAND_KEYS) {
    const input = raw[key];
    let list = DEFAULT_ZALO_COMMAND_ALIASES[key];
    if (input !== undefined) {
      const parsed =
        Array.isArray(input)
          ? parseAliasListInput(input.map(String))
          : typeof input === 'string'
            ? parseAliasListInput(input)
            : [];
      if (parsed.length === 0) {
        return { ok: false, error: `Lệnh ${key} phải có ít nhất 1 từ khóa.` };
      }
      for (const tok of parsed) {
        if (!ALIAS_TOKEN_RE.test(tok)) {
          return {
            ok: false,
            error: `Từ khóa "${tok}" của lệnh ${key} không hợp lệ (chỉ dùng chữ thường không dấu, số, _ hoặc -).`,
          };
        }
      }
      list = parsed;
    }

    for (const tok of list) {
      if (tok === 'dk') {
        return { ok: false, error: 'Từ khóa "dk" được dành riêng (thông báo bỏ lệnh dk).' };
      }
      const prevOwner = used.get(tok);
      if (prevOwner && prevOwner !== key) {
        return {
          ok: false,
          error: `Từ khóa "${tok}" bị trùng giữa lệnh ${prevOwner} và ${key}.`,
        };
      }
      used.set(tok, key);
    }
    merged[key] = list;
  }

  return { ok: true, value: merged };
}

export interface DynamicCommandGuideItem {
  key: ZaloCommandKey;
  group: 'Hỗ trợ' | 'Báo nghỉ' | 'Đổi / Hủy lịch' | 'Tra cứu';
  code: string;
  aliases: string[];
  name: string;
  syntax: string;
  example: string;
  note: string;
}

export function buildDynamicCommandGuide(
  rawAliases?: Record<string, unknown> | null
): DynamicCommandGuideItem[] {
  const a = mergeCommandAliases(rawAliases);
  const p = (k: ZaloCommandKey) => a[k][0];
  return [
    {
      key: 'HELP',
      group: 'Hỗ trợ',
      code: p('HELP'),
      aliases: a.HELP,
      name: 'Xem hướng dẫn cú pháp',
      syntax: p('HELP'),
      example: p('HELP'),
      note: 'Bot gửi lại bảng hướng dẫn báo nghỉ cho nhóm Quản lý.',
    },
    {
      key: 'NT',
      group: 'Báo nghỉ',
      code: p('NT'),
      aliases: a.NT,
      name: 'Nghỉ tuần (NT)',
      syntax: `<mã caddie> ${p('NT')} <ngày>`,
      example: `03 ${p('NT')} 24/12`,
      note: 'Tối đa 1 buổi NT/tuần. Nhắn nhóm không cần lý do, hỗ trợ nhiều dòng.',
    },
    {
      key: 'NP',
      group: 'Báo nghỉ',
      code: p('NP'),
      aliases: a.NP,
      name: 'Nghỉ phép năm (NP)',
      syntax: `<mã caddie> ${p('NP')} <ngày>`,
      example: `03 ${p('NP')} 24/12`,
      note: `Không cần lý do. Nửa phép: 03 ${p('NP')} 24/12 0,5 · Nhiều ngày: 03 ${p('NP')} 24/12-26/12.`,
    },
    {
      key: 'NKL',
      group: 'Báo nghỉ',
      code: p('NKL'),
      aliases: a.NKL,
      name: 'Nghỉ không lương (NKL)',
      syntax: `<mã caddie> ${p('NKL')} <ngày>`,
      example: `03 ${p('NKL')} 24/12`,
      note: 'Không trừ phép năm. Không cần lý do.',
    },
    {
      key: 'NBG',
      group: 'Báo nghỉ',
      code: p('NBG'),
      aliases: a.NBG,
      name: 'Nghỉ bù giờ (NBG)',
      syntax: `<mã caddie> ${p('NBG')} <ngày>`,
      example: `03 ${p('NBG')} 24/12`,
      note: 'Nghỉ bù từ quỹ giờ bù. Không cần lý do.',
    },
    {
      key: 'NL',
      group: 'Báo nghỉ',
      code: p('NL'),
      aliases: a.NL,
      name: 'Nghỉ lễ (NL)',
      syntax: `<mã caddie> ${p('NL')} <ngày>`,
      example: `03 ${p('NL')} 01/01`,
      note: 'Nghỉ ngày lễ theo lịch công ty.',
    },
    {
      key: 'NBL',
      group: 'Báo nghỉ',
      code: p('NBL'),
      aliases: a.NBL,
      name: 'Nghỉ bù lễ (NBL)',
      syntax: `<mã caddie> ${p('NBL')} <ngày>`,
      example: `03 ${p('NBL')} 05/01`,
      note: 'Nghỉ bù ngày lễ.',
    },
    {
      key: 'NBT',
      group: 'Báo nghỉ',
      code: p('NBT'),
      aliases: a.NBT,
      name: 'Nghỉ bù tuần (NBT)',
      syntax: `<mã caddie> ${p('NBT')} <ngày>`,
      example: `03 ${p('NBT')} 06/01`,
      note: 'Nghỉ bù ngày nghỉ tuần.',
    },
    {
      key: 'NO',
      group: 'Báo nghỉ',
      code: p('NO'),
      aliases: a.NO,
      name: 'Nghỉ ốm (NỐ)',
      syntax: `<mã caddie> ${p('NO')} <ngày>`,
      example: `03 ${p('NO')} 24/12`,
      note: 'Ghi nhận nghỉ ốm. Không cần lý do.',
    },
    {
      key: 'NCO',
      group: 'Báo nghỉ',
      code: p('NCO'),
      aliases: a.NCO,
      name: 'Nghỉ con ốm (NCỐ)',
      syntax: `<mã caddie> ${p('NCO')} <ngày>`,
      example: `03 ${p('NCO')} 24/12`,
      note: 'Ghi nhận chế độ con ốm. Không cần lý do.',
    },
    {
      key: 'NBH',
      group: 'Báo nghỉ',
      code: p('NBH'),
      aliases: a.NBH,
      name: 'Nghỉ bảo hiểm (NBH)',
      syntax: `<mã caddie> ${p('NBH')} <ngày>`,
      example: `03 ${p('NBH')} 24/12`,
      note: 'Ghi nhận nghỉ BHXH. Không cần lý do.',
    },
    {
      key: 'NTS',
      group: 'Báo nghỉ',
      code: p('NTS'),
      aliases: a.NTS,
      name: 'Nghỉ thai sản (NTS)',
      syntax: `<mã caddie> ${p('NTS')} <ngày>`,
      example: `03 ${p('NTS')} 01/02`,
      note: 'Ghi nhận nghỉ thai sản. Không cần lý do.',
    },
    {
      key: 'CANCEL',
      group: 'Đổi / Hủy lịch',
      code: p('CANCEL'),
      aliases: a.CANCEL,
      name: 'Hủy ngày nghỉ đã báo',
      syntax: `<mã caddie> ${p('CANCEL')} <mã lệnh> <ngày>`,
      example: `03 ${p('CANCEL')} ${p('NP')} 24/12`,
      note: `Hoặc rút gọn: 03 ${p('CANCEL')} 24/12.`,
    },
    {
      key: 'AMEND',
      group: 'Đổi / Hủy lịch',
      code: p('AMEND'),
      aliases: a.AMEND,
      name: 'Đổi ngày nghỉ',
      syntax: `<mã caddie> ${p('AMEND')} <mã lệnh> <ngày cũ> sang <ngày mới>`,
      example: `03 ${p('AMEND')} ${p('NP')} 24/12 sang 27/12`,
      note: 'Chuyển lịch nghỉ sang ngày khác.',
    },
    {
      key: 'LOOKUP',
      group: 'Tra cứu',
      code: p('LOOKUP'),
      aliases: a.LOOKUP,
      name: 'Tra cứu quỹ phép năm',
      syntax: `<mã caddie> ${p('LOOKUP')}`,
      example: `03 ${p('LOOKUP')}`,
      note: 'Xem phép còn lại của Caddie.',
    },
  ];
}
