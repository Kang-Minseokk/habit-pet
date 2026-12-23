import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, toggleRecord, settle, petRecords, normalizeState, renameHabit, fillDays, currentStreak, namePet } from '../js/model.js';
import { computeAppearance } from '../js/growth.js';

const T = '2026-12-23';
const Y = '2026-12-22';
let n = 100;
const seeds = () => n++;

test('기록, 같은 날 취소', () => {
  let st = createState(1, T);
  const a = toggleRecord(st, T, 'exercise', T);
  assert.equal(a.ok, true);
  assert.equal(a.action, 'add');
  st = a.state;
  assert.equal(petRecords(st).length, 1);
  const b = toggleRecord(st, T, 'exercise', T);
  assert.equal(b.action, 'remove');
  assert.equal(petRecords(b.state).length, 0);
});

test('어제까지만 뒤늦게 추가, 그 전과 미래는 안 됨', () => {
  const st = createState(1, T);
  assert.equal(toggleRecord(st, Y, 'study', T).ok, true);
  assert.equal(toggleRecord(st, '2026-12-21', 'study', T).ok, false);
  assert.equal(toggleRecord(st, '2026-12-24', 'study', T).ok, false);
});

test('어제 누른 기록은 오늘 취소할 수 없다 (오늘 누른 것만 취소)', () => {
  let st = createState(1, Y);
  st = toggleRecord(st, Y, 'wake', Y).state;
  const r = toggleRecord(st, Y, 'wake', T);
  assert.equal(r.ok, false);
  // 오늘 뒤늦게 추가한 어제 기록은 오늘 취소 가능
  st = toggleRecord(st, Y, 'study', T).state;
  assert.equal(toggleRecord(st, Y, 'study', T).ok, true);
});

test('60점이 되면 완성 당시 외형을 도감에 저장하고 새 알 시작', () => {
  let st = createState(5, '2026-01-01');
  st = fillDays(st, '2026-01-01', 30, () => ['exercise', 'study', 'wake']); // 90점
  const { state, completed } = settle(st, seeds);
  assert.equal(completed.length, 1);
  assert.equal(state.collection.length, 1);
  const done = state.collection[0];
  assert.equal(done.appearance.score, 60);
  assert.equal(done.appearance.stage, 4);
  assert.equal(done.stats.counts.exercise, 20);
  assert.equal(done.endDay, '2026-01-20');
  assert.equal(petRecords(state).length, 30); // 남은 30점은 새 알에게
  assert.notEqual(state.pet.seed, 5);
  // 도감 외형은 저장된 값이라 기록을 다시 계산하지 않는다
  assert.deepEqual(done.appearance, computeAppearance(petRecords(state, done), 5));
});

test('완성된 펫에 쓰인 기록은 취소할 수 없다', () => {
  let st = createState(5, '2026-01-01');
  st = fillDays(st, '2026-01-01', 20, () => ['exercise', 'study', 'wake']);
  st = settle(st, seeds).state;
  const r = toggleRecord(st, '2026-01-20', 'wake', '2026-01-20');
  assert.equal(r.ok, false);
});

test('습관 이름을 바꿔도 기록과 외형은 그대로', () => {
  let st = createState(9, T);
  st = toggleRecord(st, T, 'exercise', T).state;
  const before = computeAppearance(petRecords(st), 9);
  st = renameHabit(st, 'exercise', '필라테스');
  assert.equal(st.names.exercise, '필라테스');
  assert.equal(petRecords(st)[0].h, 'exercise');
  assert.deepEqual(computeAppearance(petRecords(st), 9), before);
});

test('내보내기 → 가져오기 하면 똑같이 복원', () => {
  let st = createState(77, '2026-01-01');
  st = fillDays(st, '2026-01-01', 25, (i) => (i % 5 === 4 ? [] : ['exercise', 'study', 'wake'].slice(0, 1 + (i % 3))));
  st = settle(st, seeds).state;
  st = renameHabit(st, 'study', '독서');
  if (st.collection.length) st = namePet(st, 0, '보리');
  const back = normalizeState(JSON.parse(JSON.stringify(st)));
  assert.deepEqual(back, st);
});

test('잘못된 파일은 거부, 이상한 기록은 걸러낸다', () => {
  assert.equal(normalizeState(null), null);
  assert.equal(normalizeState({ v: 2 }), null);
  assert.equal(normalizeState({ v: 1, pet: {} }), null);
  const st = normalizeState({ v: 1, pet: { seed: 3 }, records: [{ d: '2026-01-01', h: 'exercise', s: 1 }, { d: 'x', h: 'exercise', s: 2 }, { d: '2026-01-01', h: 'exercise', s: 3 }, { d: '2026-01-02', h: 'nap', s: 4 }] });
  assert.equal(st.records.length, 1);
  assert.equal(st.seq, 1);
});

test('연속 일수는 오늘이나 어제 기록이 있어야 이어진다', () => {
  let st = createState(1, '2026-12-19');
  st = fillDays(st, '2026-12-19', 3, () => ['wake']); // 19~21
  assert.equal(currentStreak(st, '2026-12-22'), 3);
  assert.equal(currentStreak(st, '2026-12-23'), 0);
});
