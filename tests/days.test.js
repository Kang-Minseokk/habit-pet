import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, addDays, diffDays, formatDayKo } from '../js/days.js';

test('새벽 4시 전은 전날, 4시부터 새 날', () => {
  assert.equal(dayKey(new Date(2026, 11, 23, 3, 59, 59)), '2026-12-22');
  assert.equal(dayKey(new Date(2026, 11, 23, 4, 0, 0)), '2026-12-23');
  assert.equal(dayKey(new Date(2026, 11, 23, 23, 59)), '2026-12-23');
  assert.equal(dayKey(new Date(2027, 0, 1, 2, 0)), '2026-12-31'); // 해 넘김
  assert.equal(dayKey(new Date(2026, 2, 1, 1, 0)), '2026-02-28'); // 달 넘김
});

test('날짜 더하기와 차이', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(diffDays('2026-12-20', '2026-12-23'), 3);
  assert.equal(diffDays('2026-12-23', '2026-12-20'), -3);
  assert.equal(formatDayKo('2026-12-23'), '12월 23일 (수)');
});
