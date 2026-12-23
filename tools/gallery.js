// 개발용 비교 갤러리: 실제 기록 규칙(model.js)으로 기록을 만들고 같은 렌더러로 그린다.
import { createState, fillDays, settle, petRecords } from '../js/model.js';
import { computeAppearance, appearanceFromCounts, seedTraits, speciesTraits, STAGES, HABIT_IDS, EAR_TYPES, TAIL_TYPES, SPECIES, SPECIES_IDS } from '../js/growth.js';
import { COMBOS } from '../js/combos.js';
import { PetView } from '../js/petview.js';

const params = new URLSearchParams(location.search);
const set = params.get('set') || 'habits';
const SEED = Number(params.get('seed') || 20261222);
const START = '2026-01-01';
const rot = Number(params.get('rot') || 0.5);

let seedN = 1000;
const seq = () => seedN++;

function grow(days, pick, seed = SEED) {
  let st = createState(seed, START);
  st = fillDays(st, START, days, pick);
  return st;
}
const only = (h) => () => [h];
const rotate = (i) => [HABIT_IDS[i % 3]];
const all3 = () => HABIT_IDS;

const SP = params.get('sp'); // ?sp=pup 처럼 종 고정
const spTraits = SP ? { species: SP } : null;

function scenarios() {
  if (set === 'species') {
    // 종 7가지 × 한 가지 조합 (?combo=ex 등)
    const combo = COMBOS.find((c) => c.id === (params.get('combo') || 'all'));
    const stage = Number(params.get('score') || 0);
    const counts = stage ? Object.fromEntries(Object.entries(combo.counts).map(([k, v]) => [k, Math.round((v * stage) / 60)])) : combo.counts;
    return {
      title: `종 7가지 (${combo.name}${stage ? ` · ${stage}점` : ''})`,
      sub: `시드 ${SEED}. 같은 기록이라도 알에서 태어난 종에 따라 몸 구조가 다르다.`,
      items: SPECIES_IDS.map((id) => ({ label: `${SPECIES[id].name} · ${SPECIES[id].desc}`, a: appearanceFromCounts(counts, SEED, { patterns: 2, stars: 1, traits: { species: id } }) })),
    };
  }
  if (set === 'combos') {
    return {
      title: `습관 조합 10가지 (완성 60점)${SP ? ' · ' + SPECIES[SP].name : ''}`,
      sub: `시드 ${SEED}. 운동 → 머리띠·허벅지·복근·손목 밴드 / 공부 → 초롱초롱한 눈·안경·학사모 / 일찍 일어나기 → 따뜻한 색·해님 머리핀·해바라기 갈기`,
      items: COMBOS.map((c) => ({ label: c.name, a: appearanceFromCounts(c.counts, SEED, { traits: spTraits }) })),
    };
  }
  if (set === 'variety') {
    // 귀 5종 × 꼬리 5종 중 서로 다른 것, 볏(뿔·곱슬)과 눈 모양도 섞어서
    const picks = [];
    const seen = new Set();
    for (let s = 1; s < 20000 && picks.length < 10; s++) {
      const t = seedTraits(s);
      const k = `${t.earType}/${t.tailType}`;
      if (seen.has(k) || seen.has('e' + t.earType + picks.length % 2)) continue;
      if (picks.length < 5 ? t.earType !== EAR_TYPES[picks.length] : t.tailType !== TAIL_TYPES[picks.length - 5]) continue;
      seen.add(k);
      picks.push(s);
    }
    const combo = COMBOS.find((c) => c.id === (params.get('combo') || 'all'));
    return {
      title: `시드별 개체 차이 (${combo.name})`,
      sub: '같은 기록이라도 시드에 따라 귀·꼬리·볏·눈 모양·기본 색이 다르다.',
      items: picks.map((s) => ({ label: `시드 ${s}`, a: appearanceFromCounts(combo.counts, s, { patterns: 2, stars: 1 }) })),
    };
  }
  if (set === 'habits') {
    const done = settle(grow(30, all3), seq).state.collection[0];
    return {
      title: '같은 시드, 다른 30일',
      sub: `시드 ${SEED}. 운동만 / 공부만 / 골고루(하루 1개씩 번갈아) 30일, 그리고 매일 3개 모두 한 펫(20일째 완성).`,
      items: [
        { label: '운동만 30일', a: computeAppearance(petRecords(grow(30, only('exercise'))), SEED) },
        { label: '공부만 30일', a: computeAppearance(petRecords(grow(30, only('study'))), SEED) },
        { label: '일찍 일어나기만 30일', a: computeAppearance(petRecords(grow(30, only('wake'))), SEED) },
        { label: '골고루 30일 (번갈아)', a: computeAppearance(petRecords(grow(30, rotate)), SEED) },
        { label: '골고루 매일 3개 → 완성', a: done.appearance },
      ],
    };
  }
  if (set === 'stages') {
    const pts = [1, 6, 24, 45, 60];
    return {
      title: '5단계 실루엣',
      sub: '골고루(번갈아) 기록. 알 1점 / 아기 6점 / 어린이 24점 / 청소년 45점 / 완성 60점.',
      items: pts.map((n, i) => ({ label: `${STAGES[i].name} (${n}점)`, a: computeAppearance(petRecords(grow(n, rotate)), SEED) })),
    };
  }
  if (set === 'seeds') {
    const seeds = [11, 222, 3333, 44444, 555555];
    return {
      title: '같은 기록, 다른 시드',
      sub: '골고루(번갈아) 30일. 시드에 따라 귀·꼬리·기본 색·무늬 모양이 달라진다.',
      items: seeds.map((s) => {
        const a = computeAppearance(petRecords(grow(30, rotate, s)), s);
        return { label: `시드 ${s}`, a };
      }),
    };
  }
  if (set === 'warm') {
    // 기본 색별: 일찍 일어나기 0 / 10 / 30일 (같은 시드)
    const seedOf = (hue) => { for (let s = 1; s < 5000; s++) if (Math.abs(computeAppearance([], s).traits.hue - hue) < 8) return s; return 1; };
    const hues = (params.get('hues') || '145,215,280,340').split(',').map(Number);
    const items = [];
    for (const h of hues) {
      const s = seedOf(h);
      for (const n of [0, 10, 30]) items.push({ label: `기본색 ${h} · 아침 ${n}일`, a: computeAppearance(petRecords(grow(30, (i) => (i < n ? ['wake', 'study'] : ['study']), s)), s) });
    }
    return { title: '일찍 일어나기 → 밝고 따뜻한 색', sub: '기본 색이 달라도 아침 기록이 쌓이면 햇살 같은 살구색 쪽으로 간다.', items };
  }
  // marks: 무늬와 별
  const breaks = (i) => (i % 10 >= 6 ? [] : [HABIT_IDS[i % 3], HABIT_IDS[(i + 1) % 3]]); // 6일 하고 4일 쉼
  const streaky = (i) => [HABIT_IDS[i % 3], HABIT_IDS[(i + 1) % 3]];
  return {
    title: '무늬(7일 연속)와 별(3일 이상 쉬고 복귀)',
    sub: '하루 2개씩. 왼쪽: 쉬지 않고 21일 / 가운데: 6일 하고 4일 쉬기 반복 / 오른쪽: 둘 다 많이.',
    items: [
      { label: '21일 연속', a: computeAppearance(petRecords(grow(21, streaky)), SEED) },
      { label: '6일 하고 4일 쉼 ×3', a: computeAppearance(petRecords(grow(28, breaks)), SEED) },
      { label: '연속 + 복귀 섞임', a: computeAppearance(petRecords(grow(29, (i) => (i >= 14 && i < 18 ? [] : streaky(i)))), SEED) },
    ],
  };
}

