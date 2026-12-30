import type { ThemeKey } from '@/lib/themes';

export type Role = 'ADMIN' | 'HR_MANAGER' | 'DEPARTMENT_MANAGER' | 'CADDIE';

export type LeaveRequestStatus =
  | 'PENDING_DEPT_MANAGER'
  | 'PENDING_HR'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';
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
  nickname?: string | null;
  theme?: ThemeKey;
  role: Role;
  departmentId: string | null;
  department: DepartmentLite | null;
  useCustomPermissions?: boolean;
  permissions?: string[];
  effectivePermissions?: string[];
  viewableDepartmentIds?: string[];
  employeeId?: string | null;
  employee?: {
    id: string;
    employeeCode: string;
    caddieNumber: string | null;
    employmentType: EmploymentType;
  } | null;
}

export interface UserAccount {
  id: string;
  email: string;
  fullName: string;
  nickname?: string | null;
  theme?: ThemeKey;
  role: Role;
  departmentId: string | null;
  department: DepartmentLite | null;
  isActive: boolean;
  useCustomPermissions: boolean;
  permissions: string[];
  effectivePermissions: string[];
  lastLoginAt: string | null;
  createdAt: string;
}

export type HrNotificationCategory = 'LEAVE' | 'WORK_SHIFT' | 'OVERTIME';

export interface HrNotificationCounts {
  unreadTotal: number;
  unreadLeave: number;
  unreadWorkShift: number;
  unreadOvertime: number;
  totalLeave: number;
  totalWorkShift: number;
  totalOvertime: number;
}

