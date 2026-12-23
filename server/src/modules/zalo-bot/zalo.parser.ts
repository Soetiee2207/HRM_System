import { getTodayVN } from '../../utils/week2027.util';

export type CaddieLeaveCommandCode =
  | 'xnt'
  | 'xnp'
  | 'xnkl'
  | 'xnol'
  | 'xnb'
  | 'xnl'
  | 'xnbl'
  | 'xnbt'
  | 'xno'
  | 'xnco'
  | 'xnbh'
  | 'xnts';

export const CADDIE_COMMAND_TO_SHIFT: Record<CaddieLeaveCommandCode, string> = {
  xnt: 'NT',
  xnp: 'NP',
  xnkl: 'NKL',
  xnol: 'NKL',
  xnb: 'NBG',
  xnl: 'NL',
  xnbl: 'NBL',
  xnbt: 'NBT',
  xno: 'NỐ',
  xnco: 'NCỐ',
  xnbh: 'NBH',
  xnts: 'NTS',
};

export const SHIFT_TO_LABEL: Record<string, string> = {
  NT: 'Nghỉ tuần',
  NP: 'Nghỉ phép năm',
  '1/2P': 'Nghỉ nửa ngày phép',
  NKL: 'Nghỉ không lương',
  NBG: 'Nghỉ bù giờ',
  NL: 'Nghỉ lễ',
  NBL: 'Nghỉ bù lễ',
  NBT: 'Nghỉ bù tuần',
  'NỐ': 'Nghỉ ốm',
  'NCỐ': 'Nghỉ con ốm',
  NBH: 'Nghỉ bảo hiểm',
  NTS: 'Nghỉ thai sản',
};

export type ParsedCaddieCommand =
  | { kind: 'HELP'; command: 'hd' | 'intro' }
  | { kind: 'LOOKUP'; command: 'tracuu'; caddieNumber: string }
  | {
      kind: 'LEAVE';
      command: CaddieLeaveCommandCode;
      shiftCode: string; // e.g. NP, 1/2P, NT, NKL...
      isHalfDay: boolean;
      caddieNumber: string;
      dates: string[]; // YYYY-MM-DD[]
      reason: string | null;
    }
  | {
      kind: 'CANCEL';
      command: 'huy';
      shiftCode: string;
      caddieNumber: string;
      dates: string[];
    }
  | {
      kind: 'AMEND';
      command: 'dc';
      shiftCode: string;
      caddieNumber: string;
      oldDate: string;
      newDate: string;
    }
  | { kind: 'INVALID_SYNTAX'; command: string; message: string }
  | { kind: 'NOT_A_COMMAND' };

