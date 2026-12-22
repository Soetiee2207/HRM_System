import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCaddieCommandLine, parseCaddieMessage } from './zalo.parser';

const REF = '2026-12-22';

test('parseCaddieCommandLine parses dk, hd, tracuu accurately including 1-3 digit caddie codes', () => {
  assert.deepEqual(parseCaddieCommandLine('hd', { refYMD: REF }), { kind: 'HELP', command: 'hd' });
  assert.deepEqual(parseCaddieCommandLine('dk 3 Trần Thị Hồng Nhung', { refYMD: REF }), {
    kind: 'REGISTER',
    command: 'dk',
    caddieNumber: '03',
    fullName: 'Trần Thị Hồng Nhung',
  });
  assert.deepEqual(parseCaddieCommandLine('dk #03 Trần Thị Hồng Nhung', { refYMD: REF }), {
    kind: 'REGISTER',
    command: 'dk',
    caddieNumber: '03',
    fullName: 'Trần Thị Hồng Nhung',
  });
  assert.deepEqual(parseCaddieCommandLine('dk 137 Lê Thị Linh', { refYMD: REF }), {
    kind: 'REGISTER',
    command: 'dk',
    caddieNumber: '137',
    fullName: 'Lê Thị Linh',
  });
  assert.deepEqual(parseCaddieCommandLine('dk 5 Nguyễn Thị Lan', { refYMD: REF }), {
    kind: 'REGISTER',
    command: 'dk',
    caddieNumber: '05',
    fullName: 'Nguyễn Thị Lan',
  });
  assert.deepEqual(parseCaddieCommandLine('tracuu', { refYMD: REF }), {
    kind: 'LOOKUP',
    command: 'tracuu',
    caddieNumber: null,
  });
  assert.deepEqual(parseCaddieCommandLine('tracuu 246', { refYMD: REF }), {
    kind: 'LOOKUP',
    command: 'tracuu',
    caddieNumber: '246',
  });
});

test('parseCaddieCommandLine parses leave commands including half-day, ranges, multi-dates, and year rollover', () => {
  assert.deepEqual(parseCaddieCommandLine('xnt 25/12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnt',
    shiftCode: 'NT',
    isHalfDay: false,
    caddieNumber: null,
    dates: ['2026-12-25'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('xnp 05 10/01 0,5 việc gia đình', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: '1/2P',
    isHalfDay: true,
    caddieNumber: '05',
    dates: ['2027-01-10'],
    reason: 'việc gia đình',
  });

  assert.deepEqual(parseCaddieCommandLine('xnp 25/12-27/12 về quê', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: null,
    dates: ['2026-12-25', '2026-12-26', '2026-12-27'],
    reason: 'về quê',
  });

  assert.deepEqual(parseCaddieCommandLine('@BotCaddie xnp 25/12, 27/12 nghỉ phép', { refYMD: REF, botNames: ['BotCaddie'] }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: null,
    dates: ['2026-12-25', '2026-12-27'],
    reason: 'nghỉ phép',
  });
});

test('parseCaddieCommandLine parses huy, dc, multi-line messages, and ignores chat', () => {
  assert.deepEqual(parseCaddieCommandLine('huy xnp 05 25/12', { refYMD: REF }), {
    kind: 'CANCEL',
    command: 'huy',
    shiftCode: 'NP',
    caddieNumber: '05',
    dates: ['2026-12-25'],
  });
  assert.deepEqual(parseCaddieCommandLine('dc xnp 25/12 sang 28/12', { refYMD: REF }), {
    kind: 'AMEND',
    command: 'dc',
    shiftCode: 'NP',
    caddieNumber: null,
    oldDate: '2026-12-25',
    newDate: '2026-12-28',
  });
  assert.deepEqual(parseCaddieCommandLine('chào cả nhà sáng nay trời đẹp', { refYMD: REF }), {
    kind: 'NOT_A_COMMAND',
  });

  const multi = parseCaddieMessage('xnt 25/12\nxnp 26/12 bận việc\ntin nhắn thường', { refYMD: REF });
  assert.equal(multi.length, 2);
});
