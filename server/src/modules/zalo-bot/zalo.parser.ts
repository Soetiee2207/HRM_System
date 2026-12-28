import { getTodayVN } from '../../utils/week2027.util';
import {
  COMMAND_KEY_TO_SHIFT,
  mergeCommandAliases,
  type ZaloCommandKey,
} from './zalo.commands';

export type CaddieLeaveCommandCode = string;

export const CADDIE_COMMAND_TO_SHIFT: Record<string, string> = {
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
  | { kind: 'HELP'; command: string }
  | { kind: 'LOOKUP'; command: string; caddieNumber: string }
  | {
      kind: 'LEAVE';
      command: string;
      shiftCode: string; // e.g. NP, 1/2P, NT, NKL...
      isHalfDay: boolean;
      caddieNumber: string;
      dates: string[]; // YYYY-MM-DD[]
      reason: string | null;
    }
  | {
      kind: 'CANCEL';
      command: string;
      shiftCode: string;
      caddieNumber: string;
      dates: string[];
    }
  | {
      kind: 'AMEND';
      command: string;
      shiftCode: string;
      caddieNumber: string;
      oldDate: string;
      newDate: string;
    }
  | { kind: 'INVALID_SYNTAX'; command: string; message: string }
  | { kind: 'NOT_A_COMMAND' };

function buildAliasLookup(rawAliases?: Record<string, unknown> | null) {
  const merged = mergeCommandAliases(rawAliases);
  const aliasToKey = new Map<string, ZaloCommandKey>();
  for (const [k, list] of Object.entries(merged) as Array<[ZaloCommandKey, string[]]>) {
    for (const tok of list) {
      aliasToKey.set(tok.toLowerCase(), k);
    }
  }
  return { merged, aliasToKey };
}

function normalizeIncomingText(rawText: string): string {
  // Normalize Unicode NFC (iOS/macOS often send NFD) & strip zero-width / NBSP chars from Zalo
  return rawText
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

export function hasBotMentionInText(rawText: string, botNames: string[] = []): boolean {
  const text = normalizeIncomingText(rawText);
  if (!text) return false;
  for (const name of botNames) {
    const clean = normalizeIncomingText(name);
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    if (new RegExp(`@${escaped}(?=$|[\\s,:-])`, 'i').test(text)) {
      return true;
    }
  }
  // Also catch explicit @bot mention tokens (e.g. "@bot", "@BotCaddie", "@Bot quản lý...")
  if (/(?:^|\s)@bot\b/i.test(text)) return true;
  return false;
}

export function stripBotMentionPrefix(rawText: string, botNames: string[] = []): string {
  let text = normalizeIncomingText(rawText);
  if (!text) return '';

  // Remove configured @BotName mentions anywhere as standalone prefix/suffix or entire line
  for (const name of botNames) {
    const clean = normalizeIncomingText(name);
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const exactRe = new RegExp(`^@${escaped}\\s*[,:-]?\\s*$`, 'i');
    if (exactRe.test(text)) return '';
    const startRe = new RegExp(`^@${escaped}\\s*[,:-]?\\s*`, 'i');
    const endRe = new RegExp(`\\s*[,:-]?\\s*@${escaped}\\s*$`, 'i');
    text = text.replace(startRe, '').replace(endRe, '').trim();
  }

  // Fallback: remove generic single-token leading @mention if followed by text
  text = text.replace(/^@[^\s@]+\s+(?=[/\!a-zA-Z0-9#])/i, '').trim();
  // Fallback: remove generic trailing single-token @mention (e.g. "hd @mybot")
  text = text.replace(/\s+@[^\s@]+$/i, '').trim();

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

  let m = clean.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    if (!isValidYMD(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  m = clean.match(/^(\d{1,2})[./-](\d{1,2})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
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
    const rangeMatch = part.match(
      /^(\d{1,2}[./-]\d{1,2}(?:[./-]\d{4})?)\s*[-–~]\s*(\d{1,2}[./-]\d{1,2}(?:[./-]\d{4})?)$/
    );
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
  return /^\d{1,2}[./-]\d{1,2}(?:[./-]\d{4})?(?:[-–~]\d{1,2}[./-]\d{1,2}(?:[./-]\d{4})?)?$/.test(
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

const SHORT_LEAVE_CODE_MAP: Record<string, string> = {
  nt: 'NT',
  np: 'NP',
  nkl: 'NKL',
  nol: 'NKL',
  nbg: 'NBG',
  nb: 'NBG',
  nl: 'NL',
  nbl: 'NBL',
  nbt: 'NBT',
  no: 'NỐ',
  'nố': 'NỐ',
  nco: 'NCỐ',
  'ncố': 'NCỐ',
  nbh: 'NBH',
  nts: 'NTS',
};

function resolveLeaveCodeToken(
  tok: string,
  aliasToKey: Map<string, ZaloCommandKey>
): string | null {
  const lower = tok.toLowerCase().replace(/^[/!]/, '');
  const mappedKey = aliasToKey.get(lower);
  if (mappedKey && mappedKey in COMMAND_KEY_TO_SHIFT) {
    return COMMAND_KEY_TO_SHIFT[mappedKey] ?? null;
  }
  if (lower in SHORT_LEAVE_CODE_MAP) {
    return SHORT_LEAVE_CODE_MAP[lower];
  }
  return null;
}

function normalizeNaturalLine(stripped: string): string {
  let s = stripped.trim();
  // Remove optional leading prefix like "caddie 03 ...", "cd 03 ...", "số 03 ...", "so 03 ..."
  s = s.replace(/^(?:caddie|cadi|cd|số|so)\s+(?=#?\d{1,4}(?:[\s,.:-]|$))/i, '');
  // Normalize separator right after caddie number: "03 - xnp 28/12" or "03: xnp 28/12" or "03. xnp 28/12"
  s = s.replace(/^(#?\d{1,4})\s*[:;.,-]\s+(?=[a-zA-ZđĐ/!])/i, '$1 ');
  return s.trim();
}

function skipOptionalNgayToken(tokens: string[], startIdx: number): number {
  let idx = startIdx;
  if (idx < tokens.length) {
    const t = tokens[idx].toLowerCase().replace(/[:.,]/g, '');
    if (t === 'ngày' || t === 'ngay') idx += 1;
  }
  return idx;
}

export function looksLikeBotAttempt(rawText: string, botNames: string[] = []): boolean {
  const normalized = normalizeIncomingText(rawText);
  if (!normalized) return false;
  if (hasBotMentionInText(normalized, botNames)) return true;

  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const dateRe = /\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/;
  const leaveKeywordRe =
    /\b(?:nghỉ|nghi|phép|phep|ốm|om|bù|bu|lễ|le|thai\s*sản|thai\s*san|bảo\s*hiểm|bao\s*hiem|xnt|xnp|xnkl|xnol|xnb|xnl|xnbl|xnbt|xno|xnco|xnbh|xnts|nt|np|nkl|nbg|nl|nbl|nbt|huy|hủy|doi|đổi|dc|tracuu)\b/i;

  for (const line of lines) {
    const cleaned = normalizeNaturalLine(stripBotMentionPrefix(line, botNames));
    if (!cleaned) continue;
    const startsWithCaddie = /^#?\d{1,4}(?:\s|$)/.test(cleaned);
    if (startsWithCaddie && (dateRe.test(cleaned) || leaveKeywordRe.test(cleaned))) {
      return true;
    }
    if (/^(?:caddie|cadi|cd)\s+#?\d{1,4}\b/i.test(line)) {
      return true;
    }
  }
  return false;
}

export function parseCaddieCommandLine(
  rawLine: string,
  opts?: {
    refYMD?: string;
    botNames?: string[];
    commandAliases?: Record<string, unknown> | null;
  }
): ParsedCaddieCommand {
  const refYMD = opts?.refYMD ?? getTodayVN();
  const stripped = normalizeNaturalLine(stripBotMentionPrefix(rawLine, opts?.botNames ?? []));
  if (!stripped) return { kind: 'NOT_A_COMMAND' };

  const tokens = stripped.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { kind: 'NOT_A_COMMAND' };

  const { merged, aliasToKey } = buildAliasLookup(opts?.commandAliases);
  const cmd = tokens[0].toLowerCase().replace(/^[/!]/, '');

  // Leave commands — check if Caddie-first syntax: "<caddieNumber> <cmd> ..."
  if (tokens.length >= 2 && isCaddieNumberToken(tokens[0]) && !isDateLikeToken(tokens[0])) {
    const secondCmd = tokens[1].toLowerCase().replace(/^[/!]/, '');
    const secondKey = aliasToKey.get(secondCmd);
    const secondShortShift = SHORT_LEAVE_CODE_MAP[secondCmd] ?? null;
    if (secondKey || secondShortShift) {
      const caddieNumber = cleanCaddieNumber(tokens[0]);

      if (secondKey === 'LOOKUP') {
        return { kind: 'LOOKUP', command: secondCmd, caddieNumber };
      }

      if (secondKey === 'CANCEL') {
        const ex = `${caddieNumber} ${secondCmd} ${merged.NP[0]} 24/12`;
        const argStart = skipOptionalNgayToken(tokens, 2);
        if (argStart >= tokens.length) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Thiếu ngày cần hủy. Ví dụ đúng: ${ex} (hoặc ${caddieNumber} ${secondCmd} 24/12)`,
          };
        }
        // Shorthand: "03 huy 24/12" (without leave code)
        if (isDateLikeToken(tokens[argStart])) {
          const dates = parseDateExpression(tokens.slice(argStart).join(' '), refYMD);
          if (!dates || dates.length === 0) {
            return {
              kind: 'INVALID_SYNTAX',
              command: secondCmd,
              message: `Ngày cần hủy không hợp lệ. Ví dụ đúng: ${caddieNumber} ${secondCmd} 24/12`,
            };
          }
          return { kind: 'CANCEL', command: secondCmd, shiftCode: 'ANY', caddieNumber, dates };
        }
        const shiftCode = resolveLeaveCodeToken(tokens[argStart], aliasToKey);
        if (!shiftCode) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Không nhận diện được loại nghỉ cần hủy. Ví dụ đúng: ${ex}`,
          };
        }
        const dateStart = skipOptionalNgayToken(tokens, argStart + 1);
        if (dateStart >= tokens.length) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Thiếu ngày cần hủy. Ví dụ đúng: ${ex}`,
          };
        }
        const dates = parseDateExpression(tokens.slice(dateStart).join(' '), refYMD);
        if (!dates || dates.length === 0) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Ngày cần hủy không hợp lệ. Ví dụ đúng: ${ex}`,
          };
        }
        return { kind: 'CANCEL', command: secondCmd, shiftCode, caddieNumber, dates };
      }

      if (secondKey === 'AMEND') {
        const ex = `${caddieNumber} ${secondCmd} ${merged.NP[0]} 24/12 sang 27/12`;
        if (tokens.length < 6) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Sai cú pháp đổi ngày. Ví dụ đúng: ${ex}`,
          };
        }
        const shiftCode = resolveLeaveCodeToken(tokens[2], aliasToKey);
        if (!shiftCode) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Không nhận diện được loại nghỉ cần đổi. Ví dụ đúng: ${ex}`,
          };
        }
        const rest = tokens.slice(3).join(' ').replace(/\bngày\s+/gi, '');
        const m = rest.match(
          /^(\d{1,2}[./-]\d{1,2}(?:[./-]\d{4})?)\s+(?:sang|->|=>)\s+(\d{1,2}[./-]\d{1,2}(?:[./-]\d{4})?)$/i
        );
        if (!m) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Sai cú pháp đổi ngày. Ví dụ đúng: ${ex}`,
          };
        }
        const oldDate = parseSingleDateToken(m[1], refYMD);
        const newDate = parseSingleDateToken(m[2], refYMD);
        if (!oldDate || !newDate) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: 'Ngày cũ hoặc ngày mới không hợp lệ.',
          };
        }
        return { kind: 'AMEND', command: secondCmd, shiftCode, caddieNumber, oldDate, newDate };
      }

      const baseShiftFirst =
        (secondKey ? COMMAND_KEY_TO_SHIFT[secondKey] : undefined) ?? secondShortShift;
      if (baseShiftFirst) {
        let idx = skipOptionalNgayToken(tokens, 2);
        const dateTokens: string[] = [];
        while (idx < tokens.length) {
          const tok = tokens[idx];
          if (isDateLikeToken(tok)) {
            dateTokens.push(tok.replace(/,+$/, ''));
            idx += 1;
            if (!tok.endsWith(',') && tokens[idx] !== ',') break;
            if (tokens[idx] === ',') idx += 1;
          } else {
            break;
          }
        }
        const dates = parseDateExpression(dateTokens.join(', '), refYMD);
        if (!dates || dates.length === 0) {
          return {
            kind: 'INVALID_SYNTAX',
            command: secondCmd,
            message: `Thiếu hoặc sai ngày nghỉ. Ví dụ đúng: ${caddieNumber} ${secondCmd} 24/12`,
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
        const shiftCode = isHalfDay && baseShiftFirst === 'NP' ? '1/2P' : baseShiftFirst;
        return {
          kind: 'LEAVE',
          command: secondCmd,
          shiftCode,
          isHalfDay,
          caddieNumber,
          dates,
          reason: reasonText.length > 0 ? reasonText : null,
        };
      }
    }
  }

  const matchedKey = aliasToKey.get(cmd);
  if (!matchedKey) {
    return { kind: 'NOT_A_COMMAND' };
  }

  if (matchedKey === 'HELP') {
    return { kind: 'HELP', command: cmd };
  }

  if (matchedKey === 'LOOKUP') {
    if (tokens.length >= 2 && isCaddieNumberToken(tokens[1]) && !isDateLikeToken(tokens[1])) {
      return { kind: 'LOOKUP', command: cmd, caddieNumber: cleanCaddieNumber(tokens[1]) };
    }
    return {
      kind: 'INVALID_SYNTAX',
      command: cmd,
      message: `Thiếu hoặc sai Mã Caddie. Ví dụ đúng: 03 ${merged.LOOKUP[0]}`,
    };
  }

  if (matchedKey === 'CANCEL') {
    const ex = `03 ${merged.CANCEL[0]} ${merged.NP[0]} 24/12`;
    if (tokens.length < 3) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Sai cú pháp hủy nghỉ. Ví dụ đúng: ${ex}`,
      };
    }
    const shiftCode = resolveLeaveCodeToken(tokens[1], aliasToKey);
    if (!shiftCode) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Không nhận diện được loại nghỉ cần hủy. Ví dụ đúng: ${ex}`,
      };
    }
    if (!isCaddieNumberToken(tokens[2]) || isDateLikeToken(tokens[2])) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Thiếu Mã Caddie. Ví dụ đúng: ${ex}`,
      };
    }
    if (tokens.length < 4) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Thiếu ngày cần hủy. Ví dụ đúng: ${ex}`,
      };
    }
    const caddieNumber = cleanCaddieNumber(tokens[2]);
    const dateExpr = tokens.slice(3).join(' ');
    const dates = parseDateExpression(dateExpr, refYMD);
    if (!dates || dates.length === 0) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Ngày cần hủy không hợp lệ. Ví dụ đúng: ${ex}`,
      };
    }
    return { kind: 'CANCEL', command: cmd, shiftCode, caddieNumber, dates };
  }

  if (matchedKey === 'AMEND') {
    const ex = `03 ${merged.AMEND[0]} ${merged.NP[0]} 24/12 sang 27/12`;
    if (tokens.length < 3) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Sai cú pháp đổi ngày. Ví dụ đúng: ${ex}`,
      };
    }
    const shiftCode = resolveLeaveCodeToken(tokens[1], aliasToKey);
    if (!shiftCode) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Không nhận diện được loại nghỉ cần đổi. Ví dụ đúng: ${ex}`,
      };
    }
    if (!isCaddieNumberToken(tokens[2]) || isDateLikeToken(tokens[2])) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Thiếu Mã Caddie. Ví dụ đúng: ${ex}`,
      };
    }
    if (tokens.length < 6) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Sai cú pháp đổi ngày. Ví dụ đúng: ${ex}`,
      };
    }
    const caddieNumber = cleanCaddieNumber(tokens[2]);
    const rest = tokens.slice(3).join(' ');
    const m = rest.match(
      /^(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\s+(?:sang|->|=>)\s+(\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)$/i
    );
    if (!m) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Sai cú pháp đổi ngày. Ví dụ đúng: ${ex}`,
      };
    }
    const oldDate = parseSingleDateToken(m[1], refYMD);
    const newDate = parseSingleDateToken(m[2], refYMD);
    if (!oldDate || !newDate) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: 'Ngày cũ hoặc ngày mới không hợp lệ.',
      };
    }
    return { kind: 'AMEND', command: cmd, shiftCode, caddieNumber, oldDate, newDate };
  }

  // Leave commands (backward compatibility: "<cmd> <caddieNumber> <date> [reason]")
  const baseShift = COMMAND_KEY_TO_SHIFT[matchedKey];
  if (baseShift) {
    if (tokens.length < 2 || !isCaddieNumberToken(tokens[1]) || isDateLikeToken(tokens[1])) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Thiếu Mã Caddie. Ví dụ đúng: 03 ${cmd} 24/12`,
      };
    }

    const caddieNumber = cleanCaddieNumber(tokens[1]);
    let idx = 2;

    const dateTokens: string[] = [];
    while (idx < tokens.length) {
      const tok = tokens[idx];
      if (isDateLikeToken(tok)) {
        dateTokens.push(tok.replace(/,+$/, ''));
        idx += 1;
        if (!tok.endsWith(',') && tokens[idx] !== ',') break;
        if (tokens[idx] === ',') idx += 1;
      } else {
        break;
      }
    }

    const dates = parseDateExpression(dateTokens.join(', '), refYMD);
    if (!dates || dates.length === 0) {
      return {
        kind: 'INVALID_SYNTAX',
        command: cmd,
        message: `Thiếu hoặc sai ngày nghỉ. Ví dụ đúng: 03 ${cmd} 24/12`,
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
      command: cmd,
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
  opts?: {
    refYMD?: string;
    botNames?: string[];
    commandAliases?: Record<string, unknown> | null;
  }
): ParsedCaddieCommand[] {
  const lines = normalizeIncomingText(rawText)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  return lines
    .map((line) => parseCaddieCommandLine(line, opts))
    .filter((r) => r.kind !== 'NOT_A_COMMAND');
}

export function buildCaddieHelpText(): string {
  return [
    '📋 HƯỚNG DẪN BÁO NGHỈ CADDIE — NHÓM QUẢN LÝ (BOT ZALO)',
    '────────────────────────',
    'Nhắn trực tiếp kèm Mã Caddie (03, 05, 137... — KHÔNG dùng Mã NV 9xxx).',
    'Có thể nhắn nhiều dòng trong cùng 1 tin nhắn để báo nghỉ cho nhiều Caddie.',
    '',
    '1. Báo nghỉ:',
    '   • Nghỉ tuần:  03 xnt 25/12  (hoặc 03 nt 25/12)',
    '   • Nghỉ phép:  03 xnp 25/12  (hoặc 03 np 25/12)',
    '   • Nửa phép:   03 xnp 25/12 0,5',
    '   • Nhiều ngày: 03 xnp 25/12-27/12  hoặc  03 xnp 25/12, 27/12',
    '   • Loại khác:  xnkl, xnb, xnl, xnbl, xnbt, xno, xnco, xnbh, xnts',
    '',
    '2. Đổi / Hủy ngày nghỉ:',
    '   • 03 huy 25/12  hoặc  03 huy xnp 25/12',
    '   • 03 dc xnp 25/12 sang 27/12',
    '',
    '3. Tra cứu phép còn lại:',
    '   • 03 tracuu',
  ].join('\n');
}
