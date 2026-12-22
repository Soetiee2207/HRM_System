import { prisma } from '../../config/db';
import { normalizeCaddieNumber } from '../../utils/caddieImport.util';
import {
  calculateEmployeeLeaveLedger,
  getAvailableLeaveAsOfDate,
  getContractDateYMD,
} from '../../utils/leaveBalance.util';
import {
  isCaddieDepartment,
  isCaddieManagerPosition,
  normalizePersonName,
} from '../../utils/phepNamImport.util';
import { evaluateShift, requiresLeaveApprovalCode, type ShiftRuleInput } from '../../utils/shiftFormula.util';
import { formatDMY, formatYMD, getTodayVN, getWeekByDate, parseYMD } from '../../utils/week2027.util';
import { assertMaxOneWeeklyOffPerWeek } from '../../utils/weeklyOffGuard.util';
import {
  buildCaddieHelpText,
  parseCaddieMessage,
  SHIFT_TO_LABEL,
  type ParsedCaddieCommand,
} from './zalo.parser';
import type { ZaloWebhookEvent } from './zalo.client';

export interface ProcessZaloMessageParams {
  botId: string;
  botDisplayName?: string | null;
  approvalMode: string; // 'AUTO_APPROVE' | 'REQUIRE_APPROVAL'
  autoRegisterGroups: boolean;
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
    | 'REGISTERED'
    | 'LOOKUP'
    | 'HELP'
    | 'REJECTED_NON_CADDIE'
    | 'ERROR'
    | 'IGNORED'
    | 'DUPLICATE';
  parsedCommand: string | null;
  replyText: string | null;
  shouldSendReply: boolean;
}

const NON_CADDIE_REJECTION_TEXT =
  '⛔ Bot Zalo này chỉ ghi nhận lịch nghỉ cho nhân sự Caddie (có số Caddie).\nCác bộ phận khác và Quản lý vui lòng thao tác trực tiếp trên Lịch chia ca tuần của hệ thống HRM.';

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
  caddieNumber: string,
  fullName: string,
  context: 'REGISTER' | 'ACTION' = 'ACTION'
): string {
  const hint =
    context === 'REGISTER'
      ? `dk ${caddieNumber} ${fullName}`
      : `dùng số #${caddieNumber} (VD: xnp ${caddieNumber} 25/12 lý do)`;
  return `⚠️ "${inputCode}" là Mã nhân viên, không phải Mã Caddie.\nVui lòng dùng Mã Caddie của bạn (${hint}).`;
}

async function resolveTargetCaddie(params: {
  explicitCaddieNumber: string | null;
  zaloUserId: string;
}) {
  const include = {
    department: {
      include: { shiftRules: true },
    },
    user: { select: { id: true } },
    annualLeaveConfigs: true,
  };

  if (params.explicitCaddieNumber) {
    const rawCode = params.explicitCaddieNumber.trim();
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
            byEmpCode.caddieNumber,
            byEmpCode.fullName,
            'ACTION'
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

  const link = await prisma.zaloCaddieLink.findUnique({
    where: { zaloUserId: params.zaloUserId },
    include: { employee: { include } },
  });

  if (!link) {
    return {
      emp: null,
      error:
        'Tài khoản Zalo của bạn chưa liên kết với số Caddie.\nVui lòng nhắn: dk <số caddie> <Họ và tên>\nVD: dk 05 Nguyễn Thị Lan\n(Hoặc nhắn kèm số caddie, VD: xnp 05 25/12 lý do)',
      nonCaddie: false,
    };
  }

  if (!isEligibleCaddie(link.employee)) {
    return { emp: null, error: NON_CADDIE_REJECTION_TEXT, nonCaddie: true };
  }

  return { emp: link.employee, error: null, nonCaddie: false };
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

  // Deduplication in DB for real events
  if (!params.dryRun) {
    const exists = await prisma.zaloInboxEvent.findUnique({
      where: { messageId: params.messageId },
      select: { id: true },
    });
    if (exists) {
      return { outcome: 'DUPLICATE', parsedCommand: null, replyText: null, shouldSendReply: false };
    }
  }

  // Ensure group is authorized (when message comes from a GROUP)
  if (!params.dryRun && params.chatType === 'GROUP') {
    const group = await prisma.zaloGroup.findUnique({
      where: { chatId: params.chatId },
    });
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
      await prisma.zaloGroup.update({
        where: { id: group.id },
        data: { lastMessageAt: new Date() },
      });
    }
  }

  const todayYMD = getTodayVN();
  const botNames = params.botDisplayName ? [params.botDisplayName] : [];
  const commands = parseCaddieMessage(rawText, { refYMD: todayYMD, botNames });

  if (commands.length === 0) {
    return { outcome: 'IGNORED', parsedCommand: null, replyText: null, shouldSendReply: false };
  }

  const replies: string[] = [];
  let finalOutcome: ProcessZaloMessageResult['outcome'] = 'IGNORED';
  const parsedCommandNames = commands
    .filter((c): c is Exclude<typeof c, { kind: 'NOT_A_COMMAND' }> => c.kind !== 'NOT_A_COMMAND')
    .map((c) => c.command)
    .join(',');

  for (const cmd of commands) {
    try {
      const res = await handleSingleCommand(cmd, params, todayYMD);
      if (res.reply) replies.push(res.reply);
      if (res.outcome !== 'IGNORED') finalOutcome = res.outcome;
    } catch (err) {
      finalOutcome = 'ERROR';
      const msg = err instanceof Error ? err.message : 'Lỗi xử lý lệnh.';
      replies.push(`❌ ${msg}`);
    }
  }

  const replyText = replies.length > 0 ? replies.join('\n\n') : null;

  if (!params.dryRun) {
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
        replyText,
        replySent: false,
      },
    });
  }

  return {
    outcome: finalOutcome,
    parsedCommand: parsedCommandNames,
    replyText,
    shouldSendReply: Boolean(replyText),
  };
}

