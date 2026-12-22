import test from 'node:test';
import assert from 'node:assert/strict';
import { sortEmployeesByPosition, type SortableEmployee } from './employeeSort.util';

test('TBP/Trưởng bộ phận/Bếp Trưởng always come first, PBP/Bếp Phó second', () => {
  const input: SortableEmployee[] = [
    { employeeCode: '3004', fullName: 'NV A', position: 'Nhân viên Nhân sự', sortOrder: 1 },
    { employeeCode: '3002', fullName: 'Phó B', position: 'PBP', sortOrder: 2 },
    { employeeCode: '3001', fullName: 'Trưởng C', position: 'TBP', sortOrder: 3 },
    { employeeCode: '3003', fullName: 'IT D', position: 'Nhân viên IT', sortOrder: 0 },
  ];
  const sorted = sortEmployeesByPosition(input);
  assert.deepEqual(
    sorted.map((e) => e.fullName),
    ['Trưởng C', 'Phó B', 'NV A', 'IT D']
  );

  const kitchen: SortableEmployee[] = [
    { employeeCode: '10', fullName: 'Tạp vụ', position: 'Tạp Vụ' },
    { employeeCode: '02', fullName: 'Bếp phó', position: 'Bếp Phó' },
    { employeeCode: '05', fullName: 'Bếp chính', position: 'Bếp Chính' },
    { employeeCode: '01', fullName: 'Bếp trưởng', position: 'Bếp Trưởng' },
  ];
  assert.deepEqual(
    sortEmployeesByPosition(kitchen).map((e) => e.fullName),
    ['Bếp trưởng', 'Bếp phó', 'Bếp chính', 'Tạp vụ']
  );
});

test('Teams group together with TT. first, TP. second, then members (handles NFD vs NFC)', () => {
  const maintenance: SortableEmployee[] = [
    { employeeCode: '20', fullName: 'NV Lái máy 1', position: 'Nhân viên Tổ Lái máy', teamName: 'Tổ Lái máy' },
    { employeeCode: '15', fullName: 'TP Lái máy', position: 'TP. Tổ Lái máy', teamName: 'Tổ Lái máy' },
    { employeeCode: '12', fullName: 'TT Lái máy', position: 'TT. Tổ Lái máy', teamName: 'Tổ Lái máy' },
    { employeeCode: '30', fullName: 'NV Cảnh quan', position: 'Nhân viên Tổ Cảnh quan', teamName: 'Tổ Cảnh quan' },
    { employeeCode: '29', fullName: 'TT Cảnh quan', position: 'TT. Tổ Cảnh quan', teamName: 'Tổ Cảnh quan' },
    { employeeCode: '01', fullName: 'Trưởng phòng', position: 'TBP' },
    // NFD decomposed "dựng" should normalize cleanly with "dựng"
    { employeeCode: '40', fullName: 'NV Xây dựng NFD', position: 'Nhân viên Tổ Xây dư\u0323ng', teamName: null },
    { employeeCode: '39', fullName: 'TT Xây dựng', position: 'TT. Tổ Xây dựng', teamName: 'Tổ Xây dựng' },
  ];
  const sorted = sortEmployeesByPosition(maintenance);
  assert.deepEqual(
    sorted.map((e) => e.fullName),
    [
      'Trưởng phòng',
      'TT Cảnh quan',
      'NV Cảnh quan',
      'TT Lái máy',
      'TP Lái máy',
      'NV Lái máy 1',
      'TT Xây dựng',
      'NV Xây dựng NFD',
    ]
  );
});

test('BP.FO places TBP first and TT.Locker-Tạp vụ at head of Locker group', () => {
  const fo: SortableEmployee[] = [
    { employeeCode: '10', fullName: 'NV Locker 1', position: 'Nhân viên Locker' },
    { employeeCode: '09', fullName: 'NV Tạp vụ', position: 'Nhân viên Tạp vụ' },
    { employeeCode: '05', fullName: 'TT Locker-TV', position: 'TT.Locker-Tạp vụ' },
    { employeeCode: '01', fullName: 'TBP FO', position: 'TBP' },
  ];
  const sorted = sortEmployeesByPosition(fo);
  assert.deepEqual(
    sorted.map((e) => e.fullName),
    ['TBP FO', 'TT Locker-TV', 'NV Locker 1', 'NV Tạp vụ']
  );
});

test('BP.Caddie places Trưởng bộ phận -> PBP -> Full-time -> Part-time sorted by caddieNumber', () => {
  const caddies: SortableEmployee[] = [
    { employeeCode: '9070', caddieNumber: '07', fullName: 'PT 07', position: 'Caddie (Part-time)' },
    { employeeCode: '9005', caddieNumber: '05', fullName: 'FT 05', position: 'Caddie (Full-time)' },
    { employeeCode: '9002', caddieNumber: null, fullName: 'PBP', position: 'PBP' },
    { employeeCode: '9004', caddieNumber: '01', fullName: 'FT 01', position: 'Caddie (Full-time)' },
    { employeeCode: '9069', caddieNumber: '03', fullName: 'PT 03', position: 'Caddie (Part-time)' },
    { employeeCode: '9001', caddieNumber: null, fullName: 'TBP', position: 'Trưởng bộ phận' },
  ];
  const sorted = sortEmployeesByPosition(caddies);
  assert.deepEqual(
    sorted.map((e) => e.fullName),
    ['TBP', 'PBP', 'FT 01', 'FT 05', 'PT 03', 'PT 07']
  );
});
