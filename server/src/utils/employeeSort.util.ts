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

// Thứ tự cố định riêng theo bảng lịch chia ca của từng bộ phận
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

const MAINTENANCE_CUSTOM_CODE_ORDER = new Map<string, number>([
  ['11001', 1], // Nguyễn Ngọc Tú — TBP
  ['11003', 2], // Đỗ Đức Thịnh — TT. Tổ Kỹ thuật
  ['11004', 3], // Đinh Viết Phú — Kỹ thuật
  ['11005', 4], // Phạm Quang Khải — Kỹ thuật
  ['11006', 5], // Vũ Hồng Diên — Kỹ thuật
  ['11007', 6], // Vũ Văn Bình — Kỹ thuật
  ['11008', 7], // Hoàng Xuân Lợi — Kỹ thuật
  ['11009', 8], // Nguyễn Văn Nguyên — TT. Tổ Xây dựng
  ['11010', 9], // Nguyễn Văn Bốc — Xây dựng
  ['11011', 10], // Vũ Thị Hằng — Xây dựng
  ['11012', 11], // Lưu Thị Bình — Xây dựng
  ['11013', 12], // Tạ Văn Trường — Xây dựng
  ['11014', 13], // Bùi Văn Hậu (81) — Xây dựng
  ['11015', 14], // Bùi Văn Liên — TT. Tổ CK-XĐ
  ['11016', 15], // Bùi Đình Khắc — TP. Tổ CK-XĐ
  ['11017', 16], // Nguyễn Văn Lâm — CK-XĐ
  ['11018', 17], // Trần Anh Tuân — CK-XĐ
  ['11019', 18], // Nguyễn Thế Long — CK-XĐ
  ['11025', 19], // Nguyễn Văn Khôi — CK-XĐ
  ['11020', 20], // Vũ Văn Cường — CK-XĐ
  ['11021', 21], // Bùi Văn Hậu (82) — CK-XĐ
  ['11022', 22], // Nguyễn Văn Việt — CK-XĐ
  ['11024', 23], // Nguyễn Văn Dương — CK-XĐ
  ['11026', 24], // Lê Đức Mạnh — CK-XĐ
  ['11027', 25], // Trần Quang Anh — CK-XĐ
  ['2015', 26], // Nguyễn Vinh Quang — CK-XĐ
]);

const HCNS_CUSTOM_CODE_ORDER = new Map<string, number>([
  ['3001', 1], ['3002', 2], ['3003', 3], ['3004', 4], ['11002', 5], ['HRL006', 6],
  ['3008', 7], ['3009', 8], ['3010', 9], ['3011', 10], ['3012', 11],
]);

const TURF_MAINTENANCE_CUSTOM_CODE_ORDER = new Map<string, number>([
  ['2059', 1], ['2003', 2], ['2002', 3], ['2005', 4], ['2006', 5], ['2008', 6],
  ['2009', 7], ['2010', 8], ['2012', 9], ['2053', 10], ['2054', 11], ['2013', 12],
  ['2016', 13], ['2011', 14], ['2058', 15], ['2004', 16], ['2018', 17], ['2019', 18],
  ['2020', 19], ['2021', 20], ['2022', 21], ['2023', 22], ['2043', 23], ['2055', 24],
  ['2025', 25], ['2026', 26], ['2027', 27], ['2028', 28], ['2029', 29], ['2030', 30],
  ['2031', 31], ['2032', 32], ['2033', 33], ['2046', 34], ['2024', 35], ['2034', 36],
  ['2035', 37], ['2037', 38], ['2039', 39], ['2050', 40], ['2051', 41], ['2056', 42],
  ['2040', 43], ['2041', 44], ['2044', 45], ['2045', 46], ['2047', 47], ['2048', 48],
  ['2057', 49], ['HRL097', 50],
]);

const FO_CUSTOM_CODE_ORDER = new Map<string, number>([
  ['6001', 1], ['6002', 2], ['6003', 3], ['6004', 4], ['6006', 5], ['HRL108', 6],
  ['6008', 7], ['6010', 8], ['6009', 9], ['6011', 10], ['6012', 11], ['6013', 12],
  ['6014', 13], ['6015', 14], ['6016', 15], ['6017', 16], ['6018', 17], ['6019', 18],
  ['2007', 19],
]);

const RESTAURANT_CUSTOM_CODE_ORDER = new Map<string, number>([
  ['5001', 1], ['5003', 2], ['5005', 3], ['5002', 4], ['5004', 5], ['5006', 6],
  ['5007', 7], ['5008', 8], ['5009', 9], ['5010', 10], ['5011', 11], ['5012', 12],
  ['5013', 13], ['5015', 14], ['5017', 15], ['5021', 16], ['5023', 17], ['5024', 18],
  ['5025', 19], ['5026', 20], ['5027', 21], ['5022', 22],
]);

const DRIVING_RANGE_CUSTOM_CODE_ORDER = new Map<string, number>([
  ['13001', 1], ['13002', 2], ['9003', 3], ['6007', 4], ['13007', 5], ['13006', 6],
]);

function getCustomDeptOrderMap(departmentCode?: string | null): Map<string, number> | null {
  const norm = normalizeRoleText(departmentCode).toUpperCase();
  if (norm === 'BP.HCNS' || norm === 'HCNS') return HCNS_CUSTOM_CODE_ORDER;
  if (norm === 'BP.BẢO DƯỠNG' || norm === 'BẢO DƯỠNG' || norm === 'BP.BAO DUONG') {
    return TURF_MAINTENANCE_CUSTOM_CODE_ORDER;
  }
  if (norm === 'BP.FO' || norm === 'FO') return FO_CUSTOM_CODE_ORDER;
  if (norm === 'BP.NHÀ HÀNG' || norm === 'NHÀ HÀNG' || norm === 'BP.NHA HANG') {
    return RESTAURANT_CUSTOM_CODE_ORDER;
  }
  if (norm === 'BP.SÂN TẬP' || norm === 'SÂN TẬP' || norm === 'BP.SAN TAP') {
    return DRIVING_RANGE_CUSTOM_CODE_ORDER;
  }
  if (norm === 'BP.ĐIỀU HÀNH' || norm === 'ĐIỀU HÀNH' || norm === 'BP.DIEU HANH') {
    return OPERATIONS_CUSTOM_CODE_ORDER;
  }
  if (norm === 'BP.BẢO TRÌ' || norm === 'BẢO TRÌ' || norm === 'BP.BAO TRI') {
    return MAINTENANCE_CUSTOM_CODE_ORDER;
  }
  return null;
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
  const customOrder = getCustomDeptOrderMap(effectiveDeptCode);
  if (customOrder) {
    const aCustom = customOrder.get(normalizeRoleText(a.employeeCode)) ?? 999;
    const bCustom = customOrder.get(normalizeRoleText(b.employeeCode)) ?? 999;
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
