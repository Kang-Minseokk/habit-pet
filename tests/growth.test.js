import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAppearance, appearanceFromCounts, upgradeAppearance, summarize, stageIndex, seedTraits, speciesTraits, sizeForScore, GEAR, EAR_TYPES, TAIL_TYPES, SPECIES, SPECIES_IDS, COAT_TYPES } from '../js/growth.js';
import { petPlan } from '../js/petshape.js';
import { addDays } from '../js/days.js';

const days = (n, pick, start = '2026-01-01') => {
  const r = [];
  for (let i = 0; i < n; i++) for (const h of pick(i)) r.push({ d: addDays(start, i), h });
  return r;
};
const IDS = ['exercise', 'study', 'wake'];

test('단계 경계: 0 알, 3 아기, 15 어린이, 35 청소년, 60 완성', () => {
  const cases = [[0, 0], [2, 0], [3, 1], [14, 1], [15, 2], [34, 2], [35, 3], [59, 3], [60, 4]];
  for (const [score, st] of cases) assert.equal(stageIndex(score), st, `score ${score}`);
});

test('7일 연속마다 무늬 1개', () => {
  assert.equal(summarize(days(6, () => ['study'])).patterns, 0);
  assert.equal(summarize(days(7, () => ['study'])).patterns, 1);
  assert.equal(summarize(days(14, () => ['study'])).patterns, 2);
  // 7일 + 1일 쉼 + 7일 = 2개
  const r = [...days(7, () => ['wake']), ...days(7, () => ['wake'], '2026-01-09')];
  assert.equal(summarize(r).patterns, 2);
});

test('3일 이상 쉬고 돌아오면 별 1개 (2일 쉼은 아님)', () => {
  const two = [...days(3, () => ['exercise']), ...days(2, () => ['exercise'], '2026-01-06')]; // 4,5일 쉼
  assert.equal(summarize(two).stars, 0);
  const three = [...days(3, () => ['exercise']), ...days(2, () => ['exercise'], '2026-01-07')]; // 4,5,6일 쉼
  assert.equal(summarize(three).stars, 1);
  assert.equal(summarize(three).longestRun, 3);
});

test('같은 기록이면 항상 같은 외형, 기록 순서와 무관', () => {
  const r = days(20, (i) => [IDS[i % 3], IDS[(i + 1) % 3]]);
  const a = computeAppearance(r, 42);
  const b = computeAppearance([...r].reverse(), 42);
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});

test('습관별로 다른 수치와 상징이 자란다', () => {
  const ex = computeAppearance(days(30, () => ['exercise']), 1);
  const st = computeAppearance(days(30, () => ['study']), 1);
  const wk = computeAppearance(days(30, () => ['wake']), 1);
  assert.ok(ex.strength > 0.7 && ex.smart === 0 && ex.warmth === 0);
  assert.ok(st.smart > 0.9 && st.strength === 0 && st.warmth === 0);
  assert.ok(wk.warmth > 0.7 && wk.strength === 0 && wk.smart === 0);
  const on = (a) => Object.keys(a.gear).filter((k) => a.gear[k]).sort();
  assert.deepEqual(on(ex), ['abs', 'headband', 'wristbands']);
  assert.deepEqual(on(st), ['cap', 'glasses']);
  assert.deepEqual(on(wk), ['sunPin']); // 해바라기 갈기는 완성 단계에서만
  assert.deepEqual(on(appearanceFromCounts({ exercise: 0, study: 0, wake: 60 }, 1)), ['sunMane', 'sunPin']);
});

test('상징은 정해진 횟수에서 생기고, 한번 생기면 횟수가 늘어도 사라지지 않는다', () => {
  const zero = { exercise: 0, study: 0, wake: 0 };
  const habitOf = { headband: 'exercise', abs: 'exercise', wristbands: 'exercise', glasses: 'study', cap: 'study', sunPin: 'wake', sunMane: 'wake' };
  for (const [g, n] of Object.entries(GEAR)) {
    const h = habitOf[g];
    // 다른 습관으로 단계를 채워 단계 조건(어린이·완성)은 만족시킨 상태에서 비교
    const other = h === 'exercise' ? 'study' : 'exercise';
    const fill = (c) => ({ ...zero, [h]: c, [other]: Math.max(0, 60 - c) });
    if (g === 'cap' || g === 'abs' || g === 'wristbands' || g === 'sunMane') {
      assert.equal(appearanceFromCounts(fill(n - 1), 3).gear[g], false, `${g} ${n - 1}회`);
      assert.equal(appearanceFromCounts(fill(n), 3).gear[g], true, `${g} ${n}회`);
    } else {
      assert.equal(appearanceFromCounts({ ...zero, [h]: n - 1, [other]: 10 }, 3).gear[g], false, `${g} ${n - 1}회`);
      assert.equal(appearanceFromCounts({ ...zero, [h]: n, [other]: 10 }, 3).gear[g], true, `${g} ${n}회`);
    }
  }
  // 운동을 계속하면 상징은 늘기만 한다
  let prev = [];
  for (let c = 0; c <= 60; c++) {
    const a = appearanceFromCounts({ exercise: c, study: 0, wake: 0 }, 5);
    const now = Object.keys(a.gear).filter((k) => a.gear[k]);
    for (const k of prev) assert.ok(now.includes(k), `${k}가 ${c}회에서 사라짐`);
    prev = now;
  }
});

