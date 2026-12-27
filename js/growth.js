// "기록 → 점수·외형 수치" 계산. 화면과 무관한 순수 함수만 둔다.
// 입력: 한 펫에 쓰인 기록 [{ d: 'YYYY-MM-DD', h: 습관ID }], 펫 시드
// 출력: 렌더러(pet3d.js)가 그대로 그릴 수 있는 수치 묶음

import { mulberry32 } from './rng.js';
import { diffDays } from './days.js';

export const HABIT_IDS = ['exercise', 'study', 'wake'];

export const STAGES = [
  { id: 'egg', name: '알', min: 0 },
  { id: 'baby', name: '아기', min: 3 },
  { id: 'child', name: '어린이', min: 15 },
  { id: 'teen', name: '청소년', min: 35 },
  { id: 'adult', name: '완성', min: 60 },
];
export const COMPLETE_SCORE = 60;
export const APPEARANCE_VERSION = 2;

// 습관별 "눈에 보이는 상징"이 생기는 횟수 (펫 한 마리 안에서 센 횟수)
//  운동: 머리띠 → 복근 → 손목 밴드 (+ 허벅지·종아리·팔 근육은 횟수에 따라 서서히)
//  공부: 초롱초롱한 눈(서서히) → 동그란 안경 → 학사모
//  일찍 일어나기: 따뜻한 색(서서히) → 해님 머리핀 → 해바라기 갈기(완성 단계)
export const GEAR = { headband: 8, abs: 15, wristbands: 25, glasses: 10, cap: 18, sunPin: 8, sunMane: 20 };

export const EAR_TYPES = ['round', 'pointy', 'long', 'floppy', 'gills'];
export const TAIL_TYPES = ['ball', 'curl', 'long', 'leaf', 'fluffy'];
export const CREST_TYPES = ['none', 'nubs', 'tuft'];
export const EYE_SHAPES = ['round', 'tall', 'wide'];
export const SPOT_STYLES = ['round', 'oval', 'diamond'];
// 털 무늬(색만 다름): 단색 / 등이 진한 투톤 / 발끝만 밝은 양말 / 한쪽 눈 얼룩
export const COAT_TYPES = ['plain', 'twotone', 'socks', 'patch'];

// 종(몸의 구조). 귀·꼬리는 종마다 어울리는 것만 쓴다 (시드로 뽑은 값을 종에 맞게 바꿈).
//  ears/tails가 비어 있으면 그 종은 해당 부위가 없다.
export const SPECIES = {
  mochi: { name: '말랑이', desc: '두 발로 서는 찹쌀떡', ears: EAR_TYPES, tails: TAIL_TYPES },
  pup: { name: '멍냥이', desc: '앉아 있는 네발 동물', ears: ['round', 'pointy', 'floppy', 'long'], tails: ['ball', 'long'] },
  chick: { name: '삐약이', desc: '날개와 부리가 있는 새', ears: [], tails: ['feather'] },
  seal: { name: '몽실이', desc: '지느러미로 서는 물범', ears: [], tails: ['flipper'] },
  dino: { name: '꼬마룡', desc: '등에 골판이 있는 공룡', ears: [], tails: ['dino'] },
  turtle: { name: '거부기', desc: '등딱지를 멘 거북', ears: [], tails: ['stub'] },
  frog: { name: '개굴이', desc: '눈이 위로 솟은 개구리', ears: [], tails: [] },
};
export const SPECIES_IDS = Object.keys(SPECIES);

// 성격 (시드). 몸 모양은 그대로이고 눈꺼풀·눈썹·입·평소 몸짓으로 드러난다 (화면 전용, 출력물과 무관).
export const PERSONALITIES = {
  cheerful: { name: '명랑', desc: '잘 웃고 자주 깡충 뛴다' },
  sleepy: { name: '느긋', desc: '눈이 반쯤 감기고 꾸벅꾸벅 존다' },
  shy: { name: '수줍', desc: '볼이 빨갛고 눈을 살짝 피한다' },
  proud: { name: '의젓', desc: '눈썹에 힘을 주고 가슴을 편다' },
  curious: { name: '호기심', desc: '고개를 갸웃하며 두리번거린다' },
  mischief: { name: '장난꾸러기', desc: '혀를 내밀고 몸을 들썩인다' },
};
export const PERSONALITY_IDS = Object.keys(PERSONALITIES);