async function handleSingleCommand(
  cmd: ParsedCaddieCommand,
  params: ProcessZaloMessageParams,
  todayYMD: string
): Promise<{ outcome: ProcessZaloMessageResult['outcome']; reply: string | null }> {
  if (cmd.kind === 'HELP') {
    return { outcome: 'HELP', reply: buildCaddieHelpText() };
  }

  if (cmd.kind === 'INVALID_SYNTAX') {
    return { outcome: 'ERROR', reply: `⚠ ${cmd.message}\nNhắn "hd" để xem hướng dẫn.` };
  }

  if (cmd.kind === 'NOT_A_COMMAND') {
    return { outcome: 'IGNORED', reply: null };
  }

  if (cmd.kind === 'REGISTER') {
    const candidates = getCaddieNumberCandidates(cmd.caddieNumber);
    const emp = await prisma.employee.findFirst({
      where: { caddieNumber: { in: candidates } },
      include: { department: { select: { code: true } } },
    });
    if (!emp) {
      const cleanInput = cmd.caddieNumber.replace(/^#/, '').toUpperCase();
      const byEmpCode = await prisma.employee.findUnique({
        where: { employeeCode: cleanInput },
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
          outcome: 'ERROR',
          reply: buildEmployeeCodeMistakeMessage(
            cleanInput,
            byEmpCode.caddieNumber,
            byEmpCode.fullName,
            'REGISTER'
          ),
        };
      }
      return {
        outcome: 'ERROR',
        reply: `❌ Không tìm thấy Caddie #${cmd.caddieNumber} trong hệ thống.\nLưu ý: Vui lòng nhập Mã Caddie (số caddie, VD: 03, 05, 137), không nhập Mã nhân viên.`,
      };
    }
    if (!isEligibleCaddie(emp)) {
      return { outcome: 'REJECTED_NON_CADDIE', reply: NON_CADDIE_REJECTION_TEXT };
    }
    if (normalizePersonName(emp.fullName) !== normalizePersonName(cmd.fullName)) {
      return {
        outcome: 'ERROR',
        reply: `❌ Họ tên chưa khớp với hồ sơ Caddie #${emp.caddieNumber}. Vui lòng kiểm tra lại đúng họ tên đầy đủ.`,
      };
    }
    if (!params.dryRun) {
      // Remove previous link for either this zaloUserId or this employeeId
      await prisma.zaloCaddieLink.deleteMany({
        where: {
          OR: [{ zaloUserId: params.zaloUserId }, { employeeId: emp.id }],
        },
      });
      await prisma.zaloCaddieLink.create({
        data: {
          zaloUserId: params.zaloUserId,
          zaloDisplayName: params.zaloDisplayName ?? null,
          employeeId: emp.id,
        },
      });
    }
    return {
      outcome: 'REGISTERED',
      reply: `✅ Liên kết thành công!\nZalo của bạn đã gắn với Caddie #${emp.caddieNumber} — ${emp.fullName}.\nTừ giờ bạn có thể nhắn trực tiếp: xnt 25/12, xnp 25/12 lý do, tracuu...`,
    };
  }

  if (cmd.kind === 'LOOKUP') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie({
      explicitCaddieNumber: cmd.caddieNumber,
      zaloUserId: params.zaloUserId,
    });
    if (!emp) {
      return { outcome: nonCaddie ? 'REJECTED_NON_CADDIE' : 'ERROR', reply: error };
    }
    const year = Number(todayYMD.slice(0, 4)) >= 2027 ? Number(todayYMD.slice(0, 4)) : 2027;
    const summary = await computeCaddieLeaveSummary(emp.id, year, todayYMD);
    if (!summary) {
      return { outcome: 'ERROR', reply: 'Không thể tra cứu quỹ phép.' };
    }
    const { calc, avail } = summary;
    return {
      outcome: 'LOOKUP',
      reply: [
        `📊 PHÉP NĂM ${year} — Caddie #${emp.caddieNumber} (${emp.fullName})`,
        `• Tổng phép năm: ${calc.totalEntitlement} ngày (P.năm: ${calc.annualEntitlement}, Thâm niên: ${calc.seniorityDays}, Tồn: ${calc.carryOverDays})`,
        `• Đã nghỉ (TN): ${calc.ytdTotals.TN} ngày`,
        `• Còn khả dụng đến nay: ${avail.availableNow} ngày`,
        `• Còn lại cả năm: ${avail.fullYearRemaining} ngày`,
        `• Nghỉ tuần (NT) đã ghi: ${calc.ytdTotals.NT} ngày`,
      ].join('\n'),
    };
  }

  if (cmd.kind === 'LEAVE') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie({
      explicitCaddieNumber: cmd.caddieNumber,
      zaloUserId: params.zaloUserId,
    });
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
    const noteText = `[Zalo] ${cmd.reason ?? label}`.slice(0, 255);

    const processedDates: string[] = [];
    const errors: string[] = [];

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
          const needsApproval =
            params.approvalMode === 'REQUIRE_APPROVAL' && requiresLeaveApprovalCode(cmd.shiftCode);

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
                reason: cmd.reason ?? `[Zalo Bot] ${label}`,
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

            await prisma.hrNotification.create({
              data: {
                eventType: needsApproval ? 'LEAVE_REQUESTED' : 'LEAVE_AUTO_APPROVED',
                referenceType: 'LeaveRequest',
                referenceId: lr.id,
                departmentId: emp.departmentId,
                departmentCode: emp.department.code,
                actorName: params.zaloDisplayName || `Caddie #${emp.caddieNumber}`,
                employeeName: emp.fullName,
                employeeCode: emp.employeeCode,
                title: `[Zalo Caddie] #${emp.caddieNumber} ${emp.fullName} báo ${cmd.shiftCode}`,
                message: `Ngày ${formatDMY(ymd)} · ${label}${cmd.reason ? ` · Lý do: ${cmd.reason}` : ''}`,
              },
            });
          }
        }
        processedDates.push(formatDMY(ymd));
      } catch (err) {
        errors.push(`${formatDMY(ymd)}: ${err instanceof Error ? err.message : 'Lỗi'}`);
      }
    }

    if (processedDates.length === 0) {
      return { outcome: 'ERROR', reply: `❌ Không thể ghi nhận:\n${errors.join('\n')}` };
    }

    let extraBalance = '';
    if (cmd.shiftCode === 'NP' || cmd.shiftCode === '1/2P') {
      const targetYear = Number(cmd.dates[0].slice(0, 4));
      const sum = await computeCaddieLeaveSummary(emp.id, targetYear, cmd.dates[0]);
      if (sum) {
        extraBalance = `\n• Phép còn lại cả năm ${targetYear}: ${sum.avail.fullYearRemaining} ngày`;
      }
    }

    const modeLabel =
      params.approvalMode === 'REQUIRE_APPROVAL' && requiresLeaveApprovalCode(cmd.shiftCode)
        ? 'Đã tạo đơn chờ HCNS duyệt'
        : 'Đã ghi nhận trực tiếp vào Bảng phép & Chấm công';

    const lines = [
      `✅ ${modeLabel}${params.dryRun ? ' (Chế độ mô phỏng)' : ''}`,
      `• Caddie: #${emp.caddieNumber} — ${emp.fullName}`,
      `• Loại nghỉ: ${label} (${cmd.shiftCode})`,
      `• Ngày: ${processedDates.join(', ') || dateLabels}`,
      ...(cmd.reason ? [`• Lý do: ${cmd.reason}`] : []),
    ];
    if (extraBalance) lines.push(extraBalance.trimStart());
    if (errors.length > 0) lines.push(`⚠ Bỏ qua: ${errors.join('; ')}`);

    return { outcome: 'LEAVE_RECORDED', reply: lines.join('\n') };
  }

  if (cmd.kind === 'CANCEL') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie({
      explicitCaddieNumber: cmd.caddieNumber,
      zaloUserId: params.zaloUserId,
    });
    if (!emp) {
      return { outcome: nonCaddie ? 'REJECTED_NON_CADDIE' : 'ERROR', reply: error };
    }
    if (!params.dryRun) {
      for (const ymd of cmd.dates) {
        const dt = parseYMD(ymd);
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
      }
    }
    return {
      outcome: 'LEAVE_CANCELLED',
      reply: `🗑 Đã hủy lịch nghỉ (${cmd.shiftCode}) cho Caddie #${emp.caddieNumber} — ${emp.fullName} ngày: ${cmd.dates.map(formatDMY).join(', ')}.`,
    };
  }

  if (cmd.kind === 'AMEND') {
    const { emp, error, nonCaddie } = await resolveTargetCaddie({
      explicitCaddieNumber: cmd.caddieNumber,
      zaloUserId: params.zaloUserId,
    });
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
    }
    return {
      outcome: 'LEAVE_AMENDED',
      reply: `🔄 Đã đổi lịch nghỉ (${cmd.shiftCode}) của Caddie #${emp.caddieNumber} — ${emp.fullName} từ ${formatDMY(cmd.oldDate)} sang ${formatDMY(cmd.newDate)}.`,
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
