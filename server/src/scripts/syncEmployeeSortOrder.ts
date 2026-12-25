import { prisma } from '../config/db';
import { normalizeRoleText, sortEmployeesByPosition } from '../utils/employeeSort.util';

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(`[syncEmployeeSortOrder] Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`);

  const departments = await prisma.department.findMany({
    include: {
      employees: {
        select: {
          id: true,
          employeeCode: true,
          caddieNumber: true,
          fullName: true,
          position: true,
          teamName: true,
          sortOrder: true,
          status: true,
        },
      },
    },
    orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
  });

  const updates: Array<{
    id: string;
    data: { sortOrder?: number; position?: string; teamName?: string | null };
  }> = [];

  for (const dept of departments) {
    const sorted = sortEmployeesByPosition(dept.employees, dept.code);
    console.log(`\n=== ${dept.code} (${sorted.length} NV) ===`);
    for (let i = 0; i < Math.min(8, sorted.length); i++) {
      const e = sorted[i];
      console.log(`  ${String(i + 1).padStart(2, ' ')}. [${e.employeeCode}] ${e.fullName} — ${e.position}${e.teamName ? ` (${e.teamName})` : ''}`);
    }
    if (sorted.length > 8) {
      console.log(`  ... (+${sorted.length - 8} nhân sự khác)`);
    }

    sorted.forEach((emp, idx) => {
      const desiredOrder = idx + 1;
      const normPos = normalizeRoleText(emp.position);
      const normTeam = emp.teamName ? normalizeRoleText(emp.teamName) : null;
      const patch: { sortOrder?: number; position?: string; teamName?: string | null } = {};
      if (emp.sortOrder !== desiredOrder) patch.sortOrder = desiredOrder;
      if (emp.position !== normPos) patch.position = normPos;
      if ((emp.teamName ?? null) !== normTeam) patch.teamName = normTeam;
      if (Object.keys(patch).length > 0) {
        updates.push({ id: emp.id, data: patch });
      }
    });
  }

  console.log(`\n[syncEmployeeSortOrder] Total rows needing update: ${updates.length}`);
  if (!apply) {
    console.log('[syncEmployeeSortOrder] Dry-run complete. Pass --apply to write to DB.');
    return;
  }

  // Batch updates in chunks to avoid long single transactions over remote DB
  const chunkSize = 50;
  for (let i = 0; i < updates.length; i += chunkSize) {
    const slice = updates.slice(i, i + chunkSize);
    await prisma.$transaction(
      slice.map((u) => prisma.employee.update({ where: { id: u.id }, data: u.data }))
    );
  }
  console.log(`[syncEmployeeSortOrder] APPLIED ${updates.length} updates.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
