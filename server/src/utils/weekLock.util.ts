import { Role, WeekLockStatus } from '@prisma/client';
import { isPastWeek, WeekInfo } from './week2027.util';

export type EffectiveLockMode = 'OPEN' | 'AUTO_PAST' | 'MANUAL_LOCKED' | 'MANUAL_UNLOCKED';

export interface DeptLockRecord {
  status: WeekLockStatus;
  reason?: string | null;
}

export interface ResolvedDeptLock {
  lockMode: EffectiveLockMode;
  isLockedForManager: boolean;
  canEdit: boolean;
  lockReason: string | null;
}

export function resolveDepartmentWeekLock(params: {
  week: Pick<WeekInfo, 'endDate'>;
  todayYMD: string;
  role: Role;
  lockRecord?: DeptLockRecord | null;
  canEditPastWeek?: boolean;
}): ResolvedDeptLock {
  const isPast = isPastWeek(params.week, params.todayYMD);
  let lockMode: EffectiveLockMode = isPast ? 'AUTO_PAST' : 'OPEN';

  if (params.lockRecord?.status === 'LOCKED') {
    lockMode = 'MANUAL_LOCKED';
  } else if (params.lockRecord?.status === 'UNLOCKED') {
    lockMode = 'MANUAL_UNLOCKED';
  }

  const isLockedForManager = lockMode === 'AUTO_PAST' || lockMode === 'MANUAL_LOCKED';
  const isPrivileged =
    typeof params.canEditPastWeek === 'boolean'
      ? params.canEditPastWeek
      : params.role === 'ADMIN' || params.role === 'HR_MANAGER';
  const canEdit = isPrivileged ? true : !isLockedForManager;

  return {
    lockMode,
    isLockedForManager,
    canEdit,
    lockReason: params.lockRecord?.reason ?? null,
  };
}
