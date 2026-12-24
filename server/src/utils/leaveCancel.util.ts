import { Prisma, PrismaClient } from '@prisma/client';
import { formatYMD } from './week2027.util';

type DbLike = Prisma.TransactionClient | PrismaClient;

export interface CancelLeaveCellTarget {
  employeeId: string;
  workDate: Date;
  newShiftCode?: string | null;
}

export interface CancelledLeaveRecord {
  id: string;
  employeeId: string;
  departmentId: string;
  workDate: Date;
  requestedShiftCode: string;
  previousStatus: string;
  refundedCompOffHours: number;
  reason: string;
}

const ACTIVE_LEAVE_STATUSES = ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED'] as const;

/**
 * Finds all active leave requests (PENDING_DEPT_MANAGER, PENDING_HR, APPROVED)
 * matching the given (employeeId, workDate) targets, marks them CANCELLED,
 * and refunds compOffBalance for any APPROVED NBG requests.
 */
export async function cancelActiveLeaveRequestsForCells(
  db: DbLike,
  targets: CancelLeaveCellTarget[],
  params: {
    cancelledById?: string | null;
    notePrefix?: string;
    skipLeaveShiftMatch?: boolean;
  } = {}
): Promise<CancelledLeaveRecord[]> {
  if (targets.length === 0) return [];

  const targetByKey = new Map<string, CancelLeaveCellTarget>();
  for (const t of targets) {
    targetByKey.set(`${t.employeeId}_${formatYMD(t.workDate)}`, t);
  }

  const orConditions = Array.from(targetByKey.values()).map((t) => ({
    employeeId: t.employeeId,
    workDate: t.workDate,
  }));

  const activeLeaves = await db.leaveRequest.findMany({
    where: {
      status: { in: [...ACTIVE_LEAVE_STATUSES] },
      OR: orConditions,
    },
    select: {
      id: true,
      employeeId: true,
      departmentId: true,
      workDate: true,
      requestedShiftCode: true,
      status: true,
      compOffHours: true,
      reason: true,
    },
  });

  if (activeLeaves.length === 0) return [];

  const cancelled: CancelledLeaveRecord[] = [];
  const now = new Date();
  const refundByEmp = new Map<string, number>();

  for (const lr of activeLeaves) {
    const key = `${lr.employeeId}_${formatYMD(lr.workDate)}`;
    const target = targetByKey.get(key);
    const nextCode = target?.newShiftCode?.trim() || '';

    // If caller asks to keep matching leave code intact, skip
    if (
      params.skipLeaveShiftMatch &&
      nextCode &&
      lr.requestedShiftCode.trim().toUpperCase() === nextCode.toUpperCase()
    ) {
      continue;
    }

    const nextLabel = nextCode || 'Trống';
    const baseNote =
      params.notePrefix?.trim() || `Tự động hủy do đổi lịch sang ${nextLabel}`;
    const cancelNote = baseNote.slice(0, 255);

    await db.leaveRequest.update({
      where: { id: lr.id },
      data: {
        status: 'CANCELLED',
        hrReviewNote: cancelNote,
        hrReviewedAt: now,
        ...(params.cancelledById ? { hrReviewedById: params.cancelledById } : {}),
      },
    });

    let refundedCompOffHours = 0;
    const isApprovedNbg =
      lr.status === 'APPROVED' &&
      lr.requestedShiftCode.trim().toUpperCase() === 'NBG' &&
      lr.compOffHours != null &&
      Number(lr.compOffHours) > 0;

    if (isApprovedNbg) {
      refundedCompOffHours = Math.round(Number(lr.compOffHours) * 100) / 100;
      refundByEmp.set(
        lr.employeeId,
        Math.round(((refundByEmp.get(lr.employeeId) ?? 0) + refundedCompOffHours) * 100) / 100
      );
    }

    cancelled.push({
      id: lr.id,
      employeeId: lr.employeeId,
      departmentId: lr.departmentId,
      workDate: lr.workDate,
      requestedShiftCode: lr.requestedShiftCode,
      previousStatus: lr.status,
      refundedCompOffHours,
      reason: lr.reason,
    });
  }

  for (const [employeeId, refundHours] of refundByEmp.entries()) {
    if (refundHours > 0) {
      await db.employee.update({
        where: { id: employeeId },
        data: { compOffBalance: { increment: new Prisma.Decimal(refundHours) } },
      });
    }
  }

  return cancelled;
}
