import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ZALO_REPLY_TEMPLATES,
  mergeReplyTemplates,
  renderReplyTemplate,
  ZALO_COMMAND_GUIDE,
  ZALO_TEMPLATE_KEYS,
} from './zalo.templates';

test('all default reply templates are concise, reference BP.HCNS, and omit REGISTER', () => {
  assert.equal(ZALO_TEMPLATE_KEYS.length, 6);
  assert.equal((ZALO_TEMPLATE_KEYS as string[]).includes('REGISTER'), false);
  for (const key of ZALO_TEMPLATE_KEYS) {
    const tpl = DEFAULT_ZALO_REPLY_TEMPLATES[key];
    assert.match(tpl, /BP\.HCNS/i, `Template ${key} should reference BP.HCNS`);
  }
  assert.match(DEFAULT_ZALO_REPLY_TEMPLATES.LEAVE_AUTO_APPROVED, /^BP\.HCNS xác nhận:/);
  assert.match(DEFAULT_ZALO_REPLY_TEMPLATES.LEAVE_PENDING, /^BP\.HCNS đã tiếp nhận/);
  assert.match(DEFAULT_ZALO_REPLY_TEMPLATES.CANCEL, /^BP\.HCNS xác nhận hủy:/);
  assert.match(DEFAULT_ZALO_REPLY_TEMPLATES.AMEND, /^BP\.HCNS xác nhận đổi ngày:/);
});

test('leave templates keep concise single-line format and command guide uses caddie-first syntax', () => {
  const autoLines = DEFAULT_ZALO_REPLY_TEMPLATES.LEAVE_AUTO_APPROVED.split('\n');
  assert.equal(autoLines.length, 2);
  assert.ok(autoLines[1].includes('{{fullName}}'));
  assert.ok(autoLines[1].includes('{{caddieNumber}}'));
  assert.ok(autoLines[1].includes('{{leaveLabel}}'));
  assert.ok(autoLines[1].includes('{{dates}}'));

  assert.ok(ZALO_COMMAND_GUIDE.length >= 15);
  assert.equal(
    ZALO_COMMAND_GUIDE.some((item) => item.code === 'dk'),
    false
  );
  for (const item of ZALO_COMMAND_GUIDE) {
    assert.ok(item.syntax.trim().length > 0);
    assert.ok(item.example.trim().length > 0);
    if (item.group !== 'Hỗ trợ') {
      assert.match(
        item.syntax,
        /^<mã caddie>/,
        `Command ${item.code} should start with <mã caddie>`
      );
    }
  }
});

test('mergeReplyTemplates overrides valid keys and ignores legacy REGISTER, blank, and unknown entries', () => {
  const merged = mergeReplyTemplates({
    REGISTER: 'legacy register template',
    LOOKUP: 'BP.HCNS tra cứu #{{caddieNumber}}',
    CANCEL: '   ',
    UNKNOWN_KEY: 'ignored',
  });
  assert.equal(merged.LOOKUP, 'BP.HCNS tra cứu #{{caddieNumber}}');
  assert.equal(merged.CANCEL, DEFAULT_ZALO_REPLY_TEMPLATES.CANCEL);
  assert.equal('REGISTER' in merged, false);
  assert.equal('UNKNOWN_KEY' in merged, false);
});

test('renderReplyTemplate formats concise confirmation reply cleanly', () => {
  const out = renderReplyTemplate(DEFAULT_ZALO_REPLY_TEMPLATES.LEAVE_AUTO_APPROVED, {
    caddieNumber: '03',
    fullName: 'Trần Thị Hồng Nhung',
    leaveLabel: 'Nghỉ phép năm',
    shiftCode: 'NP',
    dates: '24/12/2026',
  });
  assert.equal(
    out,
    'BP.HCNS xác nhận:\nTrần Thị Hồng Nhung - #03 - Nghỉ phép năm (NP) - 24/12/2026'
  );
  assert.ok(!out.includes('{{'));
});