const sc = scenarios();
// ?sp=종 이면 모든 화면을 그 종으로
if (SP) for (const it of sc.items) it.a = { ...it.a, traits: { ...it.a.traits, species: SP } };
// ?ids=ex,st 로 일부만, ?big=1 로 크게
const ids = params.get('ids');
if (ids && set === 'combos') sc.items = sc.items.filter((_, i) => ids.split(',').includes(COMBOS[i].id));
if (params.get('big')) document.body.classList.add('big');
document.getElementById('title').textContent = sc.title;
document.getElementById('sub').textContent = sc.sub;
const row = document.getElementById('row');
const views = [];
for (const it of sc.items) {
  const card = document.createElement('div');
  card.className = 'card';
  const cv = document.createElement('canvas');
  const a = it.a;
  const pct = (x) => `${Math.round(x * 100)}%`;
  card.innerHTML = `<h2>${it.label}</h2><div class="meta">${STAGES[a.stage].name} · ${a.score}점<br>운동 ${a.counts.exercise} · 공부 ${a.counts.study} · 일찍 ${a.counts.wake}<br>${Object.entries(a.gear).filter(([, v]) => v).map(([k]) => k).join(', ') || '장식 없음'}<br>무늬 ${a.patterns} · 별 ${a.stars} · ${(() => { const t = speciesTraits(a.traits); return `${SPECIES[t.species].name} · 귀 ${t.earType} · 꼬리 ${t.tailType} · 볏 ${t.crest} · 눈 ${t.eyeShape} · 털 ${t.coat}`; })()}</div>`;
  card.prepend(cv);
  row.append(card);
  const v = new PetView(cv, { interactive: false, animate: false, frame: params.get('big') ? 'fit' : 'manual', rotation: rot, preserve: true });
  v.setAppearance(a);
  views.push(v);
}
// 모든 칸을 같은 배율로 (크기 차이가 보이게)
const f = views.reduce((m, v) => ({ h: Math.max(m.h, v.petFrame.h), r: Math.max(m.r, v.petFrame.r) }), { h: 2.4, r: 1.3 });
for (const v of views) {
  v.setFrame(f);
  v.renderOnce();
}
window.__ready = true;
