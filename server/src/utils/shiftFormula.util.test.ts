import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateShift, DEFAULT_DEPARTMENTS } from './shiftFormula.util';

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

  // Off codes
  for (const code of ['NT', 'NP', 'P', 'BL', 'NBL', 'OL', 'NỐ', 'NB-6']) {
    const res = evaluateShift({ departmentCode: 'BP.Bảo dưỡng', rawShiftCode: code });
    assert.equal(res.isWorking, false, `Expected ${code} not working`);
    assert.equal(res.hasLunch, false, `Expected ${code} no lunch`);
    assert.equal(res.hasDinner, false, `Expected ${code} no dinner`);
  }
});