/** 종에 맞게 고친 특징 (귀·꼬리·볏). 예전 기록처럼 종이 없으면 말랑이. */
export function speciesTraits(t) {
  const species = SPECIES[t.species] ? t.species : 'mochi';
  const S = SPECIES[species];
  const fit = (v, list, all) => (!list.length ? 'none' : list.includes(v) ? v : list[Math.max(0, all.indexOf(v)) % list.length]);
  let crest = t.crest || 'none';
  if (species === 'chick' && crest === 'nubs') crest = 'tuft'; // 새는 깃털 볏
  if (species === 'turtle' || species === 'frog') crest = 'none';
  if (species === 'seal' && crest === 'nubs') crest = 'none';
  return {
    ...t,
    species,
    earType: fit(t.earType, S.ears, EAR_TYPES),
    tailType: fit(t.tailType, S.tails, TAIL_TYPES),
    crest,
    coat: COAT_TYPES.includes(t.coat) ? t.coat : 'plain',
    personality: PERSONALITIES[t.personality] ? t.personality : 'cheerful',
    tone: typeof t.tone === 'number' ? t.tone : 0,
  };
}
// 기본 몸 색(서늘한 파스텔). 일찍 일어나기를 하면 따뜻한 색으로 옮겨 간다.
const BASE_HUES = [145, 215, 235, 255, 280, 310, 340];

const r3 = (x) => Math.round(x * 1000) / 1000;
const sat = (n, k) => 1 - Math.exp(-n / k);

export function stageIndex(score) {
  let idx = 0;
  for (let i = 0; i < STAGES.length; i++) if (score >= STAGES[i].min) idx = i;
  return idx;
}

export function stageProgress(score) {
  const index = stageIndex(score);
  if (index === STAGES.length - 1) return { index, next: null, toNext: 0, ratio: 1 };
  const lo = STAGES[index].min;
  const hi = STAGES[index + 1].min;
  return { index, next: index + 1, toNext: hi - score, ratio: (score - lo) / (hi - lo) };
}

/** 기록 요약: 습관별 횟수, 점수, 연속 기록으로 생긴 무늬 수, 쉬었다 돌아온 별 수 */
export function summarize(records) {
  const counts = { exercise: 0, study: 0, wake: 0 };
  const seen = new Set();
  const daySet = new Set();
  for (const r of records) {
    if (!HABIT_IDS.includes(r.h)) continue;
    const k = `${r.d}|${r.h}`;
    if (seen.has(k)) continue;
    seen.add(k);
    counts[r.h]++;
    daySet.add(r.d);
  }
  const days = [...daySet].sort();
  let patterns = 0;
  let stars = 0;
  let run = 0;
  let longestRun = 0;
  for (let i = 0; i < days.length; i++) {
    if (i === 0) {
      run = 1;
      longestRun = 1;
      continue;
    }
    const gap = diffDays(days[i - 1], days[i]);
    if (gap === 1) {
      run++;
      longestRun = Math.max(longestRun, run);
    } else {
      patterns += Math.floor(run / 7); // 7일 연속마다 무늬 1개
      if (gap - 1 >= 3) stars++; // 3일 이상 쉬고 돌아오면 별 1개
      run = 1;
    }
  }
  patterns += Math.floor(run / 7);
  return {
    counts,
    score: counts.exercise + counts.study + counts.wake,
    activeDays: days.length,
    patterns,
    stars,
    lastRun: run, // 마지막 기록일까지 이어진 연속 일수
    longestRun, // 가장 길게 이어진 연속 일수
    lastDay: days.length ? days[days.length - 1] : null,
  };
}

/** 시드로 정해지는 개체 차이(귀, 꼬리, 기본 색 등). 기록과 무관. */
export function seedTraits(seed) {
  const r = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const out = {
    hue: Math.round((pick(BASE_HUES) + (r() - 0.5) * 14) * 10) / 10,
    earType: pick(EAR_TYPES.slice(0, 4)),
    earSize: r3(0.85 + r() * 0.3),
    tailType: pick(TAIL_TYPES.slice(0, 4)),
    tailSize: r3(0.85 + r() * 0.3),
    bodyAspect: r3(0.92 + r() * 0.14),
    eyeGap: r3(0.27 + r() * 0.08),
    hornSpread: r3(0.12 + r() * 0.25),
    hornCurve: r3(r()),
    spotStyle: pick(SPOT_STYLES),
    spotHueShift: pick([-25, 0, 25]),
    patternOffset: r3(r() * Math.PI * 2),
    starOffset: r3(r() * Math.PI * 2),
    eggSpots: 3 + Math.floor(r() * 4),
  };
  // v2에서 늘어난 특징. 앞의 값이 바뀌지 않도록 뒤에 이어서 뽑는다.
  if (r() < 0.2) out.earType = 'gills';
  if (r() < 0.2) out.tailType = 'fluffy';
  out.crest = pick(['none', 'none', 'nubs', 'tuft']);
  out.eyeShape = pick(['round', 'round', 'tall', 'wide']);
  // v3: 종과 털 무늬
  out.species = pick(SPECIES_IDS);
  out.coat = pick(['plain', 'plain', 'twotone', 'socks', 'patch']);
  // v4: 성격과 종별 색 (0~1, 종마다 고른 색 묶음 중 하나)
  out.personality = pick(PERSONALITY_IDS);
  out.tone = r3(r());
  return out;
}

