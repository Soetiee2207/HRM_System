export type Role = 'ADMIN' | 'DEPARTMENT_MANAGER';
export type Gender = 'MALE' | 'FEMALE' | 'OTHER';
export type EmploymentType = 'FULL_TIME' | 'PROBATION' | 'SEASONAL' | 'PART_TIME';
export type EmployeeStatus = 'ACTIVE' | 'MATERNITY_LEAVE' | 'INACTIVE' | 'RESIGNED';
export type ShiftCategory =
  | 'WORK'
  | 'WEEKLY_OFF'
  | 'ANNUAL_LEAVE'
  | 'COMP_OFF'
  | 'HOLIDAY'
  | 'UNPAID_LEAVE'
  | 'SICK_LEAVE'
  | 'BUSINESS_TRIP';

export interface DepartmentLite {
  id: string;
  code: string;
  name: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  departmentId: string | null;
  department: DepartmentLite | null;
}

export interface ShiftRule {
  id?: string;
  shiftCode: string;
  category: ShiftCategory;
  countsAsWork: boolean;
  workDaysWeight: number;
  countsAsLunch: boolean;
  countsAsDinner: boolean;
  description?: string | null;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  description: string | null;
  extraLunchPerDay: number;
  extraDinnerPerDay: number;
  sortOrder: number;
  isActive: boolean;
  _count?: {
    employees: number;
    managers: number;
  };
  managers?: Array<{
    id: string;
    email: string;
    fullName: string;
    isActive: boolean;
  }>;
}

export interface Employee {
  id: string;
  employeeCode: string;
  fullName: string;
  departmentId: string;
  teamName: string | null;
  position: string;
  email: string | null;
  phone: string | null;
  gender: Gender | null;
  dateOfBirth: string | null;
  nationalId: string | null;
  address: string | null;
  joinDate: string;
  resignDate: string | null;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  includeInLunch: boolean;
  includeInDinner: boolean;
  compOffBalance: number;
  annualLeaveBalance: number;
  sortOrder: number;
  notes: string | null;
  department: DepartmentLite;
  user?: {
    id: string;
    email: string;
    role: Role;
    isActive: boolean;
  } | null;
}

export interface SystemUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  departmentId: string | null;
  employeeId: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  department: DepartmentLite | null;
  employee?: { id: string; employeeCode: string; fullName: string } | null;
}

export interface WeekDayInfo {
  date: string;
  dayOfWeek: number;
  dayLabel: string;
  shortDate: string;
  inTargetYear: boolean;
}

export interface WeekInfo {
  year: number;
  weekNumber: number;
  startDate: string;
  endDate: string;
  gridStartDate: string;
  gridEndDate: string;
  label: string;
  days: WeekDayInfo[];
  isCurrentWeek?: boolean;
  isPastWeek?: boolean;
  isLockedForManager?: boolean;
  canEdit?: boolean;
}

export interface DailyEntry {
  shiftCode: string;
  isWorking: boolean;
  workUnits: number;
  hasLunch: boolean;
  hasDinner: boolean;
  isManualMealOverride: boolean;
  cellNote: string | null;
}

export interface WeeklyEmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  teamName: string | null;
  position: string;
  includeInLunch: boolean;
  includeInDinner: boolean;
  days: Record<string, DailyEntry>;
  weeklyMeta: {
    compOffText: string;
    annualLeaveText: string;
    note: string;
  };
}

export type EffectiveLockMode = 'OPEN' | 'AUTO_PAST' | 'MANUAL_LOCKED' | 'MANUAL_UNLOCKED';

export interface WeeklyDepartmentGroup {
  id: string;
  code: string;
  name: string;
  extraLunchPerDay: number;
  extraDinnerPerDay: number;
  sortOrder: number;
  lockMode: EffectiveLockMode;
  isLockedForManager: boolean;
  canEdit: boolean;
  lockReason: string | null;
  shiftRules: ShiftRule[];
  employees: WeeklyEmployeeRow[];
}

export interface ScheduleAuditLogItem {
  id: string;
  employeeId: string;
  workDate: string | null;
  year: number;
  weekNumber: number;
  action: 'CELL_UPDATE' | 'CELL_DELETE' | 'ROW_FILL' | 'BULK_FILL' | 'EXCEL_IMPORT';
  oldShiftCode: string | null;
  newShiftCode: string | null;
  oldHasLunch: boolean | null;
  newHasLunch: boolean | null;
  oldHasDinner: boolean | null;
  newHasDinner: boolean | null;
  isPastWeekEdit: boolean;
  summary: string | null;
  createdAt: string;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    department: { id: string; code: string };
  };
  changedBy: {
    id: string;
    fullName: string;
    email: string;
    role: Role;
  } | null;
}

export interface WeekLockDepartmentItem {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  overrideStatus: 'AUTO' | 'LOCKED' | 'UNLOCKED';
  effectiveLockMode: EffectiveLockMode;
  isLockedForManager: boolean;
  reason: string | null;
  updatedAt: string | null;
  updatedBy: { id: string; fullName: string; email: string } | null;
}

export interface MonthlyReportEmployeeRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  position: string;
  scheduledDays: number;
  workingDays: number;
  workUnits: number;
  annualLeaveDays: number;
  compOffDays: number;
  unpaidLeaveDays: number;
  sickLeaveDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  totalOffDays: number;
  lunches: number;
  dinners: number;
}

export interface MonthlyReportTotals {
  workingDays: number;
  workUnits: number;
  annualLeaveDays: number;
  compOffDays: number;
  unpaidLeaveDays: number;
  sickLeaveDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  totalOffDays: number;
  lunches: number;
  dinners: number;
}

export interface MonthlyReportResponse {
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  daysInMonth: number;
  departments: Array<{
    departmentId: string;
    code: string;
    name: string;
    employeeCount: number;
    extraLunches: number;
    extraDinners: number;
    totals: MonthlyReportTotals;
    employees: MonthlyReportEmployeeRow[];
  }>;
  companyTotals: MonthlyReportTotals & { employeeCount: number };
}

export interface WeeklyScheduleResponse {
  serverToday: string;
  week: WeekInfo & { isPastWeek: boolean; canEdit: boolean };
  departments: WeeklyDepartmentGroup[];
}
