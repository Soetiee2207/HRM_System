import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  isCaddieDepartment,
  isCaddieManagerPosition,
  normalizeDeptCode,
  normalizePersonName,
  parsePhepNamFullWorkbook,
} from './phepNamImport.util';

test('normalizeDeptCode and normalizePersonName handle spacing and Vietnamese Unicode NFC', () => {
  assert.equal(normalizeDeptCode('BP. Mua hàng'), 'BP.Mua hàng');
  assert.equal(normalizeDeptCode('  BP.HCNS  '), 'BP.HCNS');
  assert.equal(normalizePersonName('Bu\u0300i Văn Hâ\u0323u'), 'bùi văn hậu');
});

test('BP.Caddie filter keeps only managers (TBP/PBP/Tổ trưởng/Tổ phó) and skips numbered caddies', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('FULL');

  // Row 6: Caddie TBP (keep)
  ws.getRow(6).values = [null, 1, 'Trịnh Xuân Hưng', '9001', 'TBP', 'BP.Caddie', 1, 6, 2008, null, null, 12, null, 0];
  // Row 7: Caddie PBP (keep)
  ws.getRow(7).values = [null, 2, 'Nguyễn Thị Thu Hằng', '9002', 'PBP', 'BP.Caddie', 1, 3, 2008, null, null, 12, null, 2];
  // Row 8: Caddie số 01 (skip)
  ws.getRow(8).values = [null, 3, 'Hoàng Thị Phương', '9004', '01', 'BP.Caddie', 1, 2, 2010, null, null, 12, null, 0];
  // Row 9: Mua hàng same name as Caddie PBP (keep)
  ws.getRow(9).values = [null, 4, 'Nguyễn Thị Thu Hằng', '7002', 'Nhân viên', 'BP. Mua hàng', 1, 11, 2012, null, null, 12, null, 2];

  assert.equal(isCaddieDepartment('BP.Caddie'), true);
  assert.equal(isCaddieManagerPosition('TBP'), true);
  assert.equal(isCaddieManagerPosition('Tổ trưởng'), true);
  assert.equal(isCaddieManagerPosition('01'), false);

  const parsed = parsePhepNamFullWorkbook(wb);
  assert.equal(parsed.totalDataRows, 4);
  assert.equal(parsed.skippedCaddiesCount, 1);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].employeeCode, '9001');
  assert.equal(parsed.rows[0].contractDateYMD, '2008-06-01');
  assert.equal(parsed.rows[1].employeeCode, '9002');
  assert.equal(parsed.rows[1].carryOverDays, 2);
  assert.equal(parsed.rows[2].deptCode, 'BP.Mua hàng');
  assert.equal(parsed.rows[2].employeeCode, '7002');
});
