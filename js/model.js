// 저장 데이터와 기록 규칙 (순수 함수, 상태는 바꾸지 않고 새 객체를 돌려준다).
//
// 저장하는 것: 원본 기록, 펫 시드, 펫 경계, 도감(완성 당시 외형 수치 포함).
// 점수와 외형은 저장하지 않고 항상 기록에서 계산한다.
//
// state = {
//   v: 1,
//   seq: 마지막으로 쓴 기록 번호,
//   names: { exercise: '운동', ... }      // 습관은 고정 ID, 이름은 표시용
//   records: [{ d: 날짜, h: 습관ID, s: 기록 번호, at: 누른 날 }],
//   pet: { seed, fromSeq, startDay },     // 지금 펫: s > fromSeq 인 기록을 먹고 자란다
//   collection: [{ seed, fromSeq, toSeq, startDay, endDay, appearance }],
// }

import { addDays, diffDays, isDayKey } from './days.js';
import { HABIT_IDS, COMPLETE_SCORE, computeAppearance, summarize } from './growth.js';

export const HABITS = [
  { id: 'exercise', name: '운동', emoji: '🏃', reaction: 'jump' },
  { id: 'study', name: '공부', emoji: '📚', reaction: 'sparkle' },
  { id: 'wake', name: '일찍 일어나기', emoji: '🌅', reaction: 'eat' },
];
export const DEFAULT_NAMES = Object.fromEntries(HABITS.map((h) => [h.id, h.name]));
export const NAME_MAX = 20;

export function createState(seed, today) {
  return {
    v: 1,
    seq: 0,
    names: { ...DEFAULT_NAMES },
    records: [],
    pet: { seed: seed >>> 0, fromSeq: 0, startDay: today },
    collection: [],
  };
}

/** 지금 펫(또는 도감의 펫)에 쓰인 기록 */
export function petRecords(state, pet = state.pet) {
  return state.records.filter((r) => r.s > pet.fromSeq && (pet.toSeq == null || r.s <= pet.toSeq));
}

export function findRecord(state, day, habitId) {
  return state.records.find((r) => r.d === day && r.h === habitId) ?? null;
}

/** 이 날짜·습관을 지금 누를 수 있는지 */
export function editability(state, day, habitId, today) {
  if (!HABIT_IDS.includes(habitId)) return { ok: false, reason: '알 수 없는 습관이에요' };
  const rec = findRecord(state, day, habitId);
  if (rec) {
    if (rec.s <= state.pet.fromSeq) return { ok: false, reason: '다 자란 펫에게 이미 전해진 기록이에요' };
    if (rec.at !== today) return { ok: false, reason: '오늘 누른 기록만 취소할 수 있어요' };
    return { ok: true, action: 'remove' };
  }
  const back = diffDays(day, today);
  if (back < 0) return { ok: false, reason: '아직 오지 않은 날이에요' };
  if (back > 1) return { ok: false, reason: '어제 기록까지만 추가할 수 있어요' };
  return { ok: true, action: 'add' };
}

export function toggleRecord(state, day, habitId, today) {
  const e = editability(state, day, habitId, today);
  if (!e.ok) return e;
  if (e.action === 'add') {
    const s = state.seq + 1;
    return {
      ok: true,
      action: 'add',
      state: { ...state, seq: s, records: [...state.records, { d: day, h: habitId, s, at: today }] },
    };
  }
  return {
    ok: true,
    action: 'remove',
    state: { ...state, records: state.records.filter((r) => !(r.d === day && r.h === habitId)) },
  };
}

/**
 * 60점이 되면 펫을 완성 처리: 완성 당시 외형을 도감에 저장하고 새 알을 시작한다.
 * 넘친 기록(디버그 채우기 등)은 다음 펫으로 넘어간다.
 */
export function settle(state, makeSeed) {
  let st = state;
  const completed = [];
  for (;;) {
    const recs = petRecords(st).sort((a, b) => a.s - b.s);
    if (recs.length < COMPLETE_SCORE) break;
    const used = recs.slice(0, COMPLETE_SCORE);
    const last = used[used.length - 1];
    const done = {
      seed: st.pet.seed,
      fromSeq: st.pet.fromSeq,
      toSeq: last.s,
      startDay: st.pet.startDay,
      endDay: last.at,
      name: null,
      appearance: computeAppearance(used, st.pet.seed),
      stats: petStats(used),
    };
    completed.push(done);
    st = {
      ...st,
      collection: [...st.collection, done],
      pet: { seed: makeSeed() >>> 0, fromSeq: last.s, startDay: last.at },
    };
  }
  return { state: st, completed };
}

