import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAppearance, appearanceFromCounts, seedTraits, EAR_TYPES, TAIL_TYPES, SPECIES_IDS } from '../js/growth.js';
import { COMBOS } from '../js/combos.js';
import { runPrintChecks, toSTL, parseSTL, analyzeMesh } from '../js/print.js';
import { petPlan } from '../js/petshape.js';
import { buildPetMesh } from '../js/petmesh.js';
import { addDays } from '../js/days.js';

const IDS = ['exercise', 'study', 'wake'];
const days = (n, pick) => {
  const r = [];
  for (let i = 0; i < n; i++) for (const h of pick(i)) r.push({ d: addDays('2026-01-01', i), h });
  return r;
};
// 귀 5종 × 꼬리 5종이 모두 나오도록 시드 고르기
const TRAIT_COMBOS = EAR_TYPES.length * TAIL_TYPES.length;
function seedsCoveringTraits() {
  const need = new Map();
  for (let s = 1; s < 30000 && need.size < TRAIT_COMBOS; s++) {
    const t = seedTraits(s);
    const k = `${t.earType}/${t.tailType}`;
    if (!need.has(k)) need.set(k, s);
  }
  return [...need.values()];
}

test('같은 수치면 항상 같은 메시', () => {
  const a = computeAppearance(days(30, (i) => [IDS[i % 3]]), 1234);
  const m1 = buildPetMesh(a);
  const m2 = buildPetMesh(a);
  assert.deepEqual(Array.from(m1.positions), Array.from(m2.positions));
  assert.deepEqual(Array.from(m1.colors), Array.from(m2.colors));
});

test('종 7가지 × 상징 조합: 닫힌 메시, 한 덩어리, 2mm 이상, 평평한 바닥, 자립', () => {
  const combos = ['all', 'ex', 'st-wk', 'ex-st'].map((id) => COMBOS.find((c) => c.id === id));
  const fails = [];
  let k = 0;
  for (const sp of SPECIES_IDS) {
    for (const c of combos) {
      const seed = 1000 + 37 * k++; // 종마다 다른 개체(귀·꼬리·눈 모양)
      const a = appearanceFromCounts(c.counts, seed, { patterns: k % 6, stars: k % 4, traits: { species: sp } });
      const r = runPrintChecks(a, { stride: 2 });
      for (const it of r.items) if (!it.ok) fails.push(`${sp} ${c.id} seed ${seed}: ${it.label} (${it.detail})`);
    }
    // 아기·어린이 단계
    for (const counts of [{ exercise: 2, study: 2, wake: 2 }, { exercise: 10, study: 10, wake: 10 }]) {
      const a = appearanceFromCounts(counts, 500 + k++, { patterns: 1, stars: 1, traits: { species: sp } });
      const r = runPrintChecks(a, { stride: 2 });
      for (const it of r.items) if (!it.ok) fails.push(`${sp} stage ${a.stage}: ${it.label} (${it.detail})`);
    }
  }
  assert.deepEqual(fails, []);
});

test('말랑이 귀·꼬리 25가지 × 다양한 기록: 닫힌 메시, 한 덩어리, 2mm 이상, 80mm, 평평한 바닥, 자립', () => {
  const seeds = seedsCoveringTraits();
  assert.equal(seeds.length, TRAIT_COMBOS);
  // 실제 기록으로 만든 외형 + 조합 실험실 10가지(머리띠·복근·손목 밴드·안경·학사모·해님·해바라기 갈기 모두 포함)
  const makers = [
    (s) => computeAppearance(days(20, () => IDS), s), // 완성 (매일 3개)
    (s) => computeAppearance(days(10, (i) => [IDS[i % 3]]), s), // 아기
    (s) => computeAppearance(days(1, () => ['wake']), s), // 알
    (s) => computeAppearance(days(30, (i) => [IDS[i % 3]]), s), // 어린이 (머리띠·안경·해님)
    ...COMBOS.map((c, i) => (s) => appearanceFromCounts(c.counts, s, { patterns: i % 5, stars: i % 4 })),
  ];
  const fails = [];
  let k = 0;
  for (const s of seeds) {
    const a = makers[k++ % makers.length](s);
    a.traits = { ...a.traits, species: 'mochi' }; // 귀·꼬리가 모두 있는 말랑이로
    const r = runPrintChecks(a, { stride: 2 });
    for (const it of r.items) if (!it.ok) fails.push(`seed ${s} ${a.traits.earType}/${a.traits.tailType} stage ${a.stage}: ${it.label} (${it.detail})`);
  }
  assert.deepEqual(fails, []);
});

test('STL 파일을 다시 읽어도 닫힌 한 덩어리, 높이 80mm', () => {
  const a = computeAppearance(days(20, () => IDS), 99);
  const r = runPrintChecks(a, { stride: 4 });
  const back = parseSTL(toSTL(r.positions, r.indices));
  const m = analyzeMesh(back.positions, back.indices);
  assert.equal(m.closed, true);
  assert.equal(m.components, 1);
  assert.ok(Math.abs(m.size[1] - 80) < 0.5);
  assert.ok(m.stable);
});

test('무늬와 별은 개수만큼 몸에 붙는다', () => {
  const base = computeAppearance(days(30, (i) => [IDS[i % 3]]), 5);
  const plan0 = petPlan({ ...base, patterns: 0, stars: 0 });
  const plan = petPlan({ ...base, patterns: 5, stars: 3 });
  assert.equal(plan.prims.filter((p) => p.paint === 'spot').length - plan0.prims.filter((p) => p.paint === 'spot').length, 5);
  assert.equal(plan.prims.filter((p) => p.paint === 'star').length, 3);
});