export interface HrNotificationItem {
  id: string;
  category: HrNotificationCategory;
  eventType: string;
  referenceType: string;
  referenceId: string;
  departmentId: string | null;
  departmentCode: string | null;
  actorName: string;
  employeeName: string;
  employeeCode: string | null;
  workDate: string | null;
  shiftCode: string | null;
  oldShiftCode: string | null;
  title: string;
  message: string;
  isRead: boolean;
  readById: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface HrNotificationsResponse {
  items: HrNotificationItem[];
  total: number;
  hasMore: boolean;
  unreadCount: number;
  counts: HrNotificationCounts;
}

export type LogSeverity = 'INFO' | 'WARNING' | 'ERROR';

export interface SystemLogItem {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  actorRole: string | null;
  departmentId: string | null;
  departmentCode: string | null;
  module: string;
  action: string;
  severity: LogSeverity;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  isPastWeekEdit: boolean;
  createdAt: string;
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
  caddieNumber?: string | null;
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
  contractDate?: string | null;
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

export interface UserProfileResponse {
  account: {
    id: string;
    email: string;
    fullName: string;
    nickname: string | null;
    theme?: ThemeKey;
    role: Role;
    isActive: boolean;
    lastLoginAt: string | null;
    createdAt: string;
    updatedAt: string;
    departmentId: string | null;
    department: DepartmentLite | null;
    useCustomPermissions: boolean;
    permissions: string[];
    effectivePermissions: string[];
  };
  employee: {
    id: string;
    employeeCode: string;
    caddieNumber: string | null;
    fullName: string;
    position: string;
    teamName: string | null;
    employmentType: EmploymentType;
    status: EmployeeStatus;
    gender: Gender | null;
    dateOfBirth: string | null;
    phone: string | null;
    email: string | null;
    nationalId: string | null;
    address: string | null;
    joinDate: string;
    contractDate: string | null;
    annualLeaveBalance: number;
    compOffBalance: number;
    notes: string | null;
    department: DepartmentLite;
  } | null;
}

export interface SystemUser {
  id: string;
  email: string;
  fullName: string;
  nickname?: string | null;
  theme?: ThemeKey;
  role: Role;
  departmentId: string | null;
  employeeId: string | null;
  isActive: boolean;
  useCustomPermissions: boolean;
  permissions: string[];
  effectivePermissions: string[];
  viewableDepartmentIds?: string[];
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

export type CompOffSession = 'MORNING' | 'AFTERNOON' | 'FULL_DAY';

export interface EmployeeCompOffBalance {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  carryOverHours?: number;
  currentBalance: number;
  earnedApprovedHours: number;
  earnedPendingHours: number;
  usedApprovedHours: number;
  usedPendingHours: number;
  availableHours: number;
}

export interface PendingLeaveCell {
  id: string;
  requestedShiftCode: string;
  compOffHours?: number | null;
  compOffSession?: CompOffSession | null;
  reason: string;
  status: LeaveRequestStatus;
}

export interface ApprovedLeaveCell {
  id: string;
  requestedShiftCode: string;
  previousShiftCode: string | null;
  compOffHours?: number | null;
  compOffSession?: CompOffSession | null;
  reason: string;
  hrReviewedAt: string | null;
  hrReviewedByName: string | null;
}

export interface OvertimeCell {
  id: string;
  startTime: string;
  endTime: string;
  hours: number;
  status: OvertimeStatus;
  reason: string;
}

export type OvertimeStatus = 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type OvertimeCompensationType = 'COMP_OFF' | 'PAID_OT';
export type OvertimeEntryType = 'OVERTIME' | 'COMP_OFF_DEDUCT';

export interface OvertimeRecordItem {
  id: string;
  employeeId: string;
  departmentId: string;
  workDate: string;
  year: number;
  weekNumber: number;
  startTime: string;
  endTime: string;
  hours: number;
  multiplier: number;
  entryType: OvertimeEntryType;
  compensationType: OvertimeCompensationType;
  reason: string;
  status: OvertimeStatus;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  employee: { id: string; employeeCode: string; fullName: string; position: string };
  department: { id: string; code: string; name: string };
  createdBy: { id: string; fullName: string; role: Role } | null;
  reviewedBy: { id: string; fullName: string; role: Role } | null;
}

export interface WeeklyEmployeeRow {
  id: string;
  employeeCode: string;
  caddieNumber?: string | null;
  employmentType?: EmploymentType;
  fullName: string;
  teamName: string | null;
  position: string;
  includeInLunch: boolean;
  includeInDinner: boolean;
  days: Record<string, DailyEntry>;
  pendingLeaves?: Record<string, PendingLeaveCell>;
  approvedLeaves?: Record<string, ApprovedLeaveCell>;
  overtimes?: Record<string, OvertimeCell[]>;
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
  action:
    | 'CELL_UPDATE'
    | 'CELL_DELETE'
    | 'ROW_FILL'
    | 'BULK_FILL'
    | 'EXCEL_IMPORT'
    | 'LEAVE_APPROVED'
    | 'OVERTIME_APPROVED'
    | 'AUTO_COPY_WEEK';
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
  caddieNumber?: string | null;
  employmentType?: EmploymentType;
  fullName: string;
  position: string;
  scheduledDays: number;
  workingDays: number;
  workUnits: number;
  overtimeHours: number;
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
  overtimeHours: number;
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
  autoCopiedFromWeek?: number | null;
  autoCopiedDepartments?: string[];
  week: WeekInfo & { isPastWeek: boolean; canEdit: boolean };
  departments: WeeklyDepartmentGroup[];
}

export interface OvertimeSummaryRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  position: string;
  departmentCode: string;
  approvedCount: number;
  pendingCount: number;
  hours15x: number;
  hours20x: number;
  hours30x: number;
  compOffHours: number;
  paidOtHours: number;
  carryOverHours?: number;
  openingBalanceHours?: number;
  carryOverNote?: string | null;
  totalApprovedHours: number;
  pendingHours: number;
  usedCompOffHoursInPeriod: number;
  remainingCompOffBalance: number;
}

export interface OvertimeSummaryResponse {
  year: number;
  month: number;
  startDate?: string;
  endDate?: string;
  periodLabel?: string;
  departments: Array<{
    departmentId: string;
    code: string;
    name: string;
    totals: {
      approvedCount: number;
      pendingCount: number;
      hours15x: number;
      hours20x: number;
      hours30x: number;
      compOffHours: number;
      paidOtHours: number;
      deductedHours?: number;
      totalCarryOverHours?: number;
      remainingPeriodHours?: number;
      totalApprovedHours: number;
      pendingHours: number;
      usedCompOffHoursInPeriod: number;
      remainingCompOffBalance: number;
    };
    employees: OvertimeSummaryRow[];
  }>;
  companyTotals: {
    employeeCount: number;
    approvedCount: number;
    pendingCount: number;
    hours15x: number;
    hours20x: number;
    hours30x: number;
    compOffHours: number;
    paidOtHours: number;
    deductedHours?: number;
    totalCarryOverHours?: number;
    remainingPeriodHours?: number;
    totalApprovedHours: number;
    pendingHours: number;
    usedCompOffHoursInPeriod: number;
    remainingCompOffBalance: number;
  };
}

export interface OvertimeCalendarCell {
  overtimeHours: number;
  compOffHours: number;
  nbgFromSchedule: boolean;
  details: string[];
}

export interface OvertimeCalendarEmployeeRow {
  employeeId: string;
  employeeCode: string;
  caddieNumber?: string | null;
  fullName: string;
  position: string;
  departmentCode: string;
  compOffBalance: number;
  carryOverHours?: number;
  openingBalanceHours?: number;
  carryOverNote?: string | null;
  cells: Record<string, OvertimeCalendarCell>;
  totalOvertimeHours: number;
  totalCompOffHours: number;
  remainingHours: number;
}

export interface OvertimeCalendarResponse {
  period: {
    year: number;
    month: number;
    startDate: string;
    endDate: string;
    label: string;
    days: TimesheetDayInfo[];
  };
  lock: {
    isLocked: boolean;
    note: string | null;
    updatedAt: string | null;
    updatedByName: string | null;
  };
  departments: Array<{
    departmentId: string;
    code: string;
    name: string;
    employeeCount: number;
    totals: {
      totalCarryOverHours?: number;
      totalOvertimeHours: number;
      totalCompOffHours: number;
      remainingHours: number;
    };
    employees: OvertimeCalendarEmployeeRow[];
  }>;
  companyTotals: {
    employeeCount: number;
    totalCarryOverHours?: number;
    totalOvertimeHours: number;
    totalCompOffHours: number;
    remainingHours: number;
  };
}

export interface LeaveRequestItem {
  id: string;
  employeeId: string;
  departmentId: string;
  workDate: string;
  year: number;
  weekNumber: number;
  requestedShiftCode: string;
  previousShiftCode: string | null;
  compOffHours?: number | null;
  compOffSession?: CompOffSession | null;
  reason: string;
  status: LeaveRequestStatus;
  deptReviewedAt: string | null;
  deptReviewNote: string | null;
  hrReviewedAt: string | null;
  hrReviewNote: string | null;
  createdAt: string;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    position: string;
  };
  department: {
    id: string;
    code: string;
    name: string;
  };
  requestedBy: { id: string; fullName: string; role: Role } | null;
  deptReviewedBy: { id: string; fullName: string; role: Role } | null;
  hrReviewedBy: { id: string; fullName: string; role: Role } | null;
}

export interface LeaveLedgerMonthSnapshot {
  month: number;
  carryOverStart: number;
  seniorityStart: number;
  annualAccruedThisMonth: number;
  expiredCarryOver: number;
  usedAnnualInMonth: number;
  cumulativeUsedAnnual: number;
  deductedCarryOver: number;
  deductedSeniority: number;
  deductedAnnual: number;
  carryOverEnd: number;
  seniorityEnd: number;
  annualAccruedEnd: number;
  availableEndOfMonth: number;
  fullYearRemainingEndOfMonth: number;
  isOverdrawn: boolean;
  counts: {
    TN: number;
    NL: number;
    NBL: number;
    NT: number;
    NBT: number;
    NBG: number;
    NO: number;
    NCO: number;
    NBH: number;
    NTS: number;
    NKL: number;
  };
}

export interface LeaveLedgerRow {
  employeeId: string;
  employeeCode: string;
  caddieNumber?: string | null;
  fullName: string;
  position: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  contractDate: string;
  yearsOfService: number;
  config: {
    year: number;
    annualEntitlement: number;
    seniorityDays: number;
    seniorityDaysOverride: number | null;
    carryOverDays: number;
    carryOverExpiryDate: string;
    totalEntitlement: number;
    notes: string | null;
  };
  monthDays: Record<string, { shiftCode: string; note: string | null }>;
  selectedMonthSummary: LeaveLedgerMonthSnapshot;
  ytdSummary: {
    TN: number;
    PC: number;
    fullYearRemaining: number;
    NL: number;
    NBL: number;
    NT: number;
    NBT: number;
    NBG: number;
    NO: number;
    NCO: number;
    NBH: number;
    NTS: number;
    NKL: number;
    expiredCarryOver: number;
    isOverdrawn: boolean;
  };
}

export interface LeaveLedgerResponse {
  year: number;
  month: number;
  daysInMonth: number;
  todayDate?: string;
  currentWeekEndDate?: string;
  rows: LeaveLedgerRow[];
}

export interface DashboardTodayResponse {
  date: string;
  weekNumber: number;
  departmentScope: { id: string; code: string; name: string } | null;
  summary: {
    totalActiveEmployees: number;
    workingCount: number;
    offCount: number;
    unscheduledCount: number;
    lunchCount: number;
    dinnerCount: number;
    pendingApprovalsCount: number;
  };
  offList: Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    position: string;
    departmentCode: string;
    shiftCode: string;
    shiftLabel: string;
    reason: string | null;
  }>;
  workingList: Array<{
    employeeId: string;
    employeeCode: string;
    fullName: string;
    position: string;
    departmentCode: string;
    shiftCode: string;
    hasLunch: boolean;
    hasDinner: boolean;
  }>;
}