export function stripBotMentionPrefix(rawText: string, botNames: string[] = []): string {
  let text = rawText.trim();
  for (const name of botNames) {
    const clean = name.trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^@${escaped}\\s*[,:-]?\\s*`, 'i');
    text = text.replace(re, '').trim();
  }
  // Also strip generic single leading @mention if followed by a known command token
  text = text.replace(/^@\S+\s+(?=(?:hd|intro|dk|tracuu|huy|dc|xn[a-z]+)\b)/i, '').trim();
  return text;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYMD(year: number, month: number, day: number): boolean {
  if (year < 2024 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function parseSingleDateToken(token: string, refYMD: string): string | null {
  const clean = token.trim();
  const refYear = Number(refYMD.slice(0, 4));
  const refMonth = Number(refYMD.slice(5, 7));

  let m = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    if (!isValidYMD(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  m = clean.match(/^(\d{1,2})[/-](\d{1,2})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    // Smart year rollover: if today is Dec and date is Jan/Feb, target next year
    let year = refYear;
    if (refMonth >= 11 && month <= 2) year = refYear + 1;
    if (!isValidYMD(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  return null;
}

function expandDateRange(startYMD: string, endYMD: string, maxDays = 14): string[] | null {
  const s = new Date(`${startYMD}T00:00:00Z`).getTime();
  const e = new Date(`${endYMD}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  const count = Math.floor((e - s) / 86_400_000) + 1;
  if (count > maxDays) return null;
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const dt = new Date(s + i * 86_400_000);
    out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

function parseDateExpression(expr: string, refYMD: string): string[] | null {
  const parts = expr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const result = new Set<string>();
  for (const part of parts) {
    const rangeMatch = part.match(/^(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\s*[-–~]\s*(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)$/);
    if (rangeMatch) {
      const start = parseSingleDateToken(rangeMatch[1], refYMD);
      const end = parseSingleDateToken(rangeMatch[2], refYMD);
      if (!start || !end) return null;
      const expanded = expandDateRange(start, end);
      if (!expanded) return null;
      for (const d of expanded) result.add(d);
    } else {
      const single = parseSingleDateToken(part, refYMD);
      if (!single) return null;
      result.add(single);
    }
  }
  return Array.from(result).sort();
}

function isDateLikeToken(tok: string): boolean {
  return /^\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?(?:[-–~]\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)?$/.test(
    tok.replace(/,+$/, '')
  );
}

function isCaddieNumberToken(tok: string): boolean {
  return /^#?\d{1,4}$/.test(tok);
}

function cleanCaddieNumber(tok: string): string {
  const digits = tok.replace(/\D/g, '');
  return digits.length === 1 ? digits.padStart(2, '0') : digits;
}

function resolveLeaveCodeToken(tok: string): string | null {
  const lower = tok.toLowerCase();
  if (lower in CADDIE_COMMAND_TO_SHIFT) {
    return CADDIE_COMMAND_TO_SHIFT[lower as CaddieLeaveCommandCode];
  }
  const upper = tok.toUpperCase();
  if (['NT', 'NP', 'NKL', 'NBG', 'NL', 'NBL', 'NBT', 'NỐ', 'NO', 'NCỐ', 'NCO', 'NBH', 'NTS'].includes(upper)) {
    if (upper === 'NO') return 'NỐ';
    if (upper === 'NCO') return 'NCỐ';
    return upper;
  }
  return null;
}

export function parseCaddieCommandLine(
  rawLine: string,
  opts?: { refYMD?: string; botNames?: string[] }
): ParsedCaddieCommand {
  const refYMD = opts?.refYMD ?? getTodayVN();
  const stripped = stripBotMentionPrefix(rawLine, opts?.botNames ?? []);
  if (!stripped) return { kind: 'NOT_A_COMMAND' };

  const tokens = stripped.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { kind: 'NOT_A_COMMAND' };

  const cmd = tokens[0].toLowerCase().replace(/^[/!]/, '');

  if (cmd === 'hd' || cmd === 'intro') {
    return { kind: 'HELP', command: cmd };
  }

  // dk is no longer needed in manager group chat
  if (cmd === 'dk') {
    return {
      kind: 'INVALID_SYNTAX',
      command: 'dk',
      message:
        'Nhóm quản lý không cần dùng lệnh "dk". Vui lòng nhắn trực tiếp kèm Mã Caddie (VD: xnp 03 25/12 việc gia đình).',
    };
  }

  // tracuu <số caddie>
  if (cmd === 'tracuu') {
    if (tokens.length >= 2 && isCaddieNumberToken(tokens[1]) && !isDateLikeToken(tokens[1])) {
      return { kind: 'LOOKUP', command: 'tracuu', caddieNumber: cleanCaddieNumber(tokens[1]) };
    }
    return {
      kind: 'INVALID_SYNTAX',
      command: 'tracuu',
      message: 'Thiếu hoặc sai Mã Caddie. Ví dụ đúng: tracuu 03',
    };
  }

  // huy <loại nghỉ> <số caddie> <ngày>
  if (cmd === 'huy') {
    if (tokens.length < 3) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'huy',
        message: 'Sai cú pháp hủy nghỉ. Ví dụ đúng: huy xnp 03 25/12',
      };
    }
    const shiftCode = resolveLeaveCodeToken(tokens[1]);
    if (!shiftCode) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'huy',
        message: 'Không nhận diện được loại nghỉ cần hủy. Ví dụ đúng: huy xnp 03 25/12',
      };
    }
    if (!isCaddieNumberToken(tokens[2]) || isDateLikeToken(tokens[2])) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'huy',
        message: 'Thiếu Mã Caddie. Ví dụ đúng: huy xnp 03 25/12',
      };
    }
    if (tokens.length < 4) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'huy',
        message: 'Thiếu ngày cần hủy. Ví dụ đúng: huy xnp 03 25/12',
      };
    }
    const caddieNumber = cleanCaddieNumber(tokens[2]);
    const dateExpr = tokens.slice(3).join(' ');
    const dates = parseDateExpression(dateExpr, refYMD);
    if (!dates || dates.length === 0) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'huy',
        message: 'Ngày cần hủy không hợp lệ. Ví dụ đúng: huy xnp 03 25/12',
      };
    }
    return { kind: 'CANCEL', command: 'huy', shiftCode, caddieNumber, dates };
  }

  // dc <loại nghỉ> <số caddie> <ngày cũ> sang <ngày mới>
  if (cmd === 'dc') {
    if (tokens.length < 3) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'dc',
        message: 'Sai cú pháp đổi ngày. Ví dụ đúng: dc xnp 03 25/12 sang 27/12',
      };
    }
    const shiftCode = resolveLeaveCodeToken(tokens[1]);
    if (!shiftCode) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'dc',
        message: 'Không nhận diện được loại nghỉ cần đổi. Ví dụ đúng: dc xnp 03 25/12 sang 27/12',
      };
    }
    if (!isCaddieNumberToken(tokens[2]) || isDateLikeToken(tokens[2])) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'dc',
        message: 'Thiếu Mã Caddie. Ví dụ đúng: dc xnp 03 25/12 sang 27/12',
      };
    }
    if (tokens.length < 6) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'dc',
        message: 'Sai cú pháp đổi ngày. Ví dụ đúng: dc xnp 03 25/12 sang 27/12',
      };
    }
    const caddieNumber = cleanCaddieNumber(tokens[2]);
    const rest = tokens.slice(3).join(' ');
    const m = rest.match(/^(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\s+(?:sang|->|=>)\s+(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)$/i);
    if (!m) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'dc',
        message: 'Sai cú pháp đổi ngày. Ví dụ đúng: dc xnp 03 25/12 sang 27/12',
      };
    }
    const oldDate = parseSingleDateToken(m[1], refYMD);
    const newDate = parseSingleDateToken(m[2], refYMD);
    if (!oldDate || !newDate) {
      return {
        kind: 'INVALID_SYNTAX',
        command: 'dc',
        message: 'Ngày cũ hoặc ngày mới không hợp lệ.',
      };
    }
    return { kind: 'AMEND', command: 'dc', shiftCode, caddieNumber, oldDate, newDate };
  }

  // Leave commands: xnt, xnp, xnkl, xnol, xnb, xnl, xnbl, xnbt, xno, xnco, xnbh, xnts
  if (cmd in CADDIE_COMMAND_TO_SHIFT) {
    const leaveCmd = cmd as CaddieLeaveCommandCode;
    const baseShift = CADDIE_COMMAND_TO_SHIFT[leaveCmd];
    const reasonHint = ['xnt', 'xnl', 'xnbl', 'xnbt'].includes(leaveCmd) ? '' : ' lý do';

    if (tokens.length < 2 || !isCaddieNumberToken(tokens[1]) || isDateLikeToken(tokens[1])) {
      return {
        kind: 'INVALID_SYNTAX',
        command: leaveCmd,
        message: `Thiếu Mã Caddie. Ví dụ đúng: ${leaveCmd} 03 25/12${reasonHint}`,
      };
    }

    const caddieNumber = cleanCaddieNumber(tokens[1]);
    let idx = 2;

    // Gather consecutive date tokens (supports "25/12, 27/12" or "25/12-27/12")
    const dateTokens: string[] = [];
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (isDateLikeToken(tok)) {
        dateTokens.push(tok.replace(/,+$/, ''));
        idx += 1;
        // Stop if this token didn't end with comma AND next token isn't a standalone comma
        if (!tok.endsWith(',') && tokens[idx] !== ',') {
          break;
        }
        if (tokens[idx] === ',') idx += 1;
      } else {
        break;
      }
    }

    const dates = parseDateExpression(dateTokens.join(', '), refYMD);
    if (!dates || dates.length === 0) {
      return {
        kind: 'INVALID_SYNTAX',
        command: leaveCmd,
        message: `Thiếu hoặc sai ngày nghỉ. Ví dụ đúng: ${leaveCmd} 03 25/12${reasonHint}`,
      };
    }

    let isHalfDay = false;
    const remainingTokens = tokens.slice(idx);
    if (remainingTokens.length > 0) {
      const firstRem = remainingTokens[0].toLowerCase().replace(',', '.');
      if (firstRem === '0.5' || firstRem === '1/2' || firstRem === 'nua' || firstRem === 'nửa') {
        isHalfDay = true;
        remainingTokens.shift();
      }
    }

    const reasonText = remainingTokens.join(' ').trim();
    const shiftCode = isHalfDay && baseShift === 'NP' ? '1/2P' : baseShift;

    return {
      kind: 'LEAVE',
      command: leaveCmd,
      shiftCode,
      isHalfDay,
      caddieNumber,
      dates,
      reason: reasonText.length > 0 ? reasonText : null,
    };
  }

  return { kind: 'NOT_A_COMMAND' };
}

