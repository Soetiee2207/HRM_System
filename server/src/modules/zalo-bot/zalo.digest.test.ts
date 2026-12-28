import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyDigestMessage } from './zalo.digest';

test('buildDailyDigestMessage formats concise numbered daily summary for 18:00 confirmation', () => {
  const text = buildDailyDigestMessage({
    lines: [
      'Nguyễn Văn A - #03 - Nghỉ phép năm (NP) - 29/12/2026',
      'Trần Thị B - #15 - Nghỉ tuần (NT) - 30/12/2026',
    ],
    dateYMD: '2026-12-28',
    digestHour: 18,
  });

  assert.match(text, /BP\.HCNS XÁC NHẬN LỊCH NGHỈ — 28\/12\/2026 \(18:00\)/);
  assert.match(text, /1\. Nguyễn Văn A - #03 - Nghỉ phép năm \(NP\) - 29\/12\/2026/);
  assert.match(text, /2\. Trần Thị B - #15 - Nghỉ tuần \(NT\) - 30\/12\/2026/);
  assert.match(text, /Tổng: 2 lượt đã cập nhật lên hệ thống HRM\./);
});
