import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { normalizeCaddieNumber, parseCaddiesFromWorkbook } from './caddieImport.util';

test('normalizeCaddieNumber pads single-digit numbers to 2 digits and preserves 2+ digits', () => {
  assert.equal(normalizeCaddieNumber('1'), '01');
  assert.equal(normalizeCaddieNumber('01'), '01');
  assert.equal(normalizeCaddieNumber(3), '03');
  assert.equal(normalizeCaddieNumber(' 10 '), '10');
  assert.equal(normalizeCaddieNumber('246'), '246');
});

test('parseCaddiesFromWorkbook parses FULL caddies and PART caddies while skipping BP.Caddie managers', () => {
  const wb = new ExcelJS.Workbook();
  const fullWs = wb.addWorksheet('FULL');
  fullWs.getRow(6).values = [null, 1, 'Trịnh Xuân Hưng', '9001', 'TBP', 'BP.Caddie', 1, 6, 2008, null, null, 12, null, 0];
  fullWs.getRow(7).values = [null, 2, 'Nguyễn Thị Thu Hằng', '9002', 'PBP', 'BP.Caddie', 1, 3, 2008, null, null, 12, null, 2];
  fullWs.getRow(8).values = [null, 3, 'Hoàng Thị Phương', '9004', '01', 'BP.Caddie', 1, 2, 2010, null, null, 12, null, 0];
  fullWs.getRow(9).values = [null, 4, 'Phạm Thị Chín', '9005', '05', 'BP.Caddie', 1, 7, 2011, null, null, 12, null, 1];

  const partWs = wb.addWorksheet('PART');
  partWs.getRow(5).values = [null, 1, 'Trần Thị Hồng Nhung', '3', 12];
  partWs.getRow(6).values = [null, 2, 'Nguyễn Thị Dung', '15', ''];

  const parsed = parseCaddiesFromWorkbook(wb);
  assert.equal(parsed.duplicateCaddieNumbers.length, 0);
  assert.equal(parsed.fullTimeCaddies.length, 2);
  assert.equal(parsed.partTimeCaddies.length, 2);

  assert.equal(parsed.fullTimeCaddies[0].caddieNumber, '01');
  assert.equal(parsed.fullTimeCaddies[0].employmentType, 'FULL_TIME');
  assert.equal(parsed.fullTimeCaddies[0].contractDateYMD, '2010-02-01');

  assert.equal(parsed.partTimeCaddies[0].caddieNumber, '03');
  assert.equal(parsed.partTimeCaddies[0].employeeCode, 'CAD-03');
  assert.equal(parsed.partTimeCaddies[0].employmentType, 'PART_TIME');
  assert.equal(parsed.partTimeCaddies[0].annualEntitlement, 12);

  assert.equal(parsed.partTimeCaddies[1].caddieNumber, '15');
  assert.equal(parsed.partTimeCaddies[1].annualEntitlement, 0);
});
