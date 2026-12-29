import { prisma } from '../../config/db';
import { AppError } from '../../utils/errors';
import { normalizeCaddieNumber } from '../../utils/caddieImport.util';
import {
  calculateEmployeeLeaveLedger,
  getAvailableLeaveAsOfDate,
  getContractDateYMD,
} from '../../utils/leaveBalance.util';
import {
  isCaddieDepartment,
  isCaddieManagerPosition,
} from '../../utils/phepNamImport.util';
import { evaluateShift, requiresLeaveApprovalCode, type ShiftRuleInput } from '../../utils/shiftFormula.util';
import { formatDMY, formatYMD, getTodayVN, getWeekByDate, parseYMD } from '../../utils/week2027.util';
import { assertMaxOneWeeklyOffPerWeek } from '../../utils/weeklyOffGuard.util';
import {
  looksLikeBotAttempt,
  parseCaddieMessage,
  SHIFT_TO_LABEL,
  type ParsedCaddieCommand,
} from './zalo.parser';
import {
  mergeReplyTemplates,
  renderReplyTemplate,
} from './zalo.templates';
import { bumpRealtimeTopics } from '../realtime/realtime.service';
import {
  createHrNotification,
  type CreateHrNotificationInput,
} from '../../utils/hrNotification.util';
import type { ZaloWebhookEvent } from './zalo.client';

