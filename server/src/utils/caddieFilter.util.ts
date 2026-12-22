import { isCaddieDepartment, isCaddieManagerPosition } from './phepNamImport.util';

/**
 * Filter rule for Lịch chia ca tuần & Bulk-fill & Weekly Excel export:
 * - For BP.Caddie: only show managers (Tổ trưởng / Tổ phó / TBP / PBP);
 *   numbered caddies report leave via the Zalo Bot instead of the weekly shift grid.
 * - For all other departments: show everyone.
 */
export function shouldShowInWeeklySchedule(
  deptCode: string,
  emp: { caddieNumber?: string | null; position: string }
): boolean {
  if (!isCaddieDepartment(deptCode)) return true;
  if (emp.caddieNumber && !isCaddieManagerPosition(emp.position)) return false;
  return isCaddieManagerPosition(emp.position) || !emp.caddieNumber;
}
