import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ZALO_REPLY_TEMPLATES,
  mergeReplyTemplates,
  renderReplyTemplate,
  ZALO_COMMAND_GUIDE,
  ZALO_TEMPLATE_KEYS,
} from './zalo.templates';

test('all default reply templates reference Phòng Hành chính - Nhân sự (HCNS)', () => {
  for (const key of ZALO_TEMPLATE_KEYS) {
    const tpl = DEFAULT_ZALO_REPLY_TEMPLATES[key];
    assert.match(
      tpl,
      /PHÒNG HÀNH CHÍNH - NHÂN SỰ \(HCNS\)/i,
      `Template ${key} should clearly state Phòng Hành chính - Nhân sự (HCNS)`
    );
  }
});

test('leave and status templates include complete cross-check fields and processing status', () => {
  for (const key of ['LEAVE_AUTO_APPROVED', 'LEAVE_PENDING'] as const) {
    const tpl = DEFAULT_ZALO_REPLY_TEMPLATES[key];
    assert.match(tpl, /GHI NHẬN/i);
    assert.match(tpl, /ĐANG XỬ LÝ/i);
    assert.match(tpl, /\{\{caddieNumber\}\}/);
    assert.match(tpl, /\{\{employeeCode\}\}/);
    assert.match(tpl, /\{\{fullName\}\}/);
    assert.match(tpl, /\{\{departmentCode\}\}/);
    assert.match(tpl, /\{\{leaveLabel\}\}/);
    assert.match(tpl, /\{\{dates\}\}/);
    assert.match(tpl, /\{\{recordedAt\}\}/);
  }
  assert.ok(ZALO_COMMAND_GUIDE.length >= 15);
  for (const item of ZALO_COMMAND_GUIDE) {
    assert.ok(item.syntax.trim().length > 0);
    assert.ok(item.example.trim().length > 0);
  }
});

test('mergeReplyTemplates overrides valid keys and ignores blank/unknown entries', () => {
  const merged = mergeReplyTemplates({
    REGISTER: 'Phòng HCNS đã nhận #{{caddieNumber}}',
    CANCEL: '   ',
    UNKNOWN_KEY: 'ignored',
  });
  assert.equal(merged.REGISTER, 'Phòng HCNS đã nhận #{{caddieNumber}}');
  assert.equal(merged.CANCEL, DEFAULT_ZALO_REPLY_TEMPLATES.CANCEL);
  assert.equal('UNKNOWN_KEY' in merged, false);
});

test('renderReplyTemplate replaces variables and drops standalone empty optional lines', () => {
  const out = renderReplyTemplate(DEFAULT_ZALO_REPLY_TEMPLATES.LEAVE_PENDING, {
    status: 'Đang chờ Phòng Hành chính - Nhân sự duyệt',
    caddieNumber: '03',
    employeeCode: '9069',
    fullName: 'Trần Thị Hồng Nhung',
    departmentCode: 'BP.Caddie',
    leaveLabel: 'Nghỉ phép năm',
    shiftCode: 'NP',
    command: 'xnp',
    dates: '25/12/2026',
    firstDate: '25/12',
    daysCount: '1 ngày',
    reasonLine: '',
    refCodeLine: '• Mã tham chiếu: #A1B2C3',
    zaloDisplayName: 'Hồng Nhung',
    recordedAt: '22/12/2026 16:25',
    balanceLine: '',
    warningLine: '',
    simSuffix: '',
  });
  assert.ok(out.includes('#03 — Trần Thị Hồng Nhung'));
  assert.ok(out.includes('9069'));
  assert.ok(out.includes('BP.Caddie'));
  assert.ok(out.includes('• Mã tham chiếu: #A1B2C3'));
  assert.ok(!out.includes('{{'));
  assert.ok(!out.includes('• Số lượng: 1 ngày\n\n• Mã tham chiếu'));
});
