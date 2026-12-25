import test from 'node:test';
import assert from 'node:assert/strict';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DEPARTMENTS,
  evaluateShift,
  mapLegacyOffCode,
  STANDARD_OFF_CODES,
} from './shiftFormula.util';

test('All 11 real departments are defined', () => {
  assert.equal(DEFAULT_DEPARTMENTS.length, 11);
  const tckt = DEFAULT_DEPARTMENTS.find((d) => d.code === 'BP.TCKT');
  assert.equal(tckt?.extraDinnerPerDay, 1);
});

test('Department-specific meal formulas match real Dam Vac Golf rules', () => {
  // BP.Bảo dưỡng: G4.5 works, NO lunch, NO dinner; HC works + lunch
  const bdG45 = evaluateShift({ departmentCode: 'BP.Bảo dưỡng', rawShiftCode: 'G4.5' });
  assert.equal(bdG45.isWorking, true);
  assert.equal(bdG45.hasLunch, false);
  assert.equal(bdG45.hasDinner, false);

  const bdHC = evaluateShift({ departmentCode: 'BP.Bảo dưỡng', rawShiftCode: 'HC' });
  assert.equal(bdHC.isWorking, true);
  assert.equal(bdHC.hasLunch, true);

  // BP.FO: G5 eats BOTH lunch and dinner; A12 eats dinner only; B11 eats lunch only
  const foG5 = evaluateShift({ departmentCode: 'BP.FO', rawShiftCode: 'G5' });
  assert.equal(foG5.hasLunch, true);
  assert.equal(foG5.hasDinner, true);

  const foA12 = evaluateShift({ departmentCode: 'BP.FO', rawShiftCode: 'A12' });
  assert.equal(foA12.hasLunch, false);
  assert.equal(foA12.hasDinner, true);

  const foB11 = evaluateShift({ departmentCode: 'BP.FO', rawShiftCode: 'B11' });
  assert.equal(foB11.hasLunch, true);
  assert.equal(foB11.hasDinner, false);

  // Normalize "BBK.gán key" -> matches "BBK gán key"
  const foBbkDot = evaluateShift({ departmentCode: 'BP.FO', rawShiftCode: 'BBK.gán key' });
  assert.equal(foBbkDot.isWorking, true);
  assert.equal(foBbkDot.hasDinner, true);

  // BP.Nhà hàng vs BP.BếpNH for A11
  const nhA11 = evaluateShift({ departmentCode: 'BP.Nhà hàng', rawShiftCode: 'A11' });
  assert.equal(nhA11.hasLunch, false);
  assert.equal(nhA11.hasDinner, true);

  const bepA11 = evaluateShift({ departmentCode: 'BP.BếpNH', rawShiftCode: 'A11' });
  assert.equal(bepA11.hasLunch, true);
  assert.equal(bepA11.hasDinner, true);

  // BP.HCNS TBP with includeInLunch = false
  const hcnsTbp = evaluateShift({
    departmentCode: 'BP.HCNS',
    rawShiftCode: 'HC',
    includeInLunch: false,
  });
  assert.equal(hcnsTbp.isWorking, true);
  assert.equal(hcnsTbp.hasLunch, false);

  // Off codes (17 standard + legacy fallback)
  for (const code of [...STANDARD_OFF_CODES, 'P', 'BL', 'OL', 'NB-6']) {
    const res = evaluateShift({ departmentCode: 'BP.Bảo dưỡng', rawShiftCode: code });
    assert.equal(res.isWorking, false, `Expected ${code} not working`);
    assert.equal(res.hasLunch, false, `Expected ${code} no lunch`);
    assert.equal(res.hasDinner, false, `Expected ${code} no dinner`);
  }

  // Exact workUnits for paid & half-day leave codes across ALL departments
  for (const deptCode of ['BP.HCNS', 'BP.Bảo dưỡng', 'BP.FO', 'BP.Caddie', 'BP.TCKT']) {
    for (const fullOne of ['NP', 'NL', 'NBL', '1/2 NP', '1/2NP', '1/2 NL', '1/2NL', '1/2 NBL', '1/2NBL']) {
      const ev = evaluateShift({ departmentCode: deptCode, rawShiftCode: fullOne });
      assert.equal(ev.isWorking, false, `${deptCode} ${fullOne} should stay in off group`);
      assert.equal(ev.workUnits, 1.0, `${deptCode} ${fullOne} should earn 1.0 work unit`);
      assert.equal(ev.hasLunch, false, `${deptCode} ${fullOne} must have no lunch`);
      assert.equal(ev.hasDinner, false, `${deptCode} ${fullOne} must have no dinner`);
    }
    for (const halfCode of ['1/2 NKL', '1/2NKL']) {
      const ev = evaluateShift({ departmentCode: deptCode, rawShiftCode: halfCode });
      assert.equal(ev.isWorking, false);
      assert.equal(ev.workUnits, 0.5);
      assert.equal(ev.hasLunch, false);
      assert.equal(ev.hasDinner, false);
    }
    for (const zeroCode of ['1/2 NT', '1/2NT', '1/2 NBT', '1/2NBT']) {
      const ev = evaluateShift({ departmentCode: deptCode, rawShiftCode: zeroCode });
      assert.equal(ev.isWorking, false);
      assert.equal(ev.workUnits, 0);
      assert.equal(ev.hasLunch, false);
      assert.equal(ev.hasDinner, false);
    }
  }
});