test('예전(v1) 도감 기록도 v2 모습으로 그린다', () => {
  const v1 = { v: 1, seed: 77, score: 60, stage: 4, size: 1, strength: 0.632, horn: 0.632, branches: 2, warmth: 0.632, patterns: 1, stars: 0, traits: { ...seedTraits(77), earType: 'pointy', tailType: 'curl' } };
  const up = upgradeAppearance(v1, { counts: { exercise: 20, study: 20, wake: 20 } });
  assert.equal(up.v, 2);
  assert.deepEqual(up.counts, { exercise: 20, study: 20, wake: 20 });
  assert.equal(up.traits.earType, 'pointy');
  assert.equal(up.stage, 4);
  const guess = upgradeAppearance(v1); // 통계가 없으면 수치에서 횟수를 거꾸로 계산
  assert.deepEqual(guess.counts, { exercise: 20, study: 20, wake: 20 });
  assert.ok(petPlan(v1).prims.length > 10);
});

test('시드는 귀·꼬리·색을 정하고 같은 시드는 같은 값', () => {
  assert.deepEqual(seedTraits(7), seedTraits(7));
  const ears = new Set();
  const tails = new Set();
  for (let s = 1; s < 200; s++) {
    ears.add(seedTraits(s).earType);
    tails.add(seedTraits(s).tailType);
  }
  assert.equal(ears.size, EAR_TYPES.length);
  assert.equal(tails.size, TAIL_TYPES.length);
  // v2 특징을 더해도 v1 특징(색, 귀 크기 등)은 그대로
  const t = seedTraits(12345);
  assert.ok(['none', 'nubs', 'tuft'].includes(t.crest) && ['round', 'tall', 'wide'].includes(t.eyeShape));
});

test('시드로 종 7가지와 털 무늬 4가지가 모두 나오고, 귀·꼬리는 종에 맞게 바뀐다', () => {
  const species = new Set();
  const coats = new Set();
  for (let s = 1; s < 400; s++) {
    const t = seedTraits(s);
    species.add(t.species);
    coats.add(t.coat);
    const f = speciesTraits(t);
    const S = SPECIES[f.species];
    assert.ok(S.ears.length ? S.ears.includes(f.earType) : f.earType === 'none', `${f.species} 귀 ${f.earType}`);
    assert.ok(S.tails.length ? S.tails.includes(f.tailType) : f.tailType === 'none', `${f.species} 꼬리 ${f.tailType}`);
  }
  assert.equal(species.size, SPECIES_IDS.length);
  assert.equal(coats.size, COAT_TYPES.length);
  // 종이 없던 예전 기록은 말랑이, 귀·꼬리는 그대로
  const old = { ...seedTraits(5) };
  delete old.species;
  delete old.coat;
  const f = speciesTraits(old);
  assert.equal(f.species, 'mochi');
  assert.equal(f.earType, old.earType);
  assert.equal(f.coat, 'plain');
});

test('종마다 몸 구조가 다르고, 습관 상징은 모든 종에 붙는다', () => {
  const paints = (sp, counts = { exercise: 20, study: 20, wake: 20 }) => {
    const plan = petPlan(appearanceFromCounts(counts, 20261222, { traits: { species: sp } }));
    return { plan, set: new Set(plan.prims.map((p) => p.paint)) };
  };
  const sig = {
    pup: (x) => x.set.has('nose'),
    chick: (x) => x.set.has('beak') && x.plan.features.mouth === null,
    seal: (x) => x.set.has('nose') && !x.set.has('beak'),
    dino: (x) => x.set.has('plate') && x.set.has('claw'),
    turtle: (x) => x.set.has('shell'),
    frog: (x) => x.plan.features.mouth.wide > 1,
  };
  for (const sp of SPECIES_IDS) {
    const x = paints(sp);
    for (const need of ['band', 'abs', 'cap', 'sun', 'mane']) assert.ok(x.set.has(need), `${sp}: ${need}`);
    assert.ok(x.plan.features.glasses && x.plan.printPrims.some((p) => p.paint === 'frame'), `${sp}: 안경`);
    if (sig[sp]) assert.ok(sig[sp](x), `${sp}: 종 특징`);
    // 운동을 하면 아랫몸(머리 아래 부품들)이 넓어진다
    const lowWidth = (plan) => {
      const low = plan.prims.filter((p) => p.box[4] < plan.info.headC[1] - 0.4);
      return Math.max(...low.map((p) => p.box[3])) - Math.min(...low.map((p) => p.box[0]));
    };
    const lean = lowWidth(paints(sp, { exercise: 0, study: 60, wake: 0 }).plan);
    const fit = lowWidth(paints(sp, { exercise: 60, study: 0, wake: 0 }).plan);
    assert.ok(fit > lean * 1.1, `${sp}: 운동하면 아랫몸이 넓어짐 ${lean.toFixed(2)} → ${fit.toFixed(2)}`);
  }
});

test('점수가 오르면 크기가 줄지 않는다 (알→아기 전환 제외)', () => {
  for (let s = 3; s < 60; s++) assert.ok(sizeForScore(s + 1) >= sizeForScore(s));
});
