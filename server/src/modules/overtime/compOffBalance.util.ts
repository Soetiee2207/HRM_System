import { Prisma, PrismaClient } from '@prisma/client';

type DbLike = Prisma.TransactionClient | PrismaClient;

export function roundHours2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface CompOffBalanceBreakdown {
  carryOverHours: number;
  earnedApprovedHours: number;
  earnedPendingHours: number;
  deductedApprovedHours: number;
  deductedPendingHours: number;
  nbgApprovedHours: number;
  nbgPendingHours: number;
  usedApprovedHours: number;
  usedPendingHours: number;
  currentBalance: number;
  availableHours: number;
}

/**
 * Pure calculator for single-source-of-truth comp-off balance:
 * currentBalance = carryOverHours + earnedApprovedHours - deductedApprovedHours - nbgApprovedHours
 * availableHours = max(0, currentBalance - deductedPendingHours - nbgPendingHours)
 */
export function computeCompOffBalanceFromRecords(params: {
  carryOvers: Array<{ carryOverHours: Prisma.Decimal | number }>;
  overtimeRecords: Array<{
    hours: Prisma.Decimal | number;
    status: string;
    entryType: string;
  }>;
  nbgLeaves: Array<{
    compOffHours: Prisma.Decimal | number | null;
    status: string;
  }>;
}): CompOffBalanceBreakdown {
  let carryOverHours = 0;
  for (const co of params.carryOvers) {
    carryOverHours += Number(co.carryOverHours);
  }

  let earnedApprovedHours = 0;
  let earnedPendingHours = 0;
  let deductedApprovedHours = 0;
  let deductedPendingHours = 0;
  for (const r of params.overtimeRecords) {
    const h = Number(r.hours);
    if (r.entryType === 'COMP_OFF_DEDUCT') {
      if (r.status === 'APPROVED') deductedApprovedHours += h;
      else if (r.status === 'PENDING_HR') deductedPendingHours += h;
    } else {
      if (r.status === 'APPROVED') earnedApprovedHours += h;
      else if (r.status === 'PENDING_HR') earnedPendingHours += h;
    }
  }

  let nbgApprovedHours = 0;
  let nbgPendingHours = 0;
  for (const lr of params.nbgLeaves) {
    const h = lr.compOffHours ? Number(lr.compOffHours) : 0;
    if (h <= 0) continue;
    if (lr.status === 'APPROVED') nbgApprovedHours += h;
    else if (lr.status === 'PENDING_DEPT_MANAGER' || lr.status === 'PENDING_HR') {
      nbgPendingHours += h;
    }
  }

  carryOverHours = roundHours2(carryOverHours);
  earnedApprovedHours = roundHours2(earnedApprovedHours);
  earnedPendingHours = roundHours2(earnedPendingHours);
  deductedApprovedHours = roundHours2(deductedApprovedHours);
  deductedPendingHours = roundHours2(deductedPendingHours);
  nbgApprovedHours = roundHours2(nbgApprovedHours);
  nbgPendingHours = roundHours2(nbgPendingHours);

  const usedApprovedHours = roundHours2(deductedApprovedHours + nbgApprovedHours);
  const usedPendingHours = roundHours2(deductedPendingHours + nbgPendingHours);
  const currentBalance = roundHours2(carryOverHours + earnedApprovedHours - usedApprovedHours);
  const availableHours = Math.max(0, roundHours2(currentBalance - usedPendingHours));

  return {
    carryOverHours,
    earnedApprovedHours,
    earnedPendingHours,
    deductedApprovedHours,
    deductedPendingHours,
    nbgApprovedHours,
    nbgPendingHours,
    usedApprovedHours,
    usedPendingHours,
    currentBalance,
    availableHours,
  };
}

/**
 * Pure helper to calculate cumulative opening balance for a period starting at `periodStartYMD`:
 * opening = carryOverYear + sum(OT approved in [cycleYearStart, periodStart)) - sum(deduct/NBG approved in [cycleYearStart, periodStart))
 */
export function computePeriodOpeningBalance(params: {
  carryOverHours: number;
  priorOvertimeApprovedHours: number;
  priorDeductApprovedHours: number;
  priorNbgApprovedHours: number;
}): number {
  return roundHours2(
    params.carryOverHours +
      params.priorOvertimeApprovedHours -
      params.priorDeductApprovedHours -
      params.priorNbgApprovedHours
  );
}

/**
 * Computes full breakdown for an employee inside any Prisma client or transaction.
 */
export async function getEmployeeCompOffBreakdown(
  db: DbLike,
  employeeId: string
): Promise<CompOffBalanceBreakdown> {
  const [carryOvers, overtimeRecords, nbgLeaves] = await Promise.all([
    db.employeeOvertimeCarryOver.findMany({
      where: { employeeId },
      select: { carryOverHours: true },
    }),
    db.overtimeRecord.findMany({
      where: {
        employeeId,
        status: { in: ['PENDING_HR', 'APPROVED'] },
      },
      select: { hours: true, status: true, entryType: true },
    }),
    db.leaveRequest.findMany({
      where: {
        employeeId,
        requestedShiftCode: 'NBG',
        status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED'] },
      },
      select: { compOffHours: true, status: true },
    }),
  ]);

  return computeCompOffBalanceFromRecords({
    carryOvers,
    overtimeRecords,
    nbgLeaves,
  });
}

/**
 * Single-source-of-truth recompute & persist `Employee.compOffBalance`.
 * Call inside any transaction that modifies carry-over, OT records, deductions, or NBG leaves.
 */
export async function recomputeEmployeeCompOffBalance(
  db: DbLike,
  employeeId: string
): Promise<CompOffBalanceBreakdown> {
  const breakdown = await getEmployeeCompOffBreakdown(db, employeeId);
  await db.employee.update({
    where: { id: employeeId },
    data: { compOffBalance: new Prisma.Decimal(breakdown.currentBalance) },
  });
  return breakdown;
}
