import test from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeBotAttempt, parseCaddieCommandLine, parseCaddieMessage } from './zalo.parser';

const REF = '2026-12-22';

test('parseCaddieCommandLine parses hd & tracuu with required caddieNumber and does not treat dk as a special command', () => {
  assert.deepEqual(parseCaddieCommandLine('hd', { refYMD: REF }), { kind: 'HELP', command: 'hd' });

  assert.equal(parseCaddieCommandLine('dk 03 Trần Thị Hồng Nhung', { refYMD: REF }).kind, 'NOT_A_COMMAND');

  assert.equal(parseCaddieCommandLine('tracuu', { refYMD: REF }).kind, 'INVALID_SYNTAX');
  assert.deepEqual(parseCaddieCommandLine('tracuu 246', { refYMD: REF }), {
    kind: 'LOOKUP',
    command: 'tracuu',
    caddieNumber: '246',
  });
  assert.deepEqual(parseCaddieCommandLine('tracuu #3', { refYMD: REF }), {
    kind: 'LOOKUP',
    command: 'tracuu',
    caddieNumber: '03',
  });
});

test('parseCaddieCommandLine handles natural variants, short codes, dot dates, and standalone @bot lines', () => {
  assert.deepEqual(parseCaddieCommandLine('03 np 28/12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'np',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: '03',
    dates: ['2026-12-28'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('03 - xnp 28.12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: '03',
    dates: ['2026-12-28'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('caddie 03 xnp ngày 28/12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: '03',
    dates: ['2026-12-28'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('12 nt 28.12-29.12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'nt',
    shiftCode: 'NT',
    isHalfDay: false,
    caddieNumber: '12',
    dates: ['2026-12-28', '2026-12-29'],
    reason: null,
  });

  const multiWithTagLine = parseCaddieMessage(
    '@Bot quản lý lịch nghỉ\n03 xnp 28/12\n12 nt 29/12',
    { refYMD: REF, botNames: ['Bot quản lý lịch nghỉ'] }
  );
  assert.equal(multiWithTagLine.length, 2);

  assert.equal(looksLikeBotAttempt('@Bot quản lý lịch nghỉ xin phép', ['Bot quản lý lịch nghỉ']), true);
  assert.equal(looksLikeBotAttempt('03 nghỉ phép ngày mai', ['Bot quản lý lịch nghỉ']), true);
  assert.equal(looksLikeBotAttempt('caddie 12 xin nghỉ', ['Bot quản lý lịch nghỉ']), true);
  assert.equal(looksLikeBotAttempt('chào cả nhà sáng nay trời đẹp', ['Bot quản lý lịch nghỉ']), false);
  assert.equal(looksLikeBotAttempt('03 đang ở hố 5', ['Bot quản lý lịch nghỉ']), false);
});

test('parseCaddieCommandLine requires caddieNumber for leave, cancel, and amend commands', () => {
  for (const msg of [
    'xnt 25/12',
    'xnp 25/12 lý do',
    'huy xnp 25/12',
    'dc xnp 25/12 sang 27/12',
  ]) {
    const res = parseCaddieCommandLine(msg, { refYMD: REF });
    assert.equal(res.kind, 'INVALID_SYNTAX', `Expected INVALID_SYNTAX for: ${msg}`);
    if (res.kind === 'INVALID_SYNTAX') {
      assert.match(res.message, /Mã Caddie/i);
    }
  }
});

test('parseCaddieCommandLine parses leave commands including half-day, ranges, multi-dates, and year rollover', () => {
  assert.deepEqual(parseCaddieCommandLine('xnt 3 25/12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnt',
    shiftCode: 'NT',
    isHalfDay: false,
    caddieNumber: '03',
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

  assert.deepEqual(parseCaddieCommandLine('xnp #137 25/12-27/12 về quê', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: '137',
    dates: ['2026-12-25', '2026-12-26', '2026-12-27'],
    reason: 'về quê',
  });

  assert.deepEqual(
    parseCaddieCommandLine('@BotCaddie xnp 03 25/12, 27/12 nghỉ phép', {
      refYMD: REF,
      botNames: ['BotCaddie'],
    }),
    {
      kind: 'LEAVE',
      command: 'xnp',
      shiftCode: 'NP',
      isHalfDay: false,
      caddieNumber: '03',
      dates: ['2026-12-25', '2026-12-27'],
      reason: 'nghỉ phép',
    }
  );
});

test('parseCaddieCommandLine parses huy, dc, multi-line manager messages, and ignores chat', () => {
  assert.deepEqual(parseCaddieCommandLine('huy xnp 05 25/12', { refYMD: REF }), {
    kind: 'CANCEL',
    command: 'huy',
    shiftCode: 'NP',
    caddieNumber: '05',
    dates: ['2026-12-25'],
  });
  assert.deepEqual(parseCaddieCommandLine('dc xnp 05 25/12 sang 28/12', { refYMD: REF }), {
    kind: 'AMEND',
    command: 'dc',
    shiftCode: 'NP',
    caddieNumber: '05',
    oldDate: '2026-12-25',
    newDate: '2026-12-28',
  });
  assert.deepEqual(parseCaddieCommandLine('chào cả nhà sáng nay trời đẹp', { refYMD: REF }), {
    kind: 'NOT_A_COMMAND',
  });

  const multi = parseCaddieMessage('xnt 03 25/12\nxnp 05 26/12 bận việc\ntin nhắn thường', {
    refYMD: REF,
  });
  assert.equal(multi.length, 2);
});

test('parseCaddieCommandLine handles trailing/leading multi-word bot mentions, zero-width chars, and custom aliases', () => {
  assert.deepEqual(
    parseCaddieCommandLine('hd @Bot quản lý lịch nghỉ', {
      refYMD: REF,
      botNames: ['Bot quản lý lịch nghỉ'],
    }),
    { kind: 'HELP', command: 'hd' }
  );

  assert.deepEqual(
    parseCaddieCommandLine('\u200B@Bot quản lý lịch nghỉ\u00A0hd', {
      refYMD: REF,
      botNames: ['Bot quản lý lịch nghỉ'],
    }),
    { kind: 'HELP', command: 'hd' }
  );

  const customAliases = {
    NP: ['phep', 'xnp'],
    CANCEL: ['bo'],
  };
  assert.deepEqual(
    parseCaddieCommandLine('phep 03 25/12 nghỉ việc nhà', {
      refYMD: REF,
      commandAliases: customAliases,
    }),
    {
      kind: 'LEAVE',
      command: 'phep',
      shiftCode: 'NP',
      isHalfDay: false,
      caddieNumber: '03',
      dates: ['2026-12-25'],
      reason: 'nghỉ việc nhà',
    }
  );
  assert.deepEqual(
    parseCaddieCommandLine('bo phep 03 25/12', {
      refYMD: REF,
      commandAliases: customAliases,
    }),
    {
      kind: 'CANCEL',
      command: 'bo',
      shiftCode: 'NP',
      caddieNumber: '03',
      dates: ['2026-12-25'],
    }
  );
});

test('parseCaddieCommandLine supports new caddie-first syntax without reason', () => {
  assert.deepEqual(parseCaddieCommandLine('03 xnp 24/12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: '03',
    dates: ['2026-12-24'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('3 xnt 24/12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnt',
    shiftCode: 'NT',
    isHalfDay: false,
    caddieNumber: '03',
    dates: ['2026-12-24'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('03 xnp 24/12 0,5', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: '1/2P',
    isHalfDay: true,
    caddieNumber: '03',
    dates: ['2026-12-24'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('03 xnp 24/12-26/12', { refYMD: REF }), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: '03',
    dates: ['2026-12-24', '2026-12-25', '2026-12-26'],
    reason: null,
  });

  assert.deepEqual(parseCaddieCommandLine('03 huy xnp 24/12', { refYMD: REF }), {
    kind: 'CANCEL',
    command: 'huy',
    shiftCode: 'NP',
    caddieNumber: '03',
    dates: ['2026-12-24'],
  });

  assert.deepEqual(parseCaddieCommandLine('03 huy 24/12', { refYMD: REF }), {
    kind: 'CANCEL',
    command: 'huy',
    shiftCode: 'ANY',
    caddieNumber: '03',
    dates: ['2026-12-24'],
  });

  assert.deepEqual(parseCaddieCommandLine('03 dc xnp 24/12 sang 27/12', { refYMD: REF }), {
    kind: 'AMEND',
    command: 'dc',
    shiftCode: 'NP',
    caddieNumber: '03',
    oldDate: '2026-12-24',
    newDate: '2026-12-27',
  });

  assert.deepEqual(parseCaddieCommandLine('03 tracuu', { refYMD: REF }), {
    kind: 'LOOKUP',
    command: 'tracuu',
    caddieNumber: '03',
  });

  const multiNew = parseCaddieMessage('03 xnp 24/12\n12 xnt 24/12\n45 xnbt 25/12', {
    refYMD: REF,
  });
  assert.equal(multiNew.length, 3);
});

test('parseCaddieMessage matches bot mention identically in Unicode NFC and NFD (iOS/macOS)', () => {
  const nfc = '@Bot quản lý lịch nghỉ 214 xnp 3/1'.normalize('NFC');
  const nfd = '@Bot quản lý lịch nghỉ 214 xnp 3/1'.normalize('NFD');
  const expected = [
    {
      kind: 'LEAVE',
      command: 'xnp',
      shiftCode: 'NP',
      isHalfDay: false,
      caddieNumber: '214',
      dates: ['2027-01-03'],
      reason: null,
    },
  ];
  assert.deepEqual(
    parseCaddieMessage(nfc, { refYMD: '2026-12-28', botNames: ['Bot quản lý lịch nghỉ'] }),
    expected
  );
  assert.deepEqual(
    parseCaddieMessage(nfd, { refYMD: '2026-12-28', botNames: ['Bot quản lý lịch nghỉ'] }),
    expected
  );
});

test('parseCaddieMessage handles trailing punctuation on dates and multiple commands on the same line', () => {
  const opts = { refYMD: '2027-01-01', botNames: ['Bot quản lý lịch nghỉ'] };

  // Exact incident message from Nga on 01/01/2027
  assert.deepEqual(
    parseCaddieMessage('@Bot quản lý lịch nghỉ 103 xnp 3/1. xnt 5/1.\n44 xnt 5/1.', opts),
    [
      {
        kind: 'LEAVE',
        command: 'xnp',
        shiftCode: 'NP',
        isHalfDay: false,
        caddieNumber: '103',
        dates: ['2027-01-03'],
        reason: null,
      },
      {
        kind: 'LEAVE',
        command: 'xnt',
        shiftCode: 'NT',
        isHalfDay: false,
        caddieNumber: '103',
        dates: ['2027-01-05'],
        reason: null,
      },
      {
        kind: 'LEAVE',
        command: 'xnt',
        shiftCode: 'NT',
        isHalfDay: false,
        caddieNumber: '44',
        dates: ['2027-01-05'],
        reason: null,
      },
    ]
  );

  // Trailing punctuation variants and missing space after dot
  assert.deepEqual(parseCaddieMessage('103 xnp 3/1.xnt 5/1.', opts), [
    {
      kind: 'LEAVE',
      command: 'xnp',
      shiftCode: 'NP',
      isHalfDay: false,
      caddieNumber: '103',
      dates: ['2027-01-03'],
      reason: null,
    },
    {
      kind: 'LEAVE',
      command: 'xnt',
      shiftCode: 'NT',
      isHalfDay: false,
      caddieNumber: '103',
      dates: ['2027-01-05'],
      reason: null,
    },
  ]);

  // Different caddies on same line, semicolon, half-day with dot, dot-date with trailing dot
  assert.deepEqual(parseCaddieMessage('103 xnp 3.1. 0,5. 44 xnt 5/1;', opts), [
    {
      kind: 'LEAVE',
      command: 'xnp',
      shiftCode: '1/2P',
      isHalfDay: true,
      caddieNumber: '103',
      dates: ['2027-01-03'],
      reason: null,
    },
    {
      kind: 'LEAVE',
      command: 'xnt',
      shiftCode: 'NT',
      isHalfDay: false,
      caddieNumber: '44',
      dates: ['2027-01-05'],
      reason: null,
    },
  ]);

  // Reason before chained command should be preserved cleanly without trailing punctuation
  assert.deepEqual(parseCaddieMessage('103 xnp 3/1, 4/1 việc riêng. xnt 5/1.', opts), [
    {
      kind: 'LEAVE',
      command: 'xnp',
      shiftCode: 'NP',
      isHalfDay: false,
      caddieNumber: '103',
      dates: ['2027-01-03', '2027-01-04'],
      reason: 'việc riêng',
    },
    {
      kind: 'LEAVE',
      command: 'xnt',
      shiftCode: 'NT',
      isHalfDay: false,
      caddieNumber: '103',
      dates: ['2027-01-05'],
      reason: null,
    },
  ]);

  // Singular parseCaddieCommandLine should not pollute reason with next command
  assert.deepEqual(parseCaddieCommandLine('103 xnp 3/1. xnt 5/1.', opts), {
    kind: 'LEAVE',
    command: 'xnp',
    shiftCode: 'NP',
    isHalfDay: false,
    caddieNumber: '103',
    dates: ['2027-01-03'],
    reason: null,
  });

  // Trailing punctuation on CANCEL and AMEND
  assert.deepEqual(parseCaddieCommandLine('03 huy 24/12.', { refYMD: REF }), {
    kind: 'CANCEL',
    command: 'huy',
    shiftCode: 'ANY',
    caddieNumber: '03',
    dates: ['2026-12-24'],
  });
  assert.deepEqual(parseCaddieCommandLine('03 dc xnp 24/12 sang 27/12.', { refYMD: REF }), {
    kind: 'AMEND',
    command: 'dc',
    shiftCode: 'NP',
    caddieNumber: '03',
    oldDate: '2026-12-24',
    newDate: '2026-12-27',
  });
  assert.deepEqual(parseCaddieMessage('03 huy 24/12. xnt 25/12.', { refYMD: REF }), [
    {
      kind: 'CANCEL',
      command: 'huy',
      shiftCode: 'ANY',
      caddieNumber: '03',
      dates: ['2026-12-24'],
    },
    {
      kind: 'LEAVE',
      command: 'xnt',
      shiftCode: 'NT',
      isHalfDay: false,
      caddieNumber: '03',
      dates: ['2026-12-25'],
      reason: null,
    },
  ]);
  assert.deepEqual(parseCaddieMessage('xnp 103 3/1. xnt 44 5/1.', opts), [
    {
      kind: 'LEAVE',
      command: 'xnp',
      shiftCode: 'NP',
      isHalfDay: false,
      caddieNumber: '103',
      dates: ['2027-01-03'],
      reason: null,
    },
    {
      kind: 'LEAVE',
      command: 'xnt',
      shiftCode: 'NT',
      isHalfDay: false,
      caddieNumber: '44',
      dates: ['2027-01-05'],
      reason: null,
    },
  ]);
});