/** 성장 기록 카드용 통계 (완성 당시 값으로 도감에 함께 저장) */
export function petStats(records) {
  const sum = summarize(records);
  const days = [...new Set(records.map((r) => r.d))].sort();
  return {
    counts: sum.counts,
    score: sum.score,
    activeDays: sum.activeDays,
    longestRun: sum.longestRun,
    patterns: sum.patterns,
    stars: sum.stars,
    firstDay: days[0] ?? null,
    lastDay: days[days.length - 1] ?? null,
  };
}

export function namePet(state, index, name) {
  const clean = String(name ?? '').trim().slice(0, NAME_MAX);
  if (!state.collection[index] || !clean) return state;
  const collection = state.collection.slice();
  collection[index] = { ...collection[index], name: clean };
  return { ...state, collection };
}

/** 지금 이어지고 있는 연속 일수 (오늘이나 어제 기록이 있어야 이어진 것으로 본다) */
export function currentStreak(state, today) {
  const sum = summarize(state.records);
  if (!sum.lastDay) return 0;
  return diffDays(sum.lastDay, today) <= 1 ? sum.lastRun : 0;
}

export function renameHabit(state, habitId, name) {
  const clean = String(name ?? '').trim().slice(0, NAME_MAX);
  if (!HABIT_IDS.includes(habitId) || !clean) return state;
  return { ...state, names: { ...state.names, [habitId]: clean } };
}

/** 개발용: startDay부터 n일 동안 pick(i)가 고른 습관을 기록 */
export function fillDays(state, startDay, n, pick) {
  let st = state;
  for (let i = 0; i < n; i++) {
    const d = addDays(startDay, i);
    for (const h of pick(i)) {
      if (findRecord(st, d, h)) continue;
      const s = st.seq + 1;
      st = { ...st, seq: s, records: [...st.records, { d, h, s, at: d }] };
    }
  }
  return st;
}

/** 저장소·가져오기 파일에서 읽은 값을 검사해 올바른 상태로 만든다. 못 쓰면 null. */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
  if (!raw.pet || !Number.isFinite(raw.pet.seed)) return null;

  const names = { ...DEFAULT_NAMES };
  for (const id of HABIT_IDS) {
    const n = raw.names?.[id];
    if (typeof n === 'string' && n.trim()) names[id] = n.trim().slice(0, NAME_MAX);
  }

  const seen = new Set();
  const records = [];
  for (const r of Array.isArray(raw.records) ? raw.records : []) {
    if (!r || !isDayKey(r.d) || !HABIT_IDS.includes(r.h) || !Number.isInteger(r.s) || r.s <= 0) continue;
    const k = `${r.d}|${r.h}`;
    if (seen.has(k)) continue;
    seen.add(k);
    records.push({ d: r.d, h: r.h, s: r.s, at: isDayKey(r.at) ? r.at : r.d });
  }
  records.sort((a, b) => a.s - b.s);
  const maxS = records.reduce((m, r) => Math.max(m, r.s), 0);

  const collection = (Array.isArray(raw.collection) ? raw.collection : [])
    .filter((p) => p && Number.isFinite(p.seed) && p.appearance && typeof p.appearance === 'object')
    .map((p) => ({
      seed: p.seed >>> 0,
      fromSeq: Number.isInteger(p.fromSeq) ? p.fromSeq : 0,
      toSeq: Number.isInteger(p.toSeq) ? p.toSeq : 0,
      startDay: isDayKey(p.startDay) ? p.startDay : null,
      endDay: isDayKey(p.endDay) ? p.endDay : null,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, NAME_MAX) : null,
      appearance: p.appearance,
      stats: p.stats && typeof p.stats === 'object' ? p.stats : null,
    }));

  return {
    v: 1,
    seq: Math.max(Number.isInteger(raw.seq) ? raw.seq : 0, maxS),
    names,
    records,
    pet: {
      seed: raw.pet.seed >>> 0,
      fromSeq: Number.isInteger(raw.pet.fromSeq) ? raw.pet.fromSeq : 0,
      startDay: isDayKey(raw.pet.startDay) ? raw.pet.startDay : null,
    },
    collection,
  };
}
