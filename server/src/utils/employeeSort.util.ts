export interface SortableEmployee {
  position: string;
  teamName?: string | null;
  caddieNumber?: string | null;
  employeeCode: string;
  fullName: string;
  sortOrder?: number | null;
  departmentCode?: string | null;
}

export function normalizeRoleText(raw?: string | null): string {
  return (raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

/**
 * Department-level hierarchy:
 * 0: Trưởng bộ phận / Trưởng phòng / Bếp Trưởng
 * 1: Phó bộ phận / Phó phòng / Bếp Phó
 * 2: Giám sát / Trưởng ca (quản lý ca cấp phòng)
 * 3: Nhân sự thuộc tổ / chức vụ chuyên môn
 */
export function getDepartmentRoleRank(rawPosition?: string | null): number {
  const pos = normalizeRoleText(rawPosition).toUpperCase();
  if (
    pos === 'TBP' ||
    pos === 'TP' ||
    pos.startsWith('TRƯỞNG BỘ PHẬN') ||
    pos.startsWith('TRƯỞNG PHÒNG') ||
    pos.startsWith('BẾP TRƯỞNG') ||
    pos.startsWith('GIÁM ĐỐC')
  ) {
    return 0;
  }
  if (
    pos === 'PBP' ||
    pos === 'PP' ||
    pos.startsWith('PHÓ BỘ PHẬN') ||
    pos.startsWith('PHÓ PHÒNG') ||
    pos.startsWith('BẾP PHÓ') ||
    pos.startsWith('PHÓ GIÁM ĐỐC')
  ) {
    return 1;
  }
  if (pos.startsWith('GIÁM SÁT') || pos.startsWith('TRƯỞNG CA')) {
    return 2;
  }
  return 3;
}

/**
 * Group-level hierarchy (within the same team or position group):
 * 0: Tổ trưởng (TT., Tổ trưởng)
 * 1: Tổ phó (TP., Tổ phó)
 * 2: Nhân viên thường
 */
export function getGroupRoleRank(rawPosition?: string | null): number {
  const pos = normalizeRoleText(rawPosition).toUpperCase();
  if (/^TT[\s.]/.test(pos) || pos === 'TT' || pos.includes('TỔ TRƯỞNG')) {
    return 0;
  }
  if (/^TP[\s.]/.test(pos) || pos === 'TP' || pos.includes('TỔ PHÓ')) {
    return 1;
  }
  return 2;
}

/**
 * Canonical group key so leader (TT.), deputy (TP.) and members share the same bucket.
 */
export function getRoleGroupKey(emp: Pick<SortableEmployee, 'position' | 'teamName'>): string {
  const team = normalizeRoleText(emp.teamName);
  if (team) {
    const teamUpper = team.toUpperCase();
    if (teamUpper.includes('XE ĐIỆN') && teamUpper.includes('CƠ KHÍ')) {
      return 'tổ ck-xđ';
    }
    return team.toLowerCase();
  }

  let pos = normalizeRoleText(emp.position);
  // Normalize known cross-spelling variants
  pos = pos
    .replace(/^TT\.\s*/i, '')
    .replace(/^TP\.\s*/i, '')
    .replace(/^TT\s+/i, '')
    .replace(/^TP\s+/i, '')
    .replace(/^TỔ TRƯỞNG\s*/i, '')
    .replace(/^TỔ PHÓ\s*/i, '')
    .replace(/^NHÂN VIÊN\s+/i, '')
    .replace(/^NV\s+/i, '')
    .trim();

  const upper = pos.toUpperCase();
  // Group "TT.Locker-Tạp vụ" right above "Locker" & "Tạp vụ"
  if (upper === 'LOCKER-TẠP VỤ' || upper === 'LOCKER - TẠP VỤ') return 'locker';
  // Group "Xe điện-Cơ khí" with "Tổ CK-XĐ"
  if (upper.includes('XE ĐIỆN') && upper.includes('CƠ KHÍ')) return 'tổ ck-xđ';
  // Normalize "Phục vụ NH" with "NH"
  if (upper === 'PHỤC VỤ NH') return 'nh';

  return pos.toLowerCase();
}

const PREFERRED_GROUP_ORDER = new Map<string, number>([
  // BP.Caddie
  ['caddie (full-time)', 1],
  ['caddie (part-time)', 2],
  // BP.BếpNH
  ['bếp chính', 1],
  ['thớt chính', 2],
  ['salad', 3],
  // BP.FO
  ['lt-bk', 1],
  ['thu ngân', 2],
  ['locker', 3],
  ['tạp vụ', 90],
  // BP.HCNS
  ['nhân sự', 1],
  ['it', 2],
  ['cs+pccc+mt', 3],
  ['y tế', 4],
  ['bảo vệ', 5],
]);

// Thứ tự cố định riêng theo bảng lịch chia ca phòng Điều hành
const OPERATIONS_DEPT_CODES = new Set(['BP.ĐIỀU HÀNH', 'ĐIỀU HÀNH', 'BP.DIEU HANH']);
const OPERATIONS_CUSTOM_CODE_ORDER = new Map<string, number>([
  ['10001', 1], // Hà Anh Tuấn — TBP
  ['10002', 2], // Nguyễn Văn Dũng — Tổ trưởng / Trưởng ca
  ['10003', 3], // Phạm Văn Quyền — Starter
  ['10010', 4], // Phạm Văn Định — Marshall
  ['10009', 5], // Nguyễn Văn Chung — Marshall
  ['10006', 6], // Hà Mạnh Cường — Tổ trưởng / Trưởng ca
  ['10005', 7], // Lê Văn Đức — Marshall
  ['10007', 8], // Phùng Vũ Thanh — Starter
  ['10008', 9], // Nguyễn Quốc Việt — Starter
  ['10004', 10], // Nguyễn Minh Phú — Starter
]);

function isOperationsDept(departmentCode?: string | null): boolean {
  const norm = normalizeRoleText(departmentCode).toUpperCase();
  return OPERATIONS_DEPT_CODES.has(norm);
}

function getPreferredGroupOrder(groupKey: string): number {
  return PREFERRED_GROUP_ORDER.get(groupKey) ?? 50;
}

function compareStringsNatural(a: string, b: string): number {
  return a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
}

export function compareEmployeesByPosition<T extends SortableEmployee>(
  a: T,
  b: T,
  departmentCodeOverride?: string | null
): number {
  const effectiveDeptCode =
    departmentCodeOverride ?? a.departmentCode ?? b.departmentCode ?? null;
  if (isOperationsDept(effectiveDeptCode)) {
    const aCustom = OPERATIONS_CUSTOM_CODE_ORDER.get(normalizeRoleText(a.employeeCode)) ?? 999;
    const bCustom = OPERATIONS_CUSTOM_CODE_ORDER.get(normalizeRoleText(b.employeeCode)) ?? 999;
    if (aCustom !== bCustom) return aCustom - bCustom;
  }

  const deptRankDiff = getDepartmentRoleRank(a.position) - getDepartmentRoleRank(b.position);
  if (deptRankDiff !== 0) return deptRankDiff;

  const aDeptRank = getDepartmentRoleRank(a.position);
  if (aDeptRank === 3) {
    const aGroup = getRoleGroupKey(a);
    const bGroup = getRoleGroupKey(b);
    if (aGroup !== bGroup) {
      const aPref = getPreferredGroupOrder(aGroup);
      const bPref = getPreferredGroupOrder(bGroup);
      if (aPref !== bPref) return aPref - bPref;
      const gDiff = compareStringsNatural(aGroup, bGroup);
      if (gDiff !== 0) return gDiff;
    }

    const groupRoleDiff = getGroupRoleRank(a.position) - getGroupRoleRank(b.position);
    if (groupRoleDiff !== 0) return groupRoleDiff;
  }

  // Always sort strictly by employeeCode ascending (natural numeric order) within the same role/group
  const codeDiff = compareStringsNatural(
    normalizeRoleText(a.employeeCode),
    normalizeRoleText(b.employeeCode)
  );
  if (codeDiff !== 0) return codeDiff;

  return compareStringsNatural(normalizeRoleText(a.fullName), normalizeRoleText(b.fullName));
}

/**
 * Returns a new array sorted strictly by department-role -> group -> group-role -> employeeCode ASC -> fullName ASC.
 */
export function sortEmployeesByPosition<T extends SortableEmployee>(
  employees: T[],
  departmentCode?: string | null
): T[] {
  return [...employees].sort((a, b) => compareEmployeesByPosition(a, b, departmentCode));
}

/**
 * Sorts a flat cross-department list keeping department.sortOrder ASC first,
 * then applying position-based sorting inside each department.
 */
export function sortEmployeesWithDepartment<
  T extends SortableEmployee & { department: { sortOrder?: number | null; code: string; name?: string } }
>(employees: T[]): T[] {
  return [...employees].sort((a, b) => {
    const dOrderDiff = (a.department.sortOrder ?? 0) - (b.department.sortOrder ?? 0);
    if (dOrderDiff !== 0) return dOrderDiff;
    const dCodeDiff = compareStringsNatural(a.department.code, b.department.code);
    if (dCodeDiff !== 0) return dCodeDiff;
    return compareEmployeesByPosition(a, b, a.department.code);
  });
}
