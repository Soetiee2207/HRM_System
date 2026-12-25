import { ShiftCategory } from '@prisma/client';
import { prisma } from '../config/db';

const HALF_DAY_AND_PAID_OFF_RULES: Array<{
  shiftCode: string;
  category: ShiftCategory;
  countsAsWork: boolean;
  workDaysWeight: number;
  countsAsLunch: boolean;
  countsAsDinner: boolean;
  description: string;
  sortOrder: number;
}> = [
  {
    shiftCode: 'NP',
    category: 'ANNUAL_LEAVE',
    countsAsWork: false,
    workDaysWeight: 1.0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nghỉ phép (1 công)',
    sortOrder: 904,
  },
  {
    shiftCode: 'NL',
    category: 'HOLIDAY',
    countsAsWork: false,
    workDaysWeight: 1.0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nghỉ lễ (1 công)',
    sortOrder: 906,
  },
  {
    shiftCode: 'NBL',
    category: 'COMP_OFF',
    countsAsWork: false,
    workDaysWeight: 1.0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nghỉ bù lễ (1 công)',
    sortOrder: 908,
  },
  {
    shiftCode: '1/2 NP',
    category: 'ANNUAL_LEAVE',
    countsAsWork: false,
    workDaysWeight: 1.0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nửa ngày nghỉ phép (1 công)',
    sortOrder: 905,
  },
  {
    shiftCode: '1/2 NT',
    category: 'WEEKLY_OFF',
    countsAsWork: false,
    workDaysWeight: 0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nửa ngày nghỉ tuần (0 công)',
    sortOrder: 901,
  },
  {
    shiftCode: '1/2 NBT',
    category: 'COMP_OFF',
    countsAsWork: false,
    workDaysWeight: 0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nửa ngày nghỉ bù tuần (0 công)',
    sortOrder: 903,
  },
  {
    shiftCode: '1/2 NL',
    category: 'HOLIDAY',
    countsAsWork: false,
    workDaysWeight: 1.0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nửa ngày nghỉ lễ (1 công)',
    sortOrder: 907,
  },
  {
    shiftCode: '1/2 NBL',
    category: 'COMP_OFF',
    countsAsWork: false,
    workDaysWeight: 1.0,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nửa ngày nghỉ bù lễ (1 công)',
    sortOrder: 909,
  },
  {
    shiftCode: '1/2 NKL',
    category: 'UNPAID_LEAVE',
    countsAsWork: false,
    workDaysWeight: 0.5,
    countsAsLunch: false,
    countsAsDinner: false,
    description: 'Nửa ngày nghỉ không lương (0.5 công)',
    sortOrder: 913,
  },
];

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(`[syncHalfDayAndPaidLeaveRules] Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`);

  const departments = await prisma.department.findMany({
    select: { id: true, code: true, name: true },
    orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
  });
  console.log(`Found ${departments.length} departments.`);

  const schedulePaidCount = await prisma.dailySchedule.count({
    where: {
      shiftCode: { in: ['NP', 'NL', 'NBL', '1/2 NP', '1/2NP', '1/2 NL', '1/2NL', '1/2 NBL', '1/2NBL'] },
      OR: [
        { workUnits: { not: 1.0 } },
        { isWorking: true },
        { isManualMealOverride: false, hasLunch: true },
        { isManualMealOverride: false, hasDinner: true },
      ],
    },
  });
  const scheduleHalfNklCount = await prisma.dailySchedule.count({
    where: {
      shiftCode: { in: ['1/2 NKL', '1/2NKL'] },
      OR: [
        { workUnits: { not: 0.5 } },
        { isWorking: true },
        { isManualMealOverride: false, hasLunch: true },
        { isManualMealOverride: false, hasDinner: true },
      ],
    },
  });
  const scheduleHalfZeroCount = await prisma.dailySchedule.count({
    where: {
      shiftCode: { in: ['1/2 NT', '1/2NT', '1/2 NBT', '1/2NBT'] },
      OR: [
        { workUnits: { not: 0 } },
        { isWorking: true },
        { isManualMealOverride: false, hasLunch: true },
        { isManualMealOverride: false, hasDinner: true },
      ],
    },
  });

  console.log(
    `Schedule rows needing sync: paid1.0=${schedulePaidCount}, halfNKL0.5=${scheduleHalfNklCount}, halfZero=${scheduleHalfZeroCount}`
  );

  if (!apply) {
    console.log('[syncHalfDayAndPaidLeaveRules] Dry-run complete. Pass --apply to write to DB.');
    return;
  }

  let ruleUpserts = 0;
  for (const dept of departments) {
    await prisma.$transaction(
      HALF_DAY_AND_PAID_OFF_RULES.map((rule) =>
        prisma.departmentShiftRule.upsert({
          where: {
            uq_dept_shift_code: {
              departmentId: dept.id,
              shiftCode: rule.shiftCode,
            },
          },
          update: {
            category: rule.category,
            countsAsWork: rule.countsAsWork,
            workDaysWeight: rule.workDaysWeight,
            countsAsLunch: rule.countsAsLunch,
            countsAsDinner: rule.countsAsDinner,
            description: rule.description,
          },
          create: {
            departmentId: dept.id,
            shiftCode: rule.shiftCode,
            category: rule.category,
            countsAsWork: rule.countsAsWork,
            workDaysWeight: rule.workDaysWeight,
            countsAsLunch: rule.countsAsLunch,
            countsAsDinner: rule.countsAsDinner,
            description: rule.description,
            sortOrder: rule.sortOrder,
          },
        })
      )
    );
    ruleUpserts += HALF_DAY_AND_PAID_OFF_RULES.length;
    console.log(`  ✓ ${dept.code}: synced ${HALF_DAY_AND_PAID_OFF_RULES.length} leave rules`);
  }

  const paidUpdated = await prisma.dailySchedule.updateMany({
    where: {
      shiftCode: { in: ['NP', 'NL', 'NBL', '1/2 NP', '1/2NP', '1/2 NL', '1/2NL', '1/2 NBL', '1/2NBL'] },
      isManualMealOverride: false,
    },
    data: {
      isWorking: false,
      workUnits: 1.0,
      hasLunch: false,
      hasDinner: false,
    },
  });
  const paidManualUpdated = await prisma.dailySchedule.updateMany({
    where: {
      shiftCode: { in: ['NP', 'NL', 'NBL', '1/2 NP', '1/2NP', '1/2 NL', '1/2NL', '1/2 NBL', '1/2NBL'] },
      isManualMealOverride: true,
    },
    data: {
      isWorking: false,
      workUnits: 1.0,
    },
  });
  const halfNklUpdated = await prisma.dailySchedule.updateMany({
    where: {
      shiftCode: { in: ['1/2 NKL', '1/2NKL'] },
      isManualMealOverride: false,
    },
    data: {
      isWorking: false,
      workUnits: 0.5,
      hasLunch: false,
      hasDinner: false,
    },
  });
  const halfZeroUpdated = await prisma.dailySchedule.updateMany({
    where: {
      shiftCode: { in: ['1/2 NT', '1/2NT', '1/2 NBT', '1/2NBT'] },
      isManualMealOverride: false,
    },
    data: {
      isWorking: false,
      workUnits: 0,
      hasLunch: false,
      hasDinner: false,
    },
  });

  console.log(
    `[syncHalfDayAndPaidLeaveRules] APPLIED: ${ruleUpserts} dept rules upserted; daily_schedules updated (paid=${paidUpdated.count}, paidManual=${paidManualUpdated.count}, halfNKL=${halfNklUpdated.count}, halfZero=${halfZeroUpdated.count}).`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