export function parseCaddieMessage(
  rawText: string,
  opts?: { refYMD?: string; botNames?: string[] }
): ParsedCaddieCommand[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const results = lines
    .map((line) => parseCaddieCommandLine(line, opts))
    .filter((r) => r.kind !== 'NOT_A_COMMAND');
  return results;
}

export function buildCaddieHelpText(): string {
  return [
    '📋 HƯỚNG DẪN BÁO NGHỈ CADDIE — NHÓM QUẢN LÝ (BOT ZALO)',
    '────────────────────────',
    'Không cần lệnh dk. Nhắn trực tiếp kèm Mã Caddie (03, 05, 137... — KHÔNG dùng Mã NV 9xxx).',
    'Có thể nhắn nhiều dòng trong cùng 1 tin nhắn để báo nghỉ cho nhiều Caddie.',
    '',
    '1. Báo nghỉ:',
    '   • Nghỉ tuần:  xnt 03 25/12',
    '   • Nghỉ phép:  xnp 03 25/12 việc gia đình',
    '   • Nửa phép:   xnp 03 25/12 0,5 khám bệnh',
    '   • Nhiều ngày: xnp 03 25/12-27/12  hoặc  xnp 03 25/12, 27/12',
    '   • Loại khác:  xnkl (không lương), xnb (bù giờ), xnl (lễ), xnbl (bù lễ), xnbt (bù tuần), xno (ốm), xnco (con ốm), xnbh (BH), xnts (thai sản)',
    '',
    '2. Đổi / Hủy ngày nghỉ:',
    '   • huy xnp 03 25/12',
    '   • dc xnp 03 25/12 sang 27/12',
    '',
    '3. Tra cứu phép còn lại:',
    '   • tracuu 03',
    '',
    'Ví dụ báo nhiều Caddie cùng lúc:',
    '   xnt 03 25/12',
    '   xnp 05 25/12 việc gia đình',
    '',
    '⚠ Lưu ý: Bot chỉ dùng Mã Caddie làm chuẩn và chỉ ghi nhận cho nhân sự Caddie. Bộ phận khác & Quản lý vui lòng thao tác trên Lịch chia ca tuần HRM.',
  ].join('\n');
}