export interface DashboardLeaveLookupItem {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  position: string;
  departmentCode: string;
  departmentName: string;
  availableNow: number;
  fullYearRemaining: number;
  remCarryOver: number;
  carryOverExpiryDate: string;
  remSeniority: number;
  remAccruedAnnual: number;
  usedTotalYtd: number;
  totalEntitlement: number;
  compOffBalance: number;
  isOverdrawn: boolean;
}

export interface DashboardWeather {
  location: string;
  temperatureC: number;
  weatherCode: number;
  description: string;
  tempMinC: number;
  tempMaxC: number;
  precipitationProbability: number | null;
  updatedAt: string;
}

export interface TimesheetDayInfo {
  date: string;
  dayNumber: number;
  monthNumber: number;
  dayOfWeek: number;
  dayLabel: string;
  isSunday: boolean;
}

export interface TimesheetPeriodInfo {
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  label: string;
  totalDays: number;
  sundayCount: number;
  standardWorkDays: number;
  days: TimesheetDayInfo[];
}

export interface TimesheetCellData {
  symbol: string;
  sourceCode: string | null;
  workValue: number;
  leaveValue: number;
  holidayValue: number;
  isManualOverride: boolean;
  note: string | null;
  scheduleCode: string | null;
}

export type TimesheetMismatchStatus = 'MATCH' | 'UNDER' | 'OVER';

