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

test('BP.Caddie places Trưởng bộ phận -> PBP -> Full-time -> Part-time sorted by employeeCode ASC', () => {
  const caddies: SortableEmployee[] = [
    { employeeCode: '9070', caddieNumber: '07', fullName: 'PT 9070', position: 'Caddie (Part-time)', sortOrder: 1 },
    { employeeCode: '9068', caddieNumber: '01', fullName: 'FT 9068', position: 'Caddie (Full-time)', sortOrder: 2 },
    { employeeCode: '9005', caddieNumber: '05', fullName: 'FT 9005', position: 'Caddie (Full-time)', sortOrder: 3 },
    { employeeCode: '9002', caddieNumber: null, fullName: 'PBP', position: 'PBP', sortOrder: 99 },
    { employeeCode: '9004', caddieNumber: '02', fullName: 'FT 9004', position: 'Caddie (Full-time)', sortOrder: 10 },
    { employeeCode: '9069', caddieNumber: '03', fullName: 'PT 9069', position: 'Caddie (Part-time)', sortOrder: 0 },
    { employeeCode: '9001', caddieNumber: null, fullName: 'TBP', position: 'Trưởng bộ phận', sortOrder: 100 },
  ];
  const sorted = sortEmployeesByPosition(caddies);
  assert.deepEqual(
    sorted.map((e) => e.fullName),
    ['TBP', 'PBP', 'FT 9004', 'FT 9005', 'FT 9068', 'PT 9069', 'PT 9070']
  );
});

test('Same position/group ignores stale sortOrder and sorts by employeeCode ascending (natural numeric)', () => {
  const staff: SortableEmployee[] = [
    { employeeCode: '11025', fullName: 'NV 11025', position: 'Nhân viên Tổ CK-XĐ', sortOrder: 2 },
    { employeeCode: 'HRL006', fullName: 'NV HRL006', position: 'Nhân viên Tổ CK-XĐ', sortOrder: 1 },
    { employeeCode: '2015', fullName: 'NV 2015', position: 'Nhân viên Tổ CK-XĐ', sortOrder: 99 },
    { employeeCode: '11017', fullName: 'NV 11017', position: 'Nhân viên Tổ CK-XĐ', sortOrder: 50 },
    { employeeCode: '11001', fullName: 'TBP', position: 'TBP', sortOrder: 80 },
    { employeeCode: '11002', fullName: 'PBP', position: 'PBP', sortOrder: 70 },
    { employeeCode: '11016', fullName: 'TP CK', position: 'TP. Tổ CK-XĐ', sortOrder: 60 },
    { employeeCode: '11015', fullName: 'TT CK', position: 'TT. Tổ CK-XĐ', sortOrder: 55 },
  ];
  const sorted = sortEmployeesByPosition(staff);
  assert.deepEqual(
    sorted.map((e) => e.employeeCode),
    ['11001', '11002', '11015', '11016', '2015', '11017', '11025', 'HRL006']
  );
});

test('BP.Điều hành follows its exact custom employee order', () => {
  const ops: SortableEmployee[] = [
    { employeeCode: '10004', fullName: 'Nguyễn Minh Phú', position: 'Starter' },
    { employeeCode: '10008', fullName: 'Nguyễn Quốc Việt', position: 'Starter' },
    { employeeCode: '10005', fullName: 'Lê Văn Đức', position: 'Marshall' },
    { employeeCode: '10006', fullName: 'Hà Mạnh Cường', position: 'Trưởng ca' },
    { employeeCode: '10009', fullName: 'Nguyễn Văn Chung', position: 'Marshall' },
    { employeeCode: '10010', fullName: 'Phạm Văn Định', position: 'Marshall' },
    { employeeCode: '10003', fullName: 'Phạm Văn Quyền', position: 'Starter' },
    { employeeCode: '10002', fullName: 'Nguyễn Văn Dũng', position: 'Trưởng ca' },
    { employeeCode: '10007', fullName: 'Phùng Vũ Thanh', position: 'Starter' },
    { employeeCode: '10001', fullName: 'Hà Anh Tuấn', position: 'TBP' },
  ];
  const sorted = sortEmployeesByPosition(ops, 'BP.Điều hành');
  assert.deepEqual(
    sorted.map((e) => e.employeeCode),
    ['10001', '10002', '10003', '10010', '10009', '10006', '10005', '10007', '10008', '10004']
  );
});

test('BP.Bảo trì follows its exact custom employee order', () => {
  const expected = [
    '11001', '11003', '11004', '11005', '11006', '11007', '11008',
    '11009', '11010', '11011', '11012', '11013', '11014',
    '11015', '11016', '11017', '11018', '11019', '11025',
    '11020', '11021', '11022', '11024', '11026', '11027', '2015',
  ];
  const reversed: SortableEmployee[] = [...expected].reverse().map((code) => ({
    employeeCode: code,
    fullName: `NV ${code}`,
    position: 'Nhân viên',
  }));
  const sorted = sortEmployeesByPosition(reversed, 'BP.Bảo trì');
  assert.deepEqual(
    sorted.map((e) => e.employeeCode),
    expected
  );
});