// 점수에 따른 전체 크기 (단계 사이는 선형 보간)
const SIZE_POINTS = [
  [0, 0.7],
  [2.99, 0.7],
  [3, 0.62],
  [15, 0.76],
  [35, 0.89],
  [60, 1],
];
export function sizeForScore(score) {
  if (score >= 60) return 1;
  for (let i = 1; i < SIZE_POINTS.length; i++) {
    const [s1, v1] = SIZE_POINTS[i];
    const [s0, v0] = SIZE_POINTS[i - 1];
    if (score <= s1) return r3(v0 + ((v1 - v0) * (score - s0)) / (s1 - s0 || 1));
  }
  return 1;
}

/**
 * 기록 → 외형 수치. 같은 입력이면 항상 같은 결과.
 */
export function computeAppearance(records, seed) {
  const s = summarize(records);
  return appearanceFromCounts(s.counts, seed, { patterns: s.patterns, stars: s.stars });
}

/**
 * 습관별 횟수 → 외형 수치 (조합 실험실도 이 함수를 쓴다).
 * strength: 운동 → 근육 (0~1), smart: 공부 → 눈빛 (0~1), warmth: 일찍 일어나기 → 따뜻한 색 (0~1)
 * gear: 횟수가 기준을 넘으면 생기는 상징 (GEAR 참고)
 * patterns: 7일 연속마다 무늬 1개, stars: 3일 이상 쉬었다 돌아오면 별 1개
 */
export function appearanceFromCounts(counts, seed, { patterns = 0, stars = 0, traits = null } = {}) {
  const ex = Math.max(0, Math.floor(counts.exercise || 0));
  const st = Math.max(0, Math.floor(counts.study || 0));
  const wk = Math.max(0, Math.floor(counts.wake || 0));
  const score = ex + st + wk;
  const stage = stageIndex(score);
  const creature = stage > 0;
  return {
    v: APPEARANCE_VERSION,
    seed: seed >>> 0,
    score,
    stage,
    size: sizeForScore(score),
    counts: { exercise: ex, study: st, wake: wk },
    strength: r3(sat(ex, 20)),
    smart: r3(sat(st, 12)),
    warmth: r3(sat(wk, 20)),
    gear: {
      headband: creature && ex >= GEAR.headband,
      abs: stage >= 2 && ex >= GEAR.abs,
      wristbands: stage >= 2 && ex >= GEAR.wristbands,
      glasses: creature && st >= GEAR.glasses,
      cap: stage >= 2 && st >= GEAR.cap,
      sunPin: creature && wk >= GEAR.sunPin,
      sunMane: stage >= 4 && wk >= GEAR.sunMane,
    },
    patterns: Math.min(12, patterns),
    stars: Math.min(8, stars),
    traits: traits ? { ...seedTraits(seed >>> 0), ...traits } : seedTraits(seed >>> 0),
  };
}

/**
 * 예전(v1) 도감 기록을 v2 외형으로 바꾼다. 도감에 저장된 횟수(stats)가 있으면 그것을,
 * 없으면 v1 수치(strength·horn·warmth)에서 횟수를 거꾸로 계산한다. 시드 특징(귀·꼬리)은 그대로.
 */
export function upgradeAppearance(a, stats = null) {
  if (!a || a.v >= APPEARANCE_VERSION) return a;
  const inv = (x) => Math.round(-20 * Math.log(1 - Math.min(0.995, Math.max(0, x || 0))));
  const counts = stats?.counts ?? { exercise: inv(a.strength), study: inv(a.horn), wake: inv(a.warmth) };
  const up = appearanceFromCounts(counts, a.seed, { patterns: a.patterns, stars: a.stars, traits: a.traits });
  // 횟수를 거꾸로 계산하면 점수가 조금 어긋날 수 있으므로 단계·크기는 원래 값을 따른다
  return { ...up, score: a.score, stage: a.stage, size: a.size };
}