test('All 11 departments expose exactly 17 standard off codes and night shift C', () => {
  assert.equal(STANDARD_OFF_CODES.length, 17);

  for (const dept of DEFAULT_DEPARTMENTS) {
    const offCodes = dept.rules.filter((r) => !r.countsAsWork).map((r) => r.shiftCode);
    assert.deepEqual(
      offCodes,
      [...STANDARD_OFF_CODES],
      `Expected ${dept.code} to contain exact 17 standard off codes`
    );

    const nightRule = dept.rules.find((r) => r.shiftCode === 'C');
    assert.ok(nightRule, `Expected ${dept.code} to include night shift C`);
    assert.equal(nightRule.countsAsWork, true);
    assert.equal(nightRule.workDaysWeight, 1.0);
  }
});

test('Night shift C evaluates as working shift (1.0 work unit, no automatic meal)', () => {
  for (const deptCode of ['BP.HCNS', 'BP.Bảo trì', 'BP.FO', 'BP.Nhà hàng']) {
    const res = evaluateShift({ departmentCode: deptCode, rawShiftCode: 'C' });
    assert.equal(res.normalizedCode, 'C');
    assert.equal(res.isWorking, true);
    assert.equal(res.workUnits, 1.0);
    assert.equal(res.hasLunch, false);
    assert.equal(res.hasDinner, false);
  }
});

test('mapLegacyOffCode converts old off codes accurately and preserves work shifts', () => {
  assert.equal(mapLegacyOffCode('BL'), 'NBL');
  assert.equal(mapLegacyOffCode('OL'), 'NKL');
  assert.equal(mapLegacyOffCode('L'), 'NL');
  assert.equal(mapLegacyOffCode('BH'), 'NBH');
  assert.equal(mapLegacyOffCode('TS'), 'NTS');
  assert.equal(mapLegacyOffCode('P'), 'NP');
  assert.equal(mapLegacyOffCode('NB'), 'NBG');
  assert.equal(mapLegacyOffCode('NB-6'), 'NBG');
  assert.equal(mapLegacyOffCode('NO'), 'NỐ');
  assert.equal(mapLegacyOffCode('NCO'), 'NCỐ');
  assert.equal(mapLegacyOffCode('C'), 'C');
  assert.equal(mapLegacyOffCode('HC'), 'HC');
  assert.equal(mapLegacyOffCode('1/2P'), '1/2P');
});

test('Customer weekly example: 5 HC + 1 NT + 1 NP equals 6.0 work units (NP=1.0) and 2 off days (1 NT, 1 NP)', () => {
  const weekCodes = ['HC', 'HC', 'HC', 'HC', 'HC', 'NT', 'NP'];
  let workUnits = 0;
  let offDays = 0;
  const offBreakdown = new Map<string, number>();

  for (const code of weekCodes) {
    const ev = evaluateShift({ departmentCode: 'BP.HCNS', rawShiftCode: code });
    workUnits += ev.workUnits;
    if (!ev.isWorking) {
      offDays += 1;
      offBreakdown.set(ev.normalizedCode, (offBreakdown.get(ev.normalizedCode) ?? 0) + 1);
    }
  }

  assert.equal(workUnits, 6.0);
  assert.equal(offDays, 2);
  assert.equal(offBreakdown.get('NT'), 1);
  assert.equal(offBreakdown.get('NP'), 1);
});
