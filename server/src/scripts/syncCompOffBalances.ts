import { prisma } from '../config/db';
import { computeCompOffBalanceFromRecords } from '../modules/overtime/compOffBalance.util';

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(`[syncCompOffBalances] Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`);

  const [employees, carryOvers, otRecords, nbgLeaves] = await Promise.all([
    prisma.employee.findMany({
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        compOffBalance: true,
        department: { select: { code: true } },
      },
      orderBy: [{ employeeCode: 'asc' }],
    }),
    prisma.employeeOvertimeCarryOver.findMany({
      select: { employeeId: true, carryOverHours: true },
    }),
    prisma.overtimeRecord.findMany({
      where: { status: { in: ['PENDING_HR', 'APPROVED'] } },
      select: { employeeId: true, hours: true, status: true, entryType: true },
    }),
    prisma.leaveRequest.findMany({
      where: {
        requestedShiftCode: 'NBG',
        status: { in: ['PENDING_DEPT_MANAGER', 'PENDING_HR', 'APPROVED'] },
      },
      select: { employeeId: true, compOffHours: true, status: true },
    }),
  ]);

  const coByEmp = new Map<string, Array<{ carryOverHours: number }>>();
  for (const co of carryOvers) {
    const list = coByEmp.get(co.employeeId) ?? [];
    list.push({ carryOverHours: Number(co.carryOverHours) });
    coByEmp.set(co.employeeId, list);
  }
  const otByEmp = new Map<string, Array<{ hours: number; status: string; entryType: string }>>();
  for (const r of otRecords) {
    const list = otByEmp.get(r.employeeId) ?? [];
    list.push({ hours: Number(r.hours), status: r.status, entryType: r.entryType });
    otByEmp.set(r.employeeId, list);
  }
  const nbgByEmp = new Map<string, Array<{ compOffHours: number | null; status: string }>>();
  for (const lr of nbgLeaves) {
    const list = nbgByEmp.get(lr.employeeId) ?? [];
    list.push({ compOffHours: lr.compOffHours != null ? Number(lr.compOffHours) : null, status: lr.status });
    nbgByEmp.set(lr.employeeId, list);
  }

  const updates: Array<{
    id: string;
    code: string;
    name: string;
    dept: string;
    oldBalance: number;
    newBalance: number;
    carryOver: number;
    earned: number;
    used: number;
  }> = [];

  for (const emp of employees) {
    const b = computeCompOffBalanceFromRecords({
      carryOvers: coByEmp.get(emp.id) ?? [],
      overtimeRecords: otByEmp.get(emp.id) ?? [],
      nbgLeaves: nbgByEmp.get(emp.id) ?? [],
    });
    const oldBal = Math.round(Number(emp.compOffBalance) * 100) / 100;
    if (Math.abs(oldBal - b.currentBalance) > 0.001) {
      updates.push({
        id: emp.id,
        code: emp.employeeCode,
        name: emp.fullName,
        dept: emp.department.code,
        oldBalance: oldBal,
        newBalance: b.currentBalance,
        carryOver: b.carryOverHours,
        earned: b.earnedApprovedHours,
        used: b.usedApprovedHours,
      });
    }
  }

  console.log(`Total employees checked: ${employees.length}`);
  console.log(`Employees needing compOffBalance sync: ${updates.length}`);
  for (const u of updates) {
    console.log(
      `  ${u.dept.padEnd(14)} | ${u.code.padEnd(7)} | ${u.name} : ${u.oldBalance}h -> ${u.newBalance}h (TC tồn=${u.carryOver}h, TC=${u.earned}h, Bù=${u.used}h)`
    );
  }

  if (!apply) {
    console.log('[syncCompOffBalances] Dry-run complete. Pass --apply to write to DB.');
    return;
  }

  const chunkSize = 50;
  for (let i = 0; i < updates.length; i += chunkSize) {
    const slice = updates.slice(i, i + chunkSize);
    await prisma.$transaction(
      slice.map((u) =>
        prisma.employee.update({
          where: { id: u.id },
          data: { compOffBalance: u.newBalance },
        })
      )
    );
  }

  console.log(`[syncCompOffBalances] APPLIED ${updates.length} updates.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