export interface TimesheetEmployeeTotals {
  standardWorkDays: number;
  workedDays: number;
  paidLeaveDays: number;
  holidayDays: number;
  unpaidOffDays: number;
  otherOffDays: number;
  actualWorkDays: number;
  variance: number;
  mismatchStatus: TimesheetMismatchStatus;
  overtimeHours: number;
}

export interface TimesheetEmployeeRow {
  employeeId: string;
  employeeCode: string;
  caddieNumber?: string | null;
  fullName: string;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  teamName: string | null;
  position: string;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  joinDate: string;
  contractDate: string | null;
  phone: string | null;
  email: string | null;
  hasManualOverride: boolean;
  rowNote?: string | null;
  days: Record<string, TimesheetCellData>;
  totals: TimesheetEmployeeTotals;
}

export interface TimesheetDepartmentGroup {
  departmentId: string;
  code: string;
  name: string;
  employees: TimesheetEmployeeRow[];
}

export interface TimesheetResponse {
  period: TimesheetPeriodInfo;
  currentWeekEndDate?: string;
  lock: {
    isLocked: boolean;
    note: string | null;
    updatedAt: string | null;
    updatedByName: string | null;
  };
  companySummary: {
    totalEmployees: number;
    matchCount: number;
    mismatchCount: number;
    underCount: number;
    overCount: number;
    totalActualWorkDays: number;
    totalPaidLeaveDays: number;
    totalOvertimeHours: number;
  };
  departments: TimesheetDepartmentGroup[];
}

export type CalendarEventType =
  | 'HOLIDAY'
  | 'TOURNAMENT'
  | 'COMPANY_EVENT'
  | 'MEETING'
  | 'DEADLINE';

export type CalendarEventColor =
  | 'rose'
  | 'emerald'
  | 'violet'
  | 'sky'
  | 'amber'
  | 'indigo'
  | 'pink'
  | 'teal';

export interface CompanyCalendarEvent {
  id: string;
  title: string;
  eventType: CalendarEventType;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  dayCount: number;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  description: string | null;
  color: CalendarEventColor | null;
  sticker: string | null;
  isCompanyWide: boolean;
  isPinned: boolean;
  departments: Array<{ id: string; code: string; name: string }>;
  createdBy: { id: string; name: string } | null;
  updatedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarEventsResponse {
  events: CompanyCalendarEvent[];
  canManage: boolean;
}

export interface CalendarHolidaysResponse {
  year: number;
  holidays: CompanyCalendarEvent[];
  summary: {
    totalPeriods: number;
    totalDays: number;
    companyWideCount: number;
    deptSpecificCount: number;
  };
  canManage: boolean;
}

export interface CalendarUpcomingResponse {
  today: string;
  events: CompanyCalendarEvent[];
  canManage: boolean;
}