function formatNowVN(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

export interface ProcessZaloMessageParams {
  botId: string;
  botDisplayName?: string | null;
  approvalMode: string; // 'AUTO_APPROVE' | 'REQUIRE_APPROVAL'
  replyMode?: string; // 'DAILY_DIGEST' | 'IMMEDIATE'
  digestHour?: number;
  autoRegisterGroups: boolean;
  replyTemplates?: Record<string, unknown> | null;
  commandAliases?: Record<string, unknown> | null;
  messageId: string;
  chatId: string;
  chatType: string;
  zaloUserId: string;
  zaloDisplayName?: string | null;
  rawText: string;
  isBot?: boolean;
  dryRun?: boolean; // true for web simulator (no inbox event / no Zalo send)
}

export interface ProcessZaloMessageResult {
  outcome:
    | 'LEAVE_RECORDED'
    | 'LEAVE_CANCELLED'
    | 'LEAVE_AMENDED'
    | 'LOOKUP'
    | 'HELP'
    | 'REJECTED_NON_CADDIE'
    | 'UNRECOGNIZED'
    | 'ERROR'
    | 'IGNORED'
    | 'DUPLICATE';
  parsedCommand: string | null;
  replyText: string | null;
  shouldSendReply: boolean;
  digestLines?: string[];
  digestQueued?: boolean;
}

const NON_CADDIE_REJECTION_TEXT =
  '⛔ Bot Zalo này chỉ ghi nhận lịch nghỉ cho nhân sự Caddie (có số Caddie).\nCác bộ phận khác và Quản lý vui lòng thao tác trực tiếp trên Lịch chia ca tuần của hệ thống HRM.';

export const GENERIC_ZALO_ERROR_MESSAGE =
  'Phòng Hành chính - Nhân sự (HCNS) hiện chưa thể xử lý yêu cầu của bạn. Vui lòng thử lại sau hoặc báo trực tiếp Phòng HCNS.';

export const GENERIC_ZALO_PARTIAL_WARNING =
  '⚠ Một số ngày chưa thể ghi nhận do lỗi hệ thống, vui lòng thử lại sau hoặc báo trực tiếp Phòng HCNS.';

export interface ClassifiedZaloError {
  isBusinessError: boolean;
  userMessage: string;
  logDetail: string;
}

export function classifyZaloCommandError(err: unknown): ClassifiedZaloError {
  if (err instanceof AppError) {
    return {
      isBusinessError: true,
      userMessage: err.message,
      logDetail: `[${err.code}] ${err.message}`,
    };
  }

  let detail = 'Unknown error';
  if (err instanceof Error) {
    const rawCode = (err as { code?: unknown }).code;
    const code = typeof rawCode === 'string' ? `[${rawCode}] ` : '';
    detail = `${err.name}: ${code}${err.message}`;
  } else if (typeof err === 'string') {
    detail = err;
  } else {
    try {
      detail = JSON.stringify(err);
    } catch {
      detail = String(err);
    }
  }

  const normalizedDetail = detail.replace(/\s+/g, ' ').trim().slice(0, 1000);
  return {
    isBusinessError: false,
    userMessage: GENERIC_ZALO_ERROR_MESSAGE,
    logDetail: normalizedDetail || 'Unknown error',
  };
}

async function getSystemFallbackUserId(): Promise<string | null> {
  const admin = await prisma.user.findFirst({
    where: { isActive: true, role: { in: ['ADMIN', 'HR_MANAGER'] } },
    orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    select: { id: true },
  });
  return admin?.id ?? null;
}

function isEligibleCaddie(emp: {
  status: string;
  caddieNumber: string | null;
  position: string;
  department: { code: string };
}): boolean {
  if (emp.status !== 'ACTIVE') return false;
  if (!isCaddieDepartment(emp.department.code)) return false;
  if (!emp.caddieNumber) return false;
  if (isCaddieManagerPosition(emp.position)) return false;
  return true;
}

export function getCaddieNumberCandidates(raw: string): string[] {
  const norm = normalizeCaddieNumber(raw);
  const digits = raw.replace(/\D/g, '');
  const set = new Set<string>();
  if (norm) set.add(norm);
  if (digits) {
    set.add(digits);
    const num = Number(digits);
    if (Number.isFinite(num) && num >= 0) {
      set.add(String(num));
      set.add(String(num).padStart(2, '0'));
    }
  }
  return Array.from(set);
}

export function buildEmployeeCodeMistakeMessage(
  inputCode: string,
  caddieNumber: string
): string {
  return `⚠️ "${inputCode}" là Mã nhân viên, không phải Mã Caddie.\nVui lòng dùng Mã Caddie (số #${caddieNumber}, VD: ${caddieNumber} xnp 24/12).`;
}

async function resolveTargetCaddie(explicitCaddieNumber: string) {
  const include = {
    department: {
      include: { shiftRules: true },
    },
    user: { select: { id: true } },
    annualLeaveConfigs: true,
  };

  const rawCode = explicitCaddieNumber.trim();
  const candidates = getCaddieNumberCandidates(rawCode);
  const norm = normalizeCaddieNumber(rawCode);
  const emp = await prisma.employee.findFirst({
    where: { caddieNumber: { in: candidates } },
    include,
  });
  if (!emp) {
    // Check if user mistakenly entered employeeCode (e.g., 9069) instead of caddieNumber (e.g., 03)
    const byEmpCode = await prisma.employee.findUnique({
      where: { employeeCode: rawCode.replace(/^#/, '').toUpperCase() },
      select: {
        employeeCode: true,
        caddieNumber: true,
        fullName: true,
        status: true,
        position: true,
        department: { select: { code: true } },
      },
    });
    if (byEmpCode && isEligibleCaddie(byEmpCode) && byEmpCode.caddieNumber) {
      return {
        emp: null,
        error: buildEmployeeCodeMistakeMessage(
          rawCode.replace(/^#/, ''),
          byEmpCode.caddieNumber
        ),
        nonCaddie: false,
      };
    }
    return {
      emp: null,
      error: `Không tìm thấy Caddie #${norm} trong hệ thống nhân sự. Lưu ý: nhập Mã Caddie (số caddie), không nhập Mã nhân viên.`,
      nonCaddie: false,
    };
  }
  if (!isEligibleCaddie(emp)) {
    return { emp: null, error: NON_CADDIE_REJECTION_TEXT, nonCaddie: true };
  }
  return { emp, error: null, nonCaddie: false };
}

async function computeCaddieLeaveSummary(employeeId: string, year: number, asOfYMD: string) {
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      contractDate: true,
      joinDate: true,
      annualLeaveConfigs: { where: { year }, take: 1 },
      schedules: {
        where: {
          workDate: {
            gte: parseYMD(`${year}-01-01`),
            lte: parseYMD(`${year}-12-31`),
          },
          OR: [
            { isWorking: false },
            { shiftCode: { contains: '1/2P', mode: 'insensitive' } },
          ],
        },
        select: { workDate: true, shiftCode: true, cellNote: true },
        orderBy: { workDate: 'asc' },
      },
    },
  });
  if (!emp) return null;

  const cfg = emp.annualLeaveConfigs[0];
  const calc = calculateEmployeeLeaveLedger(
    {
      year,
      contractDateYMD: getContractDateYMD(emp),
      annualEntitlement: cfg ? Number(cfg.annualEntitlement) : null,
      seniorityDaysOverride:
        cfg?.seniorityDaysOverride != null ? Number(cfg.seniorityDaysOverride) : null,
      carryOverDays: cfg ? Number(cfg.carryOverDays) : 0,
      carryOverExpiryDateYMD: cfg ? formatYMD(cfg.carryOverExpiryDate) : `${year}-03-31`,
      asOfDateYMD: asOfYMD.startsWith(`${year}-`) ? asOfYMD : `${year}-12-31`,
    },
    emp.schedules.map((s) => ({
      workDate: formatYMD(s.workDate),
      shiftCode: s.shiftCode,
      note: s.cellNote,
    }))
  );
  const avail = getAvailableLeaveAsOfDate(calc, asOfYMD.startsWith(`${year}-`) ? asOfYMD : `${year}-12-31`);
  return { calc, avail };
}

export async function processZaloIncomingMessage(
  params: ProcessZaloMessageParams
): Promise<ProcessZaloMessageResult> {
  const rawText = params.rawText.trim();
  if (params.isBot || !rawText) {
    return { outcome: 'IGNORED', parsedCommand: null, replyText: null, shouldSendReply: false };
  }

  // Deduplication + group authorization in parallel to cut cold-start round-trips
  const isGroupChat = String(params.chatType || '').toUpperCase() === 'GROUP';
  let existingGroupIdToTouch: string | null = null;
  if (!params.dryRun) {
    const [exists, group] = await Promise.all([
      prisma.zaloInboxEvent.findUnique({
        where: { messageId: params.messageId },
        select: { id: true },
      }),
      isGroupChat
        ? prisma.zaloGroup.findUnique({
            where: { chatId: params.chatId },
            select: { id: true, isActive: true },
          })
        : Promise.resolve(null),
    ]);

    if (exists) {
      return { outcome: 'DUPLICATE', parsedCommand: null, replyText: null, shouldSendReply: false };
    }

    if (isGroupChat) {
      if (!group) {
        if (params.autoRegisterGroups) {
          await prisma.zaloGroup.create({
            data: {
              botId: params.botId,
              chatId: params.chatId,
              name: `Nhóm Zalo ${params.chatId.slice(-6)}`,
              isActive: true,
              lastMessageAt: new Date(),
            },
          });
        } else {
          return { outcome: 'IGNORED', parsedCommand: null, replyText: null, shouldSendReply: false };
        }
      } else if (!group.isActive) {
        return { outcome: 'IGNORED', parsedCommand: null, replyText: null, shouldSendReply: false };
      } else {
        existingGroupIdToTouch = group.id;
      }
    }
  }

  const touchGroup = () =>
    existingGroupIdToTouch
      ? prisma.zaloGroup.update({
          where: { id: existingGroupIdToTouch },
          data: { lastMessageAt: new Date() },
        })
      : Promise.resolve(null);

  const todayYMD = getTodayVN();
  const botNames = params.botDisplayName ? [params.botDisplayName] : [];
  const effectiveReplyMode = params.replyMode ?? 'DAILY_DIGEST';
  const isDailyDigest = effectiveReplyMode === 'DAILY_DIGEST';
  const digestHour = params.digestHour ?? 18;
  const commands = parseCaddieMessage(rawText, {
    refYMD: todayYMD,
    botNames,
    commandAliases: params.commandAliases,
  });

  if (commands.length === 0) {
    if (looksLikeBotAttempt(rawText, botNames)) {
      const unrecognizedReply = [
        '⚠ BP.HCNS chưa nhận diện được tin nhắn báo nghỉ của bạn.',
        'Vui lòng nhắn theo cú pháp: <Số caddie> <Loại nghỉ> <Ngày>',
        'VD: 03 xnp 28/12 hoặc 03 xnt 28/12 (nhắn "hd" để xem hướng dẫn).',
      ].join('\n');

      if (!params.dryRun) {
        await prisma.zaloInboxEvent.create({
          data: {
            botId: params.botId,
            messageId: params.messageId,
            chatId: params.chatId,
            zaloUserId: params.zaloUserId,
            zaloDisplayName: params.zaloDisplayName ?? null,
            rawText,
            parsedCommand: null,
            outcome: 'UNRECOGNIZED',
            replyText: unrecognizedReply,
            replySent: false,
          },
        });
        await Promise.allSettled([
          touchGroup(),
          bumpRealtimeTopics(['zalo_bot'], { actorId: null, summary: null }),
        ]);
      }

      return {
        outcome: 'UNRECOGNIZED',
        parsedCommand: null,
        replyText: unrecognizedReply,
        shouldSendReply: true,
        digestLines: [],
        digestQueued: false,
      };
    }

    if (!params.dryRun && existingGroupIdToTouch) {
      await touchGroup().catch(() => null);
    }

    return {
      outcome: 'IGNORED',
      parsedCommand: null,
      replyText: null,
      shouldSendReply: false,
      digestLines: [],
      digestQueued: false,
    };
  }

  const immediateReplies: string[] = [];
  const queuedDigestLines: string[] = [];
  const pendingNotifications: CreateHrNotificationInput[] = [];
  const technicalErrors: string[] = [];
  let finalOutcome: ProcessZaloMessageResult['outcome'] = 'IGNORED';
  const parsedCommandNames = commands
    .filter((c): c is Exclude<typeof c, { kind: 'NOT_A_COMMAND' }> => c.kind !== 'NOT_A_COMMAND')
    .map((c) => c.command)
    .join(',');

  for (const cmd of commands) {
    try {
      const res = await handleSingleCommand(
        cmd,
        params,
        todayYMD,
        pendingNotifications,
        technicalErrors
      );
      if (res.outcome !== 'IGNORED') finalOutcome = res.outcome;

      const isConfirmableAction =
        res.outcome === 'LEAVE_RECORDED' ||
        res.outcome === 'LEAVE_CANCELLED' ||
        res.outcome === 'LEAVE_AMENDED';

      if (isDailyDigest && isConfirmableAction && res.digestLine) {
        queuedDigestLines.push(res.digestLine);
      } else if (res.reply) {
        immediateReplies.push(res.reply);
      }
    } catch (err) {
      finalOutcome = 'ERROR';
      const classified = classifyZaloCommandError(err);
      if (classified.isBusinessError) {
        immediateReplies.push(`❌ ${classified.userMessage}`);
      } else {
        technicalErrors.push(classified.logDetail);
        console.error('[ZaloBot][Command]', {
          messageId: params.messageId,
          chatId: params.chatId,
          rawText,
          error: classified.logDetail,
        });
        const genericLine = `❌ ${GENERIC_ZALO_ERROR_MESSAGE}`;
        if (!immediateReplies.includes(genericLine)) {
          immediateReplies.push(genericLine);
        }
      }
    }
  }

  // Group consecutive immediate replies sharing the same short header (e.g. "BP.HCNS xác nhận:")
  const groupedImmediate: string[] = [];
  for (const r of immediateReplies) {
    const firstNl = r.indexOf('\n');
    if (firstNl > 0 && groupedImmediate.length > 0) {
      const hdr = r.slice(0, firstNl).trim();
      const body = r.slice(firstNl + 1).trim();
      const prevIdx = groupedImmediate.length - 1;
      const prevFirstNl = groupedImmediate[prevIdx].indexOf('\n');
      const prevHdr =
        prevFirstNl > 0 ? groupedImmediate[prevIdx].slice(0, prevFirstNl).trim() : '';
      if (hdr.endsWith(':') && hdr === prevHdr && body) {
        groupedImmediate[prevIdx] = `${groupedImmediate[prevIdx]}\n${body}`;
        continue;
      }
    }
    groupedImmediate.push(r);
  }

  const immediateReplyText = groupedImmediate.length > 0 ? groupedImmediate.join('\n\n') : null;
  const hasQueuedDigest = queuedDigestLines.length > 0;
  const baseStoredReplyText =
    immediateReplyText && hasQueuedDigest
      ? `${immediateReplyText}\n\n[Chờ gửi tổng hợp ${String(digestHour).padStart(2, '0')}:00]\n${queuedDigestLines.join('\n')}`
      : immediateReplyText ?? (hasQueuedDigest ? queuedDigestLines.join('\n') : null);
  const techLogBlock =
    technicalErrors.length > 0
      ? `[Chi tiết lỗi hệ thống - chỉ hiển thị trong Log Bot]\n${technicalErrors.join('\n')}`
      : null;
  const storedReplyText = techLogBlock
    ? baseStoredReplyText
      ? `${baseStoredReplyText}\n\n${techLogBlock}`
      : techLogBlock
    : baseStoredReplyText;

  if (!params.dryRun) {
    // Persist inbox log immediately so Vercel timeouts never lose the audit record
    await prisma.zaloInboxEvent.create({
      data: {
        botId: params.botId,
        messageId: params.messageId,
        chatId: params.chatId,
        zaloUserId: params.zaloUserId,
        zaloDisplayName: params.zaloDisplayName ?? null,
        rawText,
        parsedCommand: parsedCommandNames.slice(0, 50),
        outcome: finalOutcome,
        replyText: storedReplyText,
        replySent: false,
        ...(hasQueuedDigest
          ? {
              digestLines: queuedDigestLines,
              digestStatus: 'PENDING',
            }
          : {}),
      },
    });

    const isLeaveChange =
      finalOutcome === 'LEAVE_RECORDED' ||
      finalOutcome === 'LEAVE_CANCELLED' ||
      finalOutcome === 'LEAVE_AMENDED';

    await Promise.allSettled([
      touchGroup(),
      ...pendingNotifications.map((n) => createHrNotification(n)),
      isLeaveChange
        ? bumpRealtimeTopics(
            ['schedules', 'leave_ledger', 'leave_requests', 'timesheets', 'notifications', 'zalo_bot'],
            {
              actorId: null,
              summary: `Zalo Bot: ${params.zaloDisplayName || 'Quản lý'} vừa ${
                finalOutcome === 'LEAVE_RECORDED'
                  ? 'báo nghỉ'
                  : finalOutcome === 'LEAVE_CANCELLED'
                    ? 'hủy lịch nghỉ'
                    : 'đổi ngày nghỉ'
              } (${rawText.slice(0, 60)})`,
            }
          )
        : bumpRealtimeTopics(['zalo_bot'], {
            actorId: null,
            summary: null,
          }),
    ]);
  }

  return {
    outcome: finalOutcome,
    parsedCommand: parsedCommandNames,
    replyText: immediateReplyText ?? (params.dryRun && hasQueuedDigest ? baseStoredReplyText : null),
    shouldSendReply: Boolean(immediateReplyText),
    digestLines: queuedDigestLines,
    digestQueued: hasQueuedDigest,
  };
}

async function handleSingleCommand(
  cmd: ParsedCaddieCommand,
  params: ProcessZaloMessageParams,
  todayYMD: string,
  pendingNotifications: CreateHrNotificationInput[],
  technicalErrors: string[]
): Promise<{
  outcome: ProcessZaloMessageResult['outcome'];
  reply: string | null;
  digestLine?: string | null;
}> {
  const templates = mergeReplyTemplates(params.replyTemplates);
  const recordedAt = formatNowVN();
  const simSuffix = params.dryRun ? ' (Chế độ mô phỏng)' : '';
  const senderName = params.zaloDisplayName || 'Chưa rõ tên Zalo';

  if (cmd.kind === 'HELP') {
    return { outcome: 'HELP', reply: templates.HELP };
  }

  if (cmd.kind === 'INVALID_SYNTAX') {
    return {
      outcome: 'ERROR',
      reply: `⚠ Phòng Hành chính - Nhân sự (HCNS) chưa thể ghi nhận do sai cú pháp: ${cmd.message}\nNhắn "hd" để xem hướng dẫn chi tiết.`,
    };
  }

  if (cmd.kind === 'NOT_A_COMMAND') {
    return { outcome: 'IGNORED', reply: null };
  }

  if (cmd.kind === 'LOOKUP') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie(cmd.caddieNumber);
    if (!emp) {
      return { outcome: nonCaddie ? 'REJECTED_NON_CADDIE' : 'ERROR', reply: error };
    }
    const year = Number(todayYMD.slice(0, 4)) >= 2027 ? Number(todayYMD.slice(0, 4)) : 2027;
    const summary = await computeCaddieLeaveSummary(emp.id, year, todayYMD);
    if (!summary) {
      return {
        outcome: 'ERROR',
        reply: '❌ Phòng HCNS hiện chưa thể tra cứu quỹ phép. Vui lòng thử lại sau.',
      };
    }
    const { calc, avail } = summary;
    return {
      outcome: 'LOOKUP',
      reply: renderReplyTemplate(templates.LOOKUP, {
        year,
        caddieNumber: emp.caddieNumber ?? '',
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        departmentCode: emp.department.code,
        zaloDisplayName: senderName,
        recordedAt,
        simSuffix,
        totalEntitlement: calc.totalEntitlement,
        annualEntitlement: calc.annualEntitlement,
        seniorityDays: calc.seniorityDays,
        carryOverDays: calc.carryOverDays,
        usedDays: calc.ytdTotals.TN,
        availableNow: avail.availableNow,
        fullYearRemaining: avail.fullYearRemaining,
        weeklyOffDays: calc.ytdTotals.NT,
      }),
    };
  }

  if (cmd.kind === 'LEAVE') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie(cmd.caddieNumber);
    if (!emp) {
      return { outcome: nonCaddie ? 'REJECTED_NON_CADDIE' : 'ERROR', reply: error };
    }

    const label = SHIFT_TO_LABEL[cmd.shiftCode] ?? cmd.shiftCode;
    const deptRules: ShiftRuleInput[] = emp.department.shiftRules.map((r) => ({
      shiftCode: r.shiftCode,
      category: r.category,
      countsAsWork: r.countsAsWork,
      workDaysWeight: Number(r.workDaysWeight),
      countsAsLunch: r.countsAsLunch,
      countsAsDinner: r.countsAsDinner,
      description: r.description,
    }));

    const fallbackUserId = emp.user?.id ?? (await getSystemFallbackUserId());
    const dateLabels = cmd.dates.map(formatDMY).join(', ');
    const noteText = cmd.reason ? `[Zalo] ${cmd.reason}`.slice(0, 255) : `[Zalo] ${label}`;
    const needsApproval =
      params.approvalMode === 'REQUIRE_APPROVAL' && requiresLeaveApprovalCode(cmd.shiftCode);

    const processedDates: string[] = [];
    const refCodes: string[] = [];
    const userErrors: string[] = [];
    let hasSystemError = false;

    for (const ymd of cmd.dates) {
      const year = Number(ymd.slice(0, 4));
      const week = getWeekByDate(ymd, year);
      try {
        if (cmd.shiftCode === 'NT') {
          await assertMaxOneWeeklyOffPerWeek({
            db: prisma,
            employeeId: emp.id,
            workDateYMD: ymd,
            shiftCode: 'NT',
            year,
          });
        }

        if (!params.dryRun) {
          const workDateObj = parseYMD(ymd);
          const existing = await prisma.dailySchedule.findUnique({
            where: { uq_employee_work_date: { employeeId: emp.id, workDate: workDateObj } },
          });

          if (!needsApproval) {
            const evaluated = evaluateShift({
              departmentCode: emp.department.code,
              rawShiftCode: cmd.shiftCode,
              departmentRules: deptRules,
              includeInLunch: emp.includeInLunch,
              includeInDinner: emp.includeInDinner,
              manualMealOverride: null,
            });
            await prisma.dailySchedule.upsert({
              where: { uq_employee_work_date: { employeeId: emp.id, workDate: workDateObj } },
              update: {
                shiftCode: evaluated.normalizedCode,
                isWorking: evaluated.isWorking,
                workUnits: evaluated.workUnits,
                hasLunch: evaluated.hasLunch,
                hasDinner: evaluated.hasDinner,
                cellNote: noteText,
                updatedById: fallbackUserId,
              },
              create: {
                employeeId: emp.id,
                workDate: workDateObj,
                shiftCode: evaluated.normalizedCode,
                isWorking: evaluated.isWorking,
                workUnits: evaluated.workUnits,
                hasLunch: evaluated.hasLunch,
                hasDinner: evaluated.hasDinner,
                cellNote: noteText,
                updatedById: fallbackUserId,
              },
            });
          }

          if (fallbackUserId && requiresLeaveApprovalCode(cmd.shiftCode)) {
            const lr = await prisma.leaveRequest.create({
              data: {
                employeeId: emp.id,
                departmentId: emp.departmentId,
                workDate: workDateObj,
                year,
                weekNumber: week?.weekNumber ?? 1,
                requestedShiftCode: cmd.shiftCode,
                previousShiftCode: existing?.shiftCode ?? null,
                reason: cmd.reason ?? 'Báo nghỉ qua nhóm Zalo',
                status: needsApproval ? 'PENDING_HR' : 'APPROVED',
                requestedById: fallbackUserId,
                ...(needsApproval
                  ? {}
                  : {
                      hrReviewedById: fallbackUserId,
                      hrReviewedAt: new Date(),
                      hrReviewNote: 'Ghi nhận tự động qua Zalo Bot Caddie',
                    }),
              },
            });
            refCodes.push(`#${lr.id.slice(0, 6).toUpperCase()}`);

            pendingNotifications.push({
              category: 'LEAVE',
              eventType: needsApproval ? 'LEAVE_REQUESTED' : 'LEAVE_AUTO_APPROVED',
              referenceType: 'LeaveRequest',
              referenceId: lr.id,
              departmentId: emp.departmentId,
              departmentCode: emp.department.code,
              actorName: params.zaloDisplayName || `Caddie #${emp.caddieNumber}`,
              employeeName: emp.fullName,
              employeeCode: emp.employeeCode,
              workDate: workDateObj,
              shiftCode: cmd.shiftCode,
              oldShiftCode: existing?.shiftCode ?? null,
              title: `[Zalo Caddie] #${emp.caddieNumber} ${emp.fullName} báo ${cmd.shiftCode}`,
              message: `Ngày ${formatDMY(ymd)} · ${label}${cmd.reason ? ` · Lý do: ${cmd.reason}` : ''}`,
            });
          }
        }
        processedDates.push(formatDMY(ymd));
      } catch (err) {
        const classified = classifyZaloCommandError(err);
        if (classified.isBusinessError) {
          userErrors.push(`${formatDMY(ymd)}: ${classified.userMessage}`);
        } else {
          hasSystemError = true;
          technicalErrors.push(`${formatDMY(ymd)}: ${classified.logDetail}`);
          console.error('[ZaloBot][LEAVE]', {
            messageId: params.messageId,
            caddieNumber: emp.caddieNumber,
            date: ymd,
            shiftCode: cmd.shiftCode,
            error: classified.logDetail,
          });
        }
      }
    }

    if (processedDates.length === 0) {
      if (userErrors.length > 0) {
        const extra = hasSystemError
          ? '\nMột số ngày khác hiện chưa thể xử lý do lỗi hệ thống, vui lòng thử lại sau.'
          : '';
        return {
          outcome: 'ERROR',
          reply: `❌ Phòng Hành chính - Nhân sự (HCNS) chưa thể ghi nhận yêu cầu:\n${userErrors.join('\n')}${extra}`,
        };
      }
      return {
        outcome: 'ERROR',
        reply: `❌ ${GENERIC_ZALO_ERROR_MESSAGE}`,
      };
    }

    const templateKey = needsApproval ? 'LEAVE_PENDING' : 'LEAVE_AUTO_APPROVED';
    const isDailyDigest = (params.replyMode ?? 'DAILY_DIGEST') === 'DAILY_DIGEST';
    const templateNeedsBalance = /\{\{\s*balanceLine\s*\}\}/.test(templates[templateKey] ?? '');
    let balanceLine = '';
    if (!isDailyDigest && templateNeedsBalance && (cmd.shiftCode === 'NP' || cmd.shiftCode === '1/2P')) {
      const targetYear = Number(cmd.dates[0].slice(0, 4));
      const sum = await computeCaddieLeaveSummary(emp.id, targetYear, cmd.dates[0]);
      if (sum) {
        balanceLine = `• Phép còn lại cả năm ${targetYear}: ${sum.avail.fullYearRemaining} ngày`;
      }
    }

    const status = needsApproval
      ? 'Đang chờ Phòng Hành chính - Nhân sự duyệt'
      : 'Đã ghi nhận trực tiếp vào Bảng phép & Chấm công';
    const dayWeight = cmd.shiftCode === '1/2P' ? 0.5 : 1;
    const totalDays = processedDates.length * dayWeight;
    const daysCount = `${String(totalDays).replace('.', ',')} ngày`;
    const firstDateDM = processedDates[0].slice(0, 5);

    const warningParts: string[] = [];
    if (userErrors.length > 0) {
      warningParts.push(`⚠ Bỏ qua ngày lỗi: ${userErrors.join('; ')}`);
    }
    if (hasSystemError) {
      warningParts.push(GENERIC_ZALO_PARTIAL_WARNING);
    }

    const reply = renderReplyTemplate(templates[templateKey], {
      status,
      caddieNumber: emp.caddieNumber ?? '',
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      departmentCode: emp.department.code,
      leaveLabel: label,
      shiftCode: cmd.shiftCode,
      command: cmd.command,
      dates: processedDates.join(', ') || dateLabels,
      firstDate: firstDateDM,
      daysCount,
      reason: cmd.reason ?? '',
      reasonLine: cmd.reason ? `• Lý do: ${cmd.reason}` : '',
      refCodeLine: refCodes.length > 0 ? `• Mã tham chiếu: ${refCodes.join(', ')}` : '',
      zaloDisplayName: senderName,
      recordedAt,
      balanceLine,
      warningLine: warningParts.join('\n'),
      simSuffix,
    });

    const datesJoined = processedDates.join(', ') || dateLabels;
    const digestLine = `${emp.fullName} - #${emp.caddieNumber ?? ''} - ${label} (${cmd.shiftCode}) - ${datesJoined}${needsApproval ? ' [chờ duyệt]' : ''}`;
    return { outcome: 'LEAVE_RECORDED', reply, digestLine };
  }

  if (cmd.kind === 'CANCEL') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie(cmd.caddieNumber);
    if (!emp) {
      return { outcome: nonCaddie ? 'REJECTED_NON_CADDIE' : 'ERROR', reply: error };
    }
    const cancelledLabels = new Set<string>();
    if (!params.dryRun) {
      for (const ymd of cmd.dates) {
        const dt = parseYMD(ymd);
        const existingSched = await prisma.dailySchedule.findUnique({
          where: { uq_employee_work_date: { employeeId: emp.id, workDate: dt } },
          select: { shiftCode: true },
        });
        const actualCode =
          cmd.shiftCode === 'ANY' ? existingSched?.shiftCode ?? 'nghỉ' : cmd.shiftCode;
        cancelledLabels.add(SHIFT_TO_LABEL[actualCode] ?? actualCode);

        await prisma.dailySchedule.deleteMany({
          where: { employeeId: emp.id, workDate: dt },
        });
        await prisma.leaveRequest.updateMany({
          where: {
            employeeId: emp.id,
            workDate: dt,
            status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED'] },
          },
          data: { status: 'CANCELLED' },
        });
        pendingNotifications.push({
          category: 'LEAVE',
          eventType: 'CADDIE_LEAVE_CANCELLED',
          referenceType: 'DailySchedule',
          referenceId: emp.id,
          departmentId: emp.departmentId,
          departmentCode: emp.department.code,
          actorName: params.zaloDisplayName || `Caddie #${emp.caddieNumber}`,
          employeeName: emp.fullName,
          employeeCode: emp.employeeCode,
          workDate: dt,
          shiftCode: null,
          oldShiftCode: actualCode,
          title: `[Zalo Caddie] Hủy nghỉ ${actualCode} của #${emp.caddieNumber} ${emp.fullName}`,
          message: `Ngày ${formatDMY(ymd)} đã được hủy qua nhóm Zalo.`,
        });
      }
    }
    const label =
      cancelledLabels.size > 0
        ? Array.from(cancelledLabels).join(', ')
        : cmd.shiftCode === 'ANY'
          ? 'Lịch nghỉ'
          : (SHIFT_TO_LABEL[cmd.shiftCode] ?? cmd.shiftCode);
    const cancelDatesJoined = cmd.dates.map(formatDMY).join(', ');
    return {
      outcome: 'LEAVE_CANCELLED',
      reply: renderReplyTemplate(templates.CANCEL, {
        status: 'Đã hủy trên hệ thống & đang cập nhật đối chiếu',
        caddieNumber: emp.caddieNumber ?? '',
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        departmentCode: emp.department.code,
        leaveLabel: label,
        shiftCode: cmd.shiftCode,
        dates: cancelDatesJoined,
        zaloDisplayName: senderName,
        recordedAt,
        simSuffix,
      }),
      digestLine: `${emp.fullName} - #${emp.caddieNumber ?? ''} - Hủy ${label} - ${cancelDatesJoined}`,
    };
  }

  if (cmd.kind === 'AMEND') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie(cmd.caddieNumber);
    if (!emp) {
      return { outcome: nonCaddie ? 'REJECTED_NON_CADDIE' : 'ERROR', reply: error };
    }
    if (!params.dryRun) {
      const oldDt = parseYMD(cmd.oldDate);
      const newDt = parseYMD(cmd.newDate);
      await prisma.dailySchedule.deleteMany({
        where: { employeeId: emp.id, workDate: oldDt },
      });
      const deptRules: ShiftRuleInput[] = emp.department.shiftRules.map((r) => ({
        shiftCode: r.shiftCode,
        category: r.category,
        countsAsWork: r.countsAsWork,
        workDaysWeight: Number(r.workDaysWeight),
        countsAsLunch: r.countsAsLunch,
        countsAsDinner: r.countsAsDinner,
        description: r.description,
      }));
      const evaluated = evaluateShift({
        departmentCode: emp.department.code,
        rawShiftCode: cmd.shiftCode,
        departmentRules: deptRules,
        includeInLunch: emp.includeInLunch,
        includeInDinner: emp.includeInDinner,
        manualMealOverride: null,
      });
      await prisma.dailySchedule.upsert({
        where: { uq_employee_work_date: { employeeId: emp.id, workDate: newDt } },
        update: {
          shiftCode: evaluated.normalizedCode,
          isWorking: evaluated.isWorking,
          workUnits: evaluated.workUnits,
          hasLunch: evaluated.hasLunch,
          hasDinner: evaluated.hasDinner,
          cellNote: `[Zalo] Đổi từ ${formatDMY(cmd.oldDate)}`,
        },
        create: {
          employeeId: emp.id,
          workDate: newDt,
          shiftCode: evaluated.normalizedCode,
          isWorking: evaluated.isWorking,
          workUnits: evaluated.workUnits,
          hasLunch: evaluated.hasLunch,
          hasDinner: evaluated.hasDinner,
          cellNote: `[Zalo] Đổi từ ${formatDMY(cmd.oldDate)}`,
        },
      });
      pendingNotifications.push({
        category: 'LEAVE',
        eventType: 'CADDIE_LEAVE_AMENDED',
        referenceType: 'DailySchedule',
        referenceId: emp.id,
        departmentId: emp.departmentId,
        departmentCode: emp.department.code,
        actorName: params.zaloDisplayName || `Caddie #${emp.caddieNumber}`,
        employeeName: emp.fullName,
        employeeCode: emp.employeeCode,
        workDate: newDt,
        shiftCode: evaluated.normalizedCode,
        oldShiftCode: cmd.shiftCode,
        title: `[Zalo Caddie] Đổi ngày nghỉ ${evaluated.normalizedCode} của #${emp.caddieNumber} ${emp.fullName}`,
        message: `Chuyển từ ${formatDMY(cmd.oldDate)} sang ${formatDMY(cmd.newDate)}.`,
      });
    }
    const label = SHIFT_TO_LABEL[cmd.shiftCode] ?? cmd.shiftCode;
    return {
      outcome: 'LEAVE_AMENDED',
      reply: renderReplyTemplate(templates.AMEND, {
        status: 'Đã chuyển ngày nghỉ & đang cập nhật đối chiếu',
        caddieNumber: emp.caddieNumber ?? '',
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        departmentCode: emp.department.code,
        leaveLabel: label,
        shiftCode: cmd.shiftCode,
        oldDate: formatDMY(cmd.oldDate),
        newDate: formatDMY(cmd.newDate),
        zaloDisplayName: senderName,
        recordedAt,
        simSuffix,
      }),
      digestLine: `${emp.fullName} - #${emp.caddieNumber ?? ''} - Đổi ${label}: ${formatDMY(cmd.oldDate)} → ${formatDMY(cmd.newDate)}`,
    };
  }

  return { outcome: 'IGNORED', reply: null };
}

export function extractIncomingEvent(event: ZaloWebhookEvent) {
  const msg = event?.message;
  if (!msg || !msg.message_id || !msg.chat?.id || !msg.from?.id) return null;
  return {
    messageId: msg.message_id,
    chatId: msg.chat.id,
    chatType: msg.chat.chat_type,
    zaloUserId: msg.from.id,
    zaloDisplayName: msg.from.display_name ?? null,
    rawText: msg.text ?? '',
    isBot: Boolean(msg.from.is_bot),
  };
}
