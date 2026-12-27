// 외형 수치 → 펫의 형태 설계도 (순수 함수, three.js 없음).
// 같은 수치면 항상 같은 설계도가 나온다. 화면과 STL 모두 이 설계도를 쓴다.
//
// 결과: {
//   prims: 몸을 이루는 SDF 도형 (부드럽게 합쳐져 하나의 몸이 된다),
//   paints: 색만 칠하는 영역 (배, 볼, 귀 안쪽, 무늬),
//   features: 화면 전용 얼굴 부품 위치 (눈, 입),
//   palette, bounds, info
// }

import { V, sphere, ellipsoid, roundCone, flatCone, star, egg, shellBand, roundBox, basisYZ, basisFacing } from './sdf.js';
import { mulberry32 } from './rng.js';
import { upgradeAppearance, speciesTraits } from './growth.js';

export const MIN_PART_R = 0.095; // 가는 부품(뿔 끝, 꼬리 끝)의 최소 반지름

const UP = [0, 1, 0];
const X = [1, 0, 0];
const Z = [0, 0, 1];

// 단계별 몸 비율. 단계가 오르면 크기뿐 아니라 실루엣이 바뀐다.
//  아기: 머리뿐인 찹쌀떡, 팔 없음, 발만 빼꼼
//  어린이: 작은 몸통과 짧은 팔다리가 생김
//  청소년: 몸통과 다리가 길어지고 꼬리, 귀가 커짐
//  완성: 목둘레 갈기(털 칼라)와 가슴 털, 가장 늘씬한 비율
export const STAGE_SHAPE = {
  1: { head: 1.0, headShape: [1.16, 0.84, 1.04], body: [0.62, 0.42, 0.56], leg: 0.0, legR: 0.17, arm: 0, armR: 0.12, neckK: 0.45, tail: 0.5, ear: 0.62, eye: 0.225, horn: 0.5, ruff: 0, tufts: 0 },
  2: { head: 1.0, headShape: [1.07, 0.92, 0.97], body: [0.58, 0.58, 0.52], leg: 0.14, legR: 0.18, arm: 0.32, armR: 0.125, neckK: 0.3, tail: 0.78, ear: 0.86, eye: 0.195, horn: 0.78, ruff: 0, tufts: 0 },
  3: { head: 0.95, headShape: [1.07, 0.92, 0.97], body: [0.62, 0.8, 0.56], leg: 0.32, legR: 0.19, arm: 0.48, armR: 0.135, neckK: 0.25, tail: 0.98, ear: 1.0, eye: 0.172, horn: 0.92, ruff: 0, tufts: 1 },
  4: { head: 0.94, headShape: [1.07, 0.92, 0.97], body: [0.68, 0.9, 0.6], leg: 0.42, legR: 0.2, arm: 0.56, armR: 0.145, neckK: 0.23, tail: 1.1, ear: 1.08, eye: 0.165, horn: 1.0, ruff: 1, tufts: 1 },
};

// ---------- 색 ----------
function hsl(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  s = Math.min(1, Math.max(0, s));
  l = Math.min(1, Math.max(0, l));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const CREAM = [1, 0.965, 0.91];
const SUNNY = [1, 0.74, 0.5];

function toHsl([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

// 종별 색 묶음 (시드의 tone으로 하나를 고른다). 말랑이는 예전처럼 시드 색상(hue)을 쓴다.
//  h·s·l = 몸 색, belly = 배·주둥이 색, plate = 골판, shell = 등딱지, iris = 눈동자
const SPECIES_TONES = {
  pup: [
    { h: 27, s: 0.66, l: 0.63, belly: [38, 0.55, 0.94] }, // 주황 + 크림 (시바 같은)
    { h: 38, s: 0.45, l: 0.8, belly: [40, 0.45, 0.96] }, // 크림
    { h: 20, s: 0.34, l: 0.45, belly: [30, 0.4, 0.86] }, // 초코
    { h: 215, s: 0.08, l: 0.72, belly: [0, 0, 0.97] }, // 회색 + 흰 배
  ],
  chick: [
    { h: 50, s: 0.95, l: 0.68 }, // 레몬
    { h: 40, s: 0.92, l: 0.72 }, // 버터
    { h: 35, s: 0.4, l: 0.94, belly: [45, 0.7, 0.86] }, // 하양
    { h: 18, s: 0.78, l: 0.76 }, // 살구
  ],
  seal: [
    { h: 210, s: 0.14, l: 0.77 }, // 은회색
    { h: 205, s: 0.24, l: 0.63 }, // 푸른 회색
    { h: 35, s: 0.25, l: 0.92, belly: [35, 0.2, 0.97] }, // 새하양
    { h: 225, s: 0.1, l: 0.55 }, // 진회색
  ],
  dino: [
    { h: 148, s: 0.46, l: 0.6, plate: [32, 0.9, 0.62] }, // 민트 + 주황 골판
    { h: 12, s: 0.66, l: 0.69, plate: [178, 0.55, 0.48] }, // 산호 + 청록 골판
    { h: 265, s: 0.4, l: 0.72, plate: [48, 0.92, 0.6] }, // 라일락 + 노랑 골판
    { h: 190, s: 0.5, l: 0.56, plate: [340, 0.65, 0.68] }, // 청록 + 분홍 골판
  ],
  turtle: [
    { h: 112, s: 0.34, l: 0.62, shell: [30, 0.48, 0.44] }, // 연두 + 갈색 등딱지
    { h: 160, s: 0.36, l: 0.6, shell: [40, 0.6, 0.5] }, // 청록 + 호박색 등딱지
    { h: 88, s: 0.42, l: 0.66, shell: [15, 0.42, 0.4] }, // 풀색 + 밤색 등딱지
  ],
  frog: [
    { h: 104, s: 0.52, l: 0.55, belly: [58, 0.62, 0.88], iris: [45, 0.9, 0.5] }, // 잎새 초록
    { h: 78, s: 0.6, l: 0.57, belly: [52, 0.62, 0.9], iris: [30, 0.9, 0.5] }, // 라임
    { h: 168, s: 0.46, l: 0.52, belly: [48, 0.5, 0.9], iris: [45, 0.9, 0.5] }, // 청개구리
    { h: 345, s: 0.52, l: 0.72, belly: [30, 0.6, 0.93], iris: [200, 0.6, 0.45] }, // 분홍 나무개구리
  ],
};

/** 팔레트 (sRGB 0~1). 종마다 고유한 색 묶음에서 시작하고, 일찍 일어나기(warmth)를 할수록 햇살 같은 색이 섞인다 */
export function petPalette(a) {
  a = upgradeAppearance(a);
  const t = speciesTraits(a.traits);
  // 따뜻한 색은 '일찍 일어나기가 차지한 비율'만큼: 아침형이면 살구색, 골고루면 개체 고유의 색이 남는다
  const c = a.counts;
  const total = c ? c.exercise + c.study + c.wake : 0;
  const share = total ? c.wake / total : 0;
  const w = a.warmth * Math.min(1, share * 1.25);
  const tones = SPECIES_TONES[t.species];
  const tone = tones ? tones[Math.min(tones.length - 1, Math.floor(t.tone * tones.length))] : null;
  // 말랑이: 서늘한 파스텔 → 살구색 (예전과 같은 색). 다른 종: 종의 색을 지키도록 햇살을 덜 섞는다
  const base = tone ? hsl(tone.h, tone.s, tone.l) : hsl(t.hue, 0.42, 0.71);
  const mixed = mix(base, SUNNY, Math.min(tone ? 0.42 : 0.8, w * (tone ? 0.5 : 0.9)));
  const [mh, ms, ml] = toHsl(mixed);
  const hue = mh;
  const sat = tone ? ms : Math.max(ms, 0.42 + 0.3 * w);
  const lig = tone ? ml : Math.min(0.82, ml + 0.05 * w);
  const body = hsl(hue, sat, lig);
  const toneCol = (k, fb) => (tone && tone[k] ? hsl(...tone[k]) : fb);
  const belly = toneCol('belly', mix(body, CREAM, 0.72));
  const shellC = toneCol('shell', mix(hsl(92, 0.38, 0.5), body, 0.22));
  const pal = {
    hue,
    body,
    belly,
    spot: hsl(hue + t.spotHueShift, Math.min(0.9, sat + 0.2), lig - 0.25),
    horn: mix(hsl(36, 0.5, 0.84), body, 0.12),
    inner: hsl(350, 0.62, 0.83),
    cheek: hsl(352, 0.78, 0.76),
    star: hsl(45, 0.92, 0.6),
    eye: [0.17, 0.13, 0.12],
    egg: mix(body, CREAM, 0.78),
    abs: mix(belly, body, 0.45),
    // 운동 밴드: 몸이 따뜻한 색이면 청록, 서늘한 색이면 산호색 (몸 색과 잘 구별되게)
    band: hue < 70 || hue > 300 ? hsl(188, 0.62, 0.5) : hsl(6, 0.78, 0.62),
    cap: [0.2, 0.22, 0.32],
    tassel: hsl(44, 0.9, 0.58),
    frame: [0.24, 0.17, 0.14],
    sun: hsl(48, 0.98, 0.6),
    ray: hsl(22, 0.95, 0.58),
    // 꽃잎: 노란 몸에서는 주황빛으로 (몸과 구별되게)
    mane: hue > 30 && hue < 70 && sat > 0.6 ? hsl(28, 0.95, 0.62) : hsl(46, 0.96, 0.62),
    eggSpot: hsl(hue, sat + 0.05, lig - 0.06),
    // 종별 부위
    nose: [0.24, 0.16, 0.15],
    beak: hsl(34, 0.95, 0.6),
    claw: mix(hsl(36, 0.5, 0.84), body, 0.1),
    shell: shellC,
    scute: mix(shellC, [0.15, 0.1, 0.06], 0.32),
    plastron: mix(hsl(50, 0.6, 0.82), body, 0.15),
    plate: toneCol('plate', hsl(hue - 40, Math.min(0.9, sat + 0.2), lig - 0.16)),
    coat: hsl(hue, Math.min(0.9, sat + 0.12), lig - 0.2),
    sock: mix(belly, CREAM, 0.5),
    iris: tone && tone.iris ? hsl(...tone.iris) : null,
  };
  return pal;
}

// ---------- 설계도 ----------
export function petPlan(a) {
  a = upgradeAppearance(a);
  return a.stage === 0 ? eggPlan(a) : creaturePlan(a);
}

function eggPlan(a) {
  const t = a.traits;
  const pal = petPalette(a);
  const rx = 0.95;
  const ry = 1.22;
  const c = [0, ry - 0.06, 0];
  const prims = [egg(c, rx, ry, { k: 0, paint: 'egg' })];
  const paints = [];
  const r = mulberry32((a.seed ^ 0x5bd1e995) >>> 0);
  for (let i = 0; i < t.eggSpots; i++) {
    const az = r() * Math.PI * 2;
    const el = -0.3 + r() * 1.0;
    const rad = 0.2 + r() * 0.14;
    const dir = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
    const taper = 1 - 0.17 * Math.sin(el);
    const p = [dir[0] * rx * taper, c[1] + dir[1] * ry, dir[2] * rx * taper];
    paints.push({ ...sphere(p, rad), paint: 'eggSpot' });
  }
  return {
    prims,
    paints,
    features: { eyes: [], mouth: null },
    palette: pal,
    bounds: [-1.2, -0.1, -1.2, 1.2, 2.5, 1.2],
    info: { isEgg: true, height: 2.38, footprint: 0.8, headTop: 2.38, mouth: [0, 1.4, 0.95] },
  };
}

// 종별 몸 구조
//  head/body: 머리·몸통 비율 배수, lift: 몸통 위 머리 높이, neck: 목 부드러움 배수, headZ: 머리 앞뒤 위치
//  lower: 아랫몸 (biped 두 발, sitter 앉은 네발, bird 새 다리, frog 개구리 다리, none 다리 없이 통통한 아랫몸)
//  arms: 팔 (arms 팔, small 짧은 팔, wings 날개, flippers 지느러미, null 없음 → 앞다리가 대신)
//  snout: 주둥이 (muzzle 강아지, snout 공룡, beak 부리, whisker 물범 볼), back: 등 (shell 등딱지, plates 골판)
//  fur: 털이 있는 종만 볼 털 뭉치와 목둘레 털 칼라가 생긴다
const SP_SHAPE = {
  mochi: { head: [1, 1, 1], body: [1, 1, 1], lift: 0.78, neck: 1, lower: 'biped', arms: 'arms', fur: true },
  pup: { head: [1, 0.96, 1], body: [1.04, 0.94, 1.1], lift: 0.78, neck: 1, lower: 'sitter', arms: null, snout: 'muzzle', fur: true },
  chick: { head: [1.04, 1.02, 1.04], body: [1.14, 1, 1.12], lift: 0.66, neck: 1.6, lower: 'bird', arms: 'wings', snout: 'beak', fur: true, noTufts: true },
  seal: { head: [1, 0.94, 1.02], body: [1.04, 1.16, 1.06], lift: 0.7, neck: 1.5, lower: 'none', arms: 'flippers', snout: 'whisker' },
  dino: { head: [1, 0.94, 1.04], body: [1.06, 1, 1.06], lift: 0.78, neck: 1, lower: 'biped', feet: 1.25, arms: 'small', snout: 'snout', back: 'plates' },
  turtle: { head: [0.92, 0.92, 0.94], body: [1, 0.98, 1], lift: 0.8, neck: 1, lower: 'biped', arms: 'arms', back: 'shell', headZ: 0.14 },
  frog: { head: [1.3, 0.8, 1.04], body: [1.18, 0.84, 1.06], lift: 0.6, neck: 1.4, lower: 'frog', arms: null, eyes: 'bumps', mouth: 'wide', headZ: 0.1 },
};

function creaturePlan(a) {
  const t = speciesTraits(a.traits);
  const SP = SP_SHAPE[t.species];
  const s = a.strength; // 운동: 근육
  const g = a.gear;
  const st = a.stage;
  const P = STAGE_SHAPE[st];
  const pal = petPalette(a);
  const prims = [];
  const printPrims = []; // 화면에서는 따로 그리고(안경) STL에만 넣는 도형
  const paints = [];
  const add = (p) => (prims.push(p), p);
  const limbEnds = []; // 손발 끝 [점, 반지름] (양말 무늬)
  const bandAt = []; // 손목 밴드 자리 [시작, 끝, 반지름]

  // --- 몸통과 머리 ---
  const hr = P.head;
  const H = P.headShape.map((k, i) => k * hr * SP.head[i]);
  const bw = t.bodyAspect ?? 1; // 개체마다 조금 통통하거나 날씬하게
  // 운동: 살이 찌는 게 아니라 근육이 붙는다 → 몸통은 조금만, 다리·팔·어깨는 많이
  const B = [P.body[0] * (1 + 0.42 * s) * SP.body[0] * bw, P.body[1] * (1 + 0.15 * s) * SP.body[1], P.body[2] * (1 + 0.36 * s) * SP.body[2]]; // 통통함은 가로 폭에만 (앞뒤 깊이가 바뀌면 꼬리·등 부품과 간격이 달라진다)
  const legR = P.legR * (1 + 0.65 * s);
  const legLen = SP.lower === 'biped' ? P.leg * (1 + 0.55 * s) : SP.lower === 'bird' ? P.leg * 0.75 * (1 + 0.45 * s) : 0;
  const standing = SP.lower === 'biped' || SP.lower === 'bird';
  const bodyC = [0, legLen + B[1] * (standing ? 0.92 : 0.86), 0];
  const headC = [0, bodyC[1] + B[1] * 0.5 + H[1] * SP.lift, SP.headZ ?? 0.05];

  add(ellipsoid(bodyC, B, undefined, { k: 0, paint: 'body' }));
  add(ellipsoid(headC, H, undefined, { k: P.neckK * SP.neck, paint: 'body' }));
  // 운동: 넓은 가슴·어깨 (역삼각형 상체)
  if (st >= 2 && s > 0.05) {
    add(ellipsoid(V.add(bodyC, [0, B[1] * 0.3, -0.03]), [B[0] * (0.86 + 0.3 * s), B[1] * 0.52, B[2] * 0.88], undefined, { k: 0.2, paint: 'body' }));
  }

  // 등딱지 (거북): 등 쪽 무늬·꼬리는 등딱지 표면에 붙는다
  const hulls = [{ c: bodyC, R: B }];
  if (SP.back === 'shell') {
    // 앞에서도 옆으로 테두리가 보이게 몸보다 넓은 등딱지
    const sh = { c: V.add(bodyC, [0, -B[1] * 0.02, -B[2] * 0.36]), R: [B[0] * 1.24, B[1] * 0.95, B[2] * 0.76] };
    add(ellipsoid(sh.c, sh.R, undefined, { k: 0.05, paint: 'shell' }));
    hulls.push(sh);
  }

  const headSurf = (az, el) => surfE(headC, H, az, el);
  const bodySurf = (az, el) => surfE(bodyC, B, az, el);
  const backSurf = (az, el) => outerSurf(bodyC, dirAE(az, el), hulls);
  const onHead = (q, off = 0) => {
    const r = surfDir(headC, H, V.sub(q, headC));
    return { p: V.add(r.p, V.mul(r.n, off)), n: r.n };
  };

  // 아기 단계: 볼살과 아래가 퍼진 찹쌀떡 실루엣
  if (st === 1) {
    add(ellipsoid([0, 0.3, 0.02], [0.95 * (1 + 0.3 * s), 0.34, 0.85 * (1 + 0.3 * s)], undefined, { k: 0.35, paint: 'body' }));
  }

  // --- 아랫몸 (운동: 탄탄한 하체) ---
  if (SP.lower === 'biped') {
    const fs = SP.feet || 1;
    for (const side of [-1, 1]) {
      const fx = side * (B[0] * 0.5 + legR * 0.15);
      const foot = [fx, legR * 0.3, 0.1 + legR * 0.2 * fs];
      const hip = [side * B[0] * 0.4, bodyC[1] - B[1] * 0.35, 0];
      add(roundCone(foot, hip, legR * 0.92, legR * 1.05, { k: 0.12, paint: 'body' }));
      add(ellipsoid(foot, [legR * 1.12 * fs, legR * 0.78 * Math.sqrt(fs), legR * 1.42 * fs], undefined, { k: 0.08, paint: 'body' }));
      if (fs > 1) {
        // 공룡 발톱 세 개
        for (const j of [-1, 0, 1]) add(sphere(V.add(foot, [j * legR * 0.62, legR * 0.05, legR * 1.3 * fs]), Math.max(MIN_PART_R, legR * 0.36), { k: 0.06, paint: 'claw' }));
      }
      limbEnds.push([foot, legR * 1.5 * fs]);
      if (st >= 2 && s > 0.05) {
        // 허벅지: 몸통 바로 아래 바깥쪽으로 불룩 / 종아리: 발목 위 뒤쪽
        const th = V.lerp(foot, hip, 0.5);
        add(ellipsoid(V.add(th, [side * legR * 0.3 * s, 0, 0.02]), [legR * (1.0 + 0.42 * s), legR * (1.05 + 0.4 * s), legR * (1.0 + 0.36 * s)], undefined, { k: 0.12, paint: 'body' }));
        const cf = V.lerp(foot, hip, 0.24);
        add(ellipsoid(V.add(cf, [side * legR * 0.12, 0, -legR * 0.3]), [legR * (0.88 + 0.25 * s), legR * (0.95 + 0.25 * s), legR * (0.88 + 0.3 * s)], undefined, { k: 0.1, paint: 'body' }));
      }
    }
  } else if (SP.lower === 'bird') {
    for (const side of [-1, 1]) {
      const foot = [side * B[0] * 0.38, legR * 0.32, 0.02];
      const hip = [side * B[0] * 0.33, bodyC[1] - B[1] * 0.8, 0.04];
      const lr = Math.max(MIN_PART_R + 0.01, legR * 0.55);
      if (legLen > 0.02) add(roundCone(foot, hip, lr, lr * 1.15, { k: 0.08, paint: 'beak' }));
      add(ellipsoid(foot, [legR * 0.85, legR * 0.55, legR * 0.85], undefined, { k: 0.08, paint: 'beak' }));
      // 앞발가락 셋 + 뒷발가락 하나 (넘어지지 않게 받친다)
      for (const j of [-1, 0, 1, 2]) {
        const ang = j === 2 ? Math.PI + side * 0.3 : j * 0.62 + side * 0.28; // 안쪽 발가락끼리 닿지 않게 바깥으로
        const len = legR * (j === 2 ? 1.25 : 1.6);
        const tip = V.add(foot, [Math.sin(ang) * len, -legR * 0.04, Math.cos(ang) * len]);
        add(roundCone(foot, tip, legR * 0.5, Math.max(MIN_PART_R, legR * 0.42), { k: 0.06, paint: 'beak' }));
      }
      limbEnds.push([foot, legR * 1.4]);
      if (legLen > 0.02) bandAt.push([V.lerp(foot, hip, 0.4), V.lerp(foot, hip, 0.62), lr * 1.12 + 0.03, null]);
      if (st >= 2 && s > 0.05) {
        // 통통한 닭다리 허벅지
        add(ellipsoid([side * B[0] * 0.52, bodyC[1] - B[1] * 0.5, 0.06], [legR * (1.05 + 0.6 * s), legR * (1.1 + 0.55 * s), legR * (1.05 + 0.5 * s)], undefined, { k: 0.14, paint: 'body' }));
      }
    }
  } else if (SP.lower === 'sitter' || SP.lower === 'frog') {
    const frog = SP.lower === 'frog';
    // 접은 뒷다리 (엉덩이 쪽 큰 근육). 운동을 할수록 크고 탄탄해진다
    const hR = (st === 1 ? 0.22 : P.legR * (frog ? 1.55 : 1.65)) * (1 + 0.45 * s);
    for (const side of [-1, 1]) {
      const hc = [side * B[0] * (frog ? 0.8 : 0.62), hR * (frog ? 0.82 : 0.9), -B[2] * (frog ? 0.15 : 0.12)];
      add(ellipsoid(hc, [hR * (frog ? 0.9 : 0.78), hR * (frog ? 0.85 : 0.95), hR * (frog ? 1.25 : 1.2)], undefined, { k: 0.14, paint: 'body' }));
      if (frog) {
        // 앞으로 뻗은 긴 물갈퀴 발
        // 넓적한 물갈퀴 발 하나 (발가락이 따로 뻗으면 문어 다리처럼 보인다)
        const f0 = [side * (B[0] * 0.8 + hR * 0.25), legR * 0.32, hc[2] + hR * 0.55];
        const f1 = V.add(f0, [side * legR * 0.35, 0, legR * 1.1]);
        add(flatCone(f0, f1, legR * 0.75, legR * 0.7, UP, 0.62, { k: 0.08, paint: 'body' }));
        add(ellipsoid(V.add(f1, [side * legR * 0.1, 0, legR * 0.2]), [legR * 1.15, Math.max(MIN_PART_R, legR * 0.45), legR * 0.8], undefined, { k: 0.08, paint: 'body' }));
        limbEnds.push([f1, legR * 1.5]);
      } else {
        const hp = [side * (B[0] * 0.7 + hR * 0.25), legR * 0.32, hc[2] + hR * 0.6];
        add(ellipsoid(hp, [legR * 0.95, legR * 0.6, legR * 1.3], undefined, { k: 0.1, paint: 'body' }));
        limbEnds.push([hp, legR * 1.3]);
      }
      // 앞다리
      const fr = legR * (0.82 + 0.3 * s);
      // 앞발은 가운데 모아 붙인다 (벌리면 뒷발과, 조금 모으면 서로 스쳐 얇은 틈이 생긴다)
      const paw = [side * legR * 0.7, legR * 0.42, B[2] * (frog ? 0.9 : 0.95) + legR * 0.2];
      const sh = [side * (legR * 0.85 + 0.04), bodyC[1] + B[1] * (st === 1 ? -0.4 : frog ? -0.15 : 0.08), B[2] * 0.5];
      if (st >= 2) add(roundCone(paw, sh, fr, fr * 1.1, { k: 0.1, paint: 'body' }));
      add(ellipsoid(paw, [legR * 0.95, legR * 0.62, legR * 1.15], undefined, { k: 0.08, paint: 'body' }));
      limbEnds.push([paw, legR * 1.3]);
      // 밴드는 뒷발에서 떨어지게 (개구리는 앞다리 위쪽에)
      if (st >= 2) bandAt.push([V.lerp(paw, sh, frog ? 0.52 : 0.36), V.lerp(paw, sh, frog ? 0.6 : 0.42), fr * 1.08 + 0.025, null]);
    }
  } else {
    // 다리 없이 통통한 아랫몸 (운동: 아랫몸이 더 넓고 단단해진다)
    add(ellipsoid([0, B[1] * 0.42, 0.02], [B[0] * (1.02 + 0.3 * s), B[1] * 0.5, B[2] * (1.02 + 0.25 * s)], undefined, { k: 0.3, paint: 'body' }));
  }

  // --- 팔 (운동: 알통, 손목 밴드) ---
  if (P.arm > 0 && (SP.arms === 'arms' || SP.arms === 'small')) {
    const small = SP.arms === 'small';
    const arm = P.arm * (small ? 0.62 : 1);
    const armR = P.armR * (1 + 0.8 * s) * (small ? 0.9 : 1);
    for (const side of [-1, 1]) {
      const sh = [side * B[0] * 0.72, bodyC[1] + B[1] * 0.28, 0.04];
      const hand = V.add(sh, [side * arm * (0.45 + 0.3 * s), -arm * 0.8, arm * 0.32 + (small ? 0.12 : 0)]);
      add(roundCone(sh, hand, armR, armR * 1.2, { k: 0.1, paint: 'body' }));
      limbEnds.push([hand, armR * 1.6]);
      if (s > 0.15) {
        const bi = V.add(V.lerp(sh, hand, 0.32), [side * armR * 0.3, armR * 0.25, armR * 0.25]);
        add(sphere(bi, armR * (0.85 + 0.45 * s), { k: 0.08, paint: 'body' }));
      }
      bandAt.push([V.lerp(sh, hand, 0.7), V.lerp(sh, hand, 0.82), armR * 1.15 + 0.03, null]);
    }
  } else if (SP.arms === 'wings') {
    // 날개: 몸 옆에 붙은 납작한 깃 (운동: 크고 두툼해진다)
    const wr = (st === 1 ? 0.75 : 1) * (1 + 0.3 * s);
    for (const side of [-1, 1]) {
      const { p, n } = bodySurf(side * 1.36, -0.02);
      const c = V.add(p, [0, 0, -0.03]);
      const basis = basisYZ(V.norm([side * 0.28, 1, 0.3]), n);
      add(ellipsoid(c, [0.3 * wr, 0.44 * wr, 0.15 * (1 + 0.4 * s)], basis, { k: 0.1, paint: 'body' }));
      limbEnds.push([V.sub(c, V.mul(basis[1], 0.34 * wr)), 0.2 * wr]);
    }
  } else if (SP.arms === 'flippers' && P.arm > 0) {
    const fl = (0.4 + 0.25 * P.arm) * (1 + 0.3 * s);
    for (const side of [-1, 1]) {
      const { p, n } = bodySurf(side * 1.3, 0.12);
      const a0 = V.sub(p, V.mul(n, 0.1));
      const dir = V.norm([side * 0.8, -0.45, 0.34]); // 아랫몸과 스치지 않게 옆으로
      const b0 = V.add(a0, V.mul(dir, fl));
      const zH = V.norm(V.cross(dir, Z));
      const r1 = 0.17 * (1 + 0.4 * s);
      const r2 = 0.13 * (1 + 0.3 * s);
      add(flatCone(a0, b0, r1, r2, zH, 0.55, { k: 0.1, paint: 'body' }));
      limbEnds.push([b0, 0.24]);
      const rr = r1 + (r2 - r1) * 0.62;
      bandAt.push([V.lerp(a0, b0, 0.56), V.lerp(a0, b0, 0.7), rr + 0.07, { zH, flat: 0.55 }]);
    }
  }
  if (g.wristbands) {
    for (const [w0, w1, r, fl] of bandAt) add(fl ? flatCone(w0, w1, r, r, fl.zH, fl.flat, { k: 0.015, paint: 'band' }) : roundCone(w0, w1, r, r * 1.02, { k: 0.015, paint: 'band' }));
  }

  // --- 완성 단계: 목둘레 갈기 (일찍 일어나기를 많이 했으면 해바라기 꽃잎) ---
  // 꽃잎은 모든 종에, 털 칼라는 털 있는 종에만
  const backUp = t.tailType === 'fluffy' || t.tailType === 'leaf' || t.tailType === 'feather' || SP.back === 'plates';
  if (P.ruff && (g.sunMane || SP.fur)) {
    const ny = headC[1] - H[1] * 0.78;
    const R = (B[0] + H[0]) * 0.5;
    if (g.sunMane) {
      // 해바라기 꽃잎: 바깥으로 뾰족하게 뻗은 납작한 꽃잎 14장
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * Math.PI * 2 + Math.PI / 14;
        const front = Math.max(0, Math.cos(ang));
        // 위로 솟은 꼬리(복슬·잎)·골판과 닿는 등 가운데, 등딱지 위의 꽃잎은 비운다
        if (backUp && Math.cos(ang) < -0.85) continue;
        if (SP.back === 'shell' && Math.cos(ang) < -0.3) continue;
        // 늘어진 귀 밑, 머리가 낮게 붙은 종의 볼 옆은 비운다
        if ((t.earType === 'floppy' || t.species !== 'mochi') && Math.abs(Math.sin(ang)) > 0.9) continue;
        const out = V.norm([Math.sin(ang), 0.12 - 0.25 * front, Math.cos(ang)]);
        const base = [out[0] * R * 0.8, ny + 0.03 - front * 0.12, out[2] * R * 0.74 + 0.02 + headC[2] - 0.05];
        // 앞쪽 꽃잎은 입을 가리지 않게 작게 (말랑이 외 종은 밑동끼리 스치지 않게 덜 줄인다)
        const sc = 1 - (t.species === 'mochi' ? 0.3 : 0.18) * front;
        add(flatCone(base, V.add(base, V.mul(out, 0.42 * sc)), 0.18 * sc, 0.12, UP, 0.85, { k: 0.06, paint: 'mane' }));
      }
    } else {
      for (let i = 0; i < 11; i++) {
        const ang = (i / 11) * Math.PI * 2 + Math.PI / 11;
        if (t.tailType === 'feather' && Math.cos(ang) < -0.85) continue; // 위로 선 꼬리깃과 닿지 않게
        const front = Math.max(0, Math.cos(ang)); // 앞쪽은 입을 가리지 않게 작고 낮게
        const p = [Math.sin(ang) * R * 0.92, ny + (i % 2) * 0.06 - front * 0.12, Math.cos(ang) * R * 0.85 + 0.02];
        add(sphere(p, (0.23 + 0.04 * (i % 2)) * (1 - 0.3 * front), { k: 0.12, paint: 'ruff' }));
      }
    }
    if (!g.abs && SP.fur) add(ellipsoid(V.add(bodyC, [0, B[1] * 0.35, B[2] * 0.72]), [0.22, 0.26, 0.14], undefined, { k: 0.12, paint: 'ruff' }));
  }

  // --- 청소년부터: 볼 옆 털 뭉치 (털 있는 종) ---
  if (P.tufts && SP.fur && !SP.noTufts) {
    for (const side of [-1, 1]) {
      const { p, n } = headSurf(side * 1.32, -0.28);
      add(sphere(V.add(p, V.mul(n, 0.02)), 0.17, { k: 0.12, paint: 'body' }));
      add(sphere(V.add(p, V.add(V.mul(n, 0.08), [0, -0.16, 0.02])), 0.12, { k: 0.12, paint: 'body' }));
    }
  }

  // --- 귀 (시드, 종에 맞게) ---
  const es = t.earSize * P.ear;
  if (t.earType !== 'none') for (const side of [-1, 1]) addEar(t.earType, side, es, headSurf, add, paints);

  // --- 눈 자리 ---
  const eyeShape = EYE_SCALE[t.eyeShape] || EYE_SCALE.round;
  const eyeR = P.eye * (1 + 0.12 * a.smart);
  const eyeEl = SP.eyes === 'bumps' ? 0.42 : st === 1 ? -0.16 : -0.1;
  const faceEl = SP.eyes === 'bumps' ? -0.02 : eyeEl; // 볼·입 위치 기준
  const bumps = [];
  const eyeSpots = [];
  for (const side of [-1, 1]) {
    if (SP.eyes === 'bumps') {
      // 개구리: 머리 위로 솟은 눈 언덕
      const hs = headSurf(side * 0.5, eyeEl);
      const br = eyeR * 1.45;
      const bc = V.sub(hs.p, V.mul(hs.n, br * 0.2));
      add(sphere(bc, br, { k: 0.08, paint: 'body' }));
      bumps.push({ c: bc, R: [br, br, br] });
      const d = V.norm(V.add(hs.n, [side * 0.05, -0.1, 0.85]));
      eyeSpots.push({ s: V.add(bc, V.mul(d, br)), n: d, side });
    } else {
      const { p, n } = headSurf(side * t.eyeGap * 1.05, eyeEl);
      eyeSpots.push({ s: p, n, side });
    }
  }
  const faceHulls = [{ c: headC, R: H }, ...bumps];
  // 안경알 크기: 두 알의 테가 스치듯 닿으면(출력용 테 굵기 0.066 기준) 그 사이가 얇은 틈이 된다.
  //  거의 겹치면 조금 키워 확실히 붙이고(코받침 없음), 스치면 조금 줄여 확실히 떼고 코받침으로 잇는다.
  const eyeX = Math.abs(eyeSpots[1].s[0] - eyeSpots[0].s[0]) / 2;
  const ringGap = eyeX - eyeR * 1.5 * eyeShape[0];
  const shrinkR = (eyeX - 0.12) / eyeShape[0];
  let joined = false;
  let ringR = eyeR * 1.5;
  if (!bumps.length && ringGap < 0.12) {
    if (ringGap >= 0.035 && shrinkR >= eyeR * 1.22) ringR = shrinkR;
    else {
      joined = true;
      ringR = Math.max(ringR, (eyeX + 0.03) / eyeShape[0]);
    }
  }
  const onFace = (q, off = 0) => {
    const r = outerSurf(headC, V.sub(q, headC), faceHulls);
    return { p: V.add(r.p, V.mul(r.n, off)), n: r.n };
  };

  // --- 얼굴 배치: 눈(안경) 위에 머리띠, 그 위에 학사모·해님 머리핀이 서로 닿아 얇은 틈이 생기지 않게 미리 계산 ---
  let faceTop = eyeEl + (g.glasses ? ringR * eyeShape[1] + 0.09 : eyeR * eyeShape[1] + 0.03) / H[1];
  if (bumps.length) {
    const topY = eyeSpots[0].s[1] + (g.glasses ? ringR * eyeShape[1] + 0.09 : eyeR * eyeShape[1] + 0.05);
    faceTop = Math.asin(Math.min(0.98, (topY - headC[1]) / H[1]));
  }
  let bandLo = Math.max(0.35, faceTop + 0.08); // 정면에서 본 고도(라디안)
  let bandHi = Math.min(bandLo + 0.22, 1.38);
  if (bumps.length) {
    // 개구리: 머리띠를 눈 언덕 높이로 둘러, 눈 언덕이 띠 위로 불쑥 솟아 보이게
    bandLo = eyeEl + 0.02;
    bandHi = bandLo + 0.2;
  }
  const BAND_N = [0, 1, -0.1]; // 띠의 축 (뒤로 0.1 기울임: 정면 고도 = 축 고도 + 0.1)

  // --- 머리 위: 학사모(공부) 또는 시드로 정해지는 볏(작은 뿔, 곱슬 털) ---
  let headTop = headC[1] + H[1];
  if (g.cap) {
    const n = V.norm([0, 1, bumps.length ? -0.6 : -0.25]); // 뒤로 살짝 젖혀 쓴 모자 (개구리는 눈 언덕 뒤로 많이 젖혀)
    const G = H.map((v) => v + (bumps.length ? 0.1 : 0.07)); // 납작한 개구리 머리는 모자 테두리가 얇아지지 않게 두껍게
    // 머리띠가 있으면 모자 밑단을 머리띠 윗단에 딱 붙인다 (같은 축으로 잘라 틈이 없게)
    if (g.headband && !bumps.length) add(shellBand(headC, G, BAND_N, bandHi - 0.1 - 0.03, 3, 0.03, { k: 0.03, paint: 'cap' }));
    else add(shellBand(headC, G, n, Math.max(0.66, bandLo - 0.15), 3, bumps.length ? 0.06 : 0.03, { k: 0.03, paint: 'cap' }));
    const bh = 0.07; // 판 두께의 절반 (출력 2mm 이상)
    const half = 0.62 * hr;
    const boardC = V.add(headC, V.mul(n, G[1] * 0.93 + bh));
    const basis = basisYZ(n, [1, 0, 1]); // 45° 돌려 앞에서 마름모로 보이게
    add(roundBox(boardC, [half, bh, half], basis, 0.03, { k: 0.06, paint: 'cap' }));
    const top = V.add(boardC, V.mul(n, bh));
    add(sphere(top, 0.075, { k: 0.02, paint: 'tassel' }));
    const proj = V.norm(V.sub([1, 0, 0], V.mul(n, n[0])));
    const corner = V.add(top, V.mul(proj, half * Math.SQRT2 - 0.06));
    add(roundCone(top, corner, 0.055, 0.055, { k: 0.015, paint: 'tassel' }));
    // 머리 옆면과 나란히 붙어 좁은 틈이 생기지 않게 바깥으로 흔들린 술 (뒤로 젖힌 개구리 모자는 더 바깥으로)
    const end = V.add(corner, bumps.length ? [0.3, -0.12, 0.14] : [0.2, -0.22, 0.05]);
    add(roundCone(corner, end, 0.075, 0.1, { k: 0.02, paint: 'tassel' }));
    add(sphere(end, 0.12, { k: 0.04, paint: 'tassel' }));
    headTop = top[1] + 0.08;
  } else if (t.earType === 'long') {
    // 토끼 귀가 이미 위로 솟아 있으므로 볏은 달지 않는다 (귀와 붙어 얇은 틈이 생기지 않게)
  } else if (t.crest === 'nubs') {
    for (const side of [-1, 1]) {
      const { p, n } = headSurf(side * 0.42, 1.0);
      const dir0 = V.norm(V.add(V.lerp(n, UP, 0.62), V.mul(X, side * t.hornSpread)));
      const axis = V.norm([-0.3, 0, -side]);
      chain(add, V.sub(p, V.mul(n, 0.08)), dir0, 2, 0.17 * P.horn + 0.05, 0.15, 0.11, axis, 0.15 + 0.2 * t.hornCurve, 0.05, 'horn');
    }
  } else if (t.crest === 'tuft') {
    const { p, n } = headSurf(0, 1.2);
    chain(add, V.sub(p, V.mul(n, 0.06)), V.norm(V.add(n, [0, 0.2, 0.35])), 3, 0.14 * P.horn + 0.04, 0.16, 0.125, X, 0.5, 0.08, 'body');
  }

  // --- 꼬리 (시드, 종에 맞게) ---
  const tail = addTail(t.tailType, t.tailSize * P.tail, backSurf, add, B, SP.lower === 'sitter' ? 0.42 : 0.62);

  // --- 등 골판 (공룡): 등줄기와 꼬리 위로 ---
  if (SP.back === 'plates') {
    const sz = 0.7 + 0.3 * P.tail;
    const plates = [];
    // 골판끼리 밑동이 닿아 좁은 틈이 생기지 않게 간격을 둔다
    // 몸이 작은 아기·어린이 때는 골판 하나(+어린이는 꼬리에 하나)
    const els = st <= 2 ? [[0.3, 0.9]] : [[0.64, 0.85], [0.08, 1]];
    for (const [el, k] of els) plates.push({ ...backSurf(Math.PI, el), k });
    if (tail?.top && st >= 3) plates.push({ ...tail.top, k: 0.8 });
    for (const { p, n, k } of plates) {
      const h = 0.46 * sz * k;
      add(flatCone(V.sub(p, V.mul(n, 0.06)), V.add(p, V.mul(n, h)), 0.14 * sz * k + 0.02, 0.1, X, 0.55, { k: 0.05, paint: 'plate' }));
    }
  }

  // --- 주둥이·부리 ---
  let mouthAt = headSurf(0, faceEl - 0.26);
  let mouthOn = true;
  let mouthPaint = true;
  if (SP.snout === 'muzzle' || SP.snout === 'snout') {
    const big = SP.snout === 'snout';
    const base = headSurf(0, eyeEl - (big ? 0.3 : 0.34));
    const mR = big ? [0.34 * hr, 0.22 * hr, 0.27 * hr] : [0.25 * hr, 0.17 * hr, 0.19 * hr];
    const mC = V.add(base.p, V.add(V.mul(base.n, big ? 0 : -0.03), [0, 0, big ? 0.04 : 0.02]));
    add(ellipsoid(mC, mR, undefined, { k: 0.08, paint: 'body' }));
    paints.push({ ...ellipsoid(V.add(mC, [0, -mR[1] * 0.25, mR[2] * 0.2]), mR.map((v) => v * 1.02)), paint: 'belly', soft: 0.04 });
    if (big) {
      for (const side of [-1, 1]) paints.push({ ...sphere(surfE(mC, mR, side * 0.3, 0.32).p, 0.035), paint: 'nose', soft: 0.015 });
    } else {
      const nz = surfE(mC, mR, 0, 0.38);
      add(ellipsoid(V.sub(nz.p, V.mul(nz.n, 0.015)), [0.085, 0.06, 0.055], basisFacing(nz.n), { k: 0.02, paint: 'nose' }));
    }
    mouthAt = surfE(mC, mR, 0, -0.32);
    mouthPaint = false;
  } else if (SP.snout === 'beak') {
    const base = headSurf(0, eyeEl - 0.26);
    const tip = V.add(base.p, V.add(V.mul(base.n, 0.19), [0, -0.04, 0]));
    add(roundCone(V.sub(base.p, V.mul(base.n, 0.05)), tip, 0.15, 0.1, { k: 0.04, paint: 'beak' }));
    mouthAt = { p: tip, n: base.n };
    mouthOn = false;
  } else if (SP.snout === 'whisker') {
    const base = headSurf(0, eyeEl - 0.3);
    for (const side of [-1, 1]) {
      const c = V.add(base.p, V.add(V.mul(base.n, -0.02), [side * 0.1, 0, 0]));
      add(sphere(c, 0.13, { k: 0.06, paint: 'body' }));
      paints.push({ ...sphere(c, 0.14), paint: 'belly', soft: 0.03 });
      for (const j of [-1, 0, 1]) paints.push({ ...sphere(V.add(c, [side * 0.07, j * 0.045, 0.11]), 0.016), paint: 'nose', soft: 0.008 });
    }
    add(ellipsoid(V.add(base.p, V.add(V.mul(base.n, 0.09), [0, 0.08, 0])), [0.075, 0.05, 0.05], basisFacing(base.n), { k: 0.02, paint: 'nose' }));
    mouthAt = { p: V.add(base.p, V.add(V.mul(base.n, 0.06), [0, -0.12, 0])), n: base.n };
    mouthPaint = false;
  }

  // --- 눈 (공부: 크고 초롱초롱하게. STL에도 들어가는 살짝 볼록한 눈 + 화면용 반짝이는 눈) ---
  const eyes = [];
  for (const { s: p, n, side } of eyeSpots) {
    const basis = basisFacing(n);
    const c = V.sub(p, V.mul(n, eyeR * 0.22));
    add(ellipsoid(c, [eyeR * 0.96 * eyeShape[0], eyeR * 0.95 * eyeShape[1], eyeR * 0.5], basis, { k: 0.02, paint: 'eye' }));
    eyes.push({ p: c, s: p, n, r: eyeR, side });
  }

  // --- 안경 (공부): 화면은 가는 테(three.js), STL은 출력 가능한 굵기의 테 ---
  let glasses = null;
  if (g.glasses) {
    const paths = [];
    const rings = [];
    for (const e of eyes) {
      const [bx, by] = basisFacing(e.n);
      // 개구리: 안경알은 눈 언덕 표면을 따라 (언덕과 머리 사이 골짜기 위로 걸치면 빈 공간이 생긴다)
      const bump = bumps[e.side < 0 ? 0 : 1];
      const proj = bump ? (q) => V.add(bump.c, V.mul(V.norm(V.sub(q, bump.c)), bump.R[0])) : (q) => onFace(q).p;
      const pts = [];
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        const q = V.add(e.s, V.add(V.mul(bx, Math.cos(ang) * ringR * eyeShape[0]), V.mul(by, Math.sin(ang) * ringR * eyeShape[1])));
        pts.push(proj(q));
      }
      rings.push({ pts, inner: e.side < 0 ? 0 : 9, outer: e.side < 0 ? 9 : 0, side: e.side });
      paths.push({ pts, closed: true });
    }
    const L = rings[0].pts[rings[0].inner];
    const R = rings[1].pts[rings[1].inner];
    // 코받침: 표면을 따라가게 여러 점으로 (안경알이 가까우면 위로 띄우지 않고 곧게)
    // 개구리가 머리띠를 했으면 코받침 대신 머리띠가 두 알을 잇는다 (코받침이 띠와 스치면 얇은 틈)
    if (!joined && !(bumps.length && g.headband)) {
      const lift = V.len(V.sub(L, R)) > 0.3 ? 0.05 : 0;
      const bridge = [L];
      for (const k of [0.25, 0.5, 0.75]) bridge.push(onFace(V.add(V.lerp(L, R, k), [0, lift * Math.sin(k * Math.PI), 0])).p);
      bridge.push(R);
      paths.push({ pts: bridge, closed: false });
    }
    // 개구리는 다리 없는 코안경 (넓적한 머리 옆으로 다리를 걸칠 곳이 없다)
    for (const r of bumps.length ? [] : rings) {
      const o = r.pts[r.outer];
      const tp = [o];
      for (const az of [0.95, 1.12, 1.28]) tp.push(headSurf(r.side * az, eyeEl + 0.12).p);
      paths.push({ pts: tp, closed: false });
    }
    glasses = { paths };
    // STL용: 머리 표면 위로 띄운 굵은 테 (2mm 이상)
    for (const path of paths) {
      const pts = path.pts.map((q) => onFace(q, 0.04).p);
      const n = path.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < n; i++) printPrims.push(roundCone(pts[i], pts[(i + 1) % pts.length], 0.066, 0.066, { k: 0.04, paint: 'frame' }));
    }
  }

  // --- 이마 층 쌓기: 눈(안경) 위에 머리띠, 그 위에 해님 머리핀. 서로 닿아 얇은 틈이 생기지 않게 자리를 계산한다 ---
  if (g.headband && bumps.length) {
    // 개구리: 납작한 머리에 두른 껍질 띠는 옆 가장자리가 얇아지므로, 굵은 끈을 말아 묶은 머리띠로
    const e = (bandLo + bandHi) / 2;
    const ring = [];
    for (let i = 0; i < 28; i++) {
      const az = (i / 28) * Math.PI * 2;
      ring.push(onHead(headSurf(az, e - 0.1 + 0.1 * Math.cos(az)).p, 0.02).p);
    }
    for (let i = 0; i < ring.length; i++) add(roundCone(ring[i], ring[(i + 1) % ring.length], 0.085, 0.085, { k: 0.03, paint: 'band' }));
  } else if (g.headband) {
    add(shellBand(headC, H.map((v) => v + 0.08), BAND_N, bandLo - 0.1, bandHi - 0.1, 0.03, { k: 0.03, paint: 'band' }));
  }

  // 볼, 주둥이 주변 밝은 색
  for (const side of [-1, 1]) {
    const { p } = headSurf(side * (t.eyeGap + (bumps.length ? 0.55 : 0.4)), faceEl - 0.2);
    paints.push({ ...sphere(p, 0.15 + 0.03 * (st === 1)), paint: 'cheek', soft: 0.06 });
  }
  if (mouthPaint) paints.push({ ...sphere(V.add(mouthAt.p, [0, -0.04, -0.06]), 0.27), paint: 'belly', soft: 0.07 });

  // 배 (거북은 마디가 있는 연노랑 배딱지)
  paints.push({ ...ellipsoid(V.add(bodyC, [0, -B[1] * 0.05, B[2] * 0.62]), [B[0] * 0.62, B[1] * 0.72, B[2] * 0.62]), paint: SP.back === 'shell' ? 'plastron' : 'belly', soft: 0.06 });

  // --- 털 무늬 (시드): 등이 진한 투톤 / 발끝 양말 / 한쪽 눈 얼룩 ---
  if (t.coat === 'twotone') {
    paints.push({ ...ellipsoid(V.add(bodyC, [0, B[1] * 0.3, -B[2] * 0.95]), [B[0] * 1.3, B[1] * 1.3, B[2] * 0.95]), paint: 'coat', soft: 0.08 });
    paints.push({ ...ellipsoid(V.add(headC, [0, H[1] * 0.75, -H[2] * 0.35]), [H[0] * 1.25, H[1] * 0.78, H[2] * 1.05]), paint: 'coat', soft: 0.08 });
  } else if (t.coat === 'socks') {
    for (const [p, r] of limbEnds) paints.push({ ...sphere(p, r), paint: 'sock', soft: 0.05 });
  } else if (t.coat === 'patch') {
    const e = eyes[t.patternOffset > Math.PI ? 0 : 1];
    paints.push({ ...ellipsoid(e.s, [eyeR * 1.85, eyeR * 1.7, eyeR * 1.4], basisFacing(e.n)), paint: 'coat', soft: 0.04 });
  }
  // 거북 등딱지 마디
  if (SP.back === 'shell') {
    const sh = hulls[1];
    for (const [az, el, r] of [[Math.PI, 0.2, 0.2], [Math.PI - 0.62, 0.42, 0.16], [Math.PI + 0.62, 0.42, 0.16], [Math.PI - 0.62, -0.12, 0.16], [Math.PI + 0.62, -0.12, 0.16], [Math.PI, 0.62, 0.14], [Math.PI, -0.3, 0.15]]) {
      const q = surfE(sh.c, sh.R, az, el);
      paints.push({ ...sphere(q.p, r), paint: 'scute', soft: 0.03 });
    }
  }

  // --- 복근 (운동) : 배 가운데 2×3 ---
  if (g.abs) {
    const headBottom = headC[1] - H[1] * 0.75;
    const yTop = Math.min(bodyC[1] + B[1] * 0.25, headBottom - 0.1);
    const yBot = bodyC[1] - B[1] * 0.48;
    const rows = 3;
    const step = (yTop - yBot) / rows;
    for (let r = 0; r < rows; r++) {
      const y = yTop - step * (r + 0.5);
      for (const side of [-1, 1]) {
        const xo = (side * 0.13) / B[0];
        const yo = (y - bodyC[1]) / B[1];
        const u = [xo, yo, Math.sqrt(Math.max(0.05, 1 - xo * xo - yo * yo))];
        const { p, n } = surfDir(bodyC, B, u);
        add(ellipsoid(V.sub(p, V.mul(n, 0.03)), [0.115, step * 0.44, 0.075], basisFacing(n), { k: 0.035, paint: 'abs' }));
      }
    }
  }

  // --- 해님 머리핀 (일찍 일어나기) ---
  if (g.sunPin) {
    // 이마 옆(앞에서 잘 보이는 곳)에 꽂은 해님. 머리띠가 있으면 그 위에 꽂힌다.
    // 개구리처럼 머리가 납작한데 학사모를 썼으면 정수리에 자리가 없으므로 머리 옆에 작게
    const side = bumps.length && g.cap && !g.headband;
    let r = (side ? 0.15 : 0.16) + 0.06 * a.warmth;
    // 머리띠 위: 해님이 아래 안경·눈에 닿지 않을 만큼만 크게
    if (g.headband && !side) r = Math.max(0.13, Math.min(r, ((bandLo + bandHi) / 2 - faceTop - 0.03) * H[1]));
    const rayK = (side ? 0.82 : 1) * Math.min(1, SP.head[1]); // 머리가 작은 종은 햇살도 짧게 (학사모 판에 닿지 않게)
    // 머리띠가 있으면 띠 한가운데, 없으면 안경·눈보다 위
    const sunEl = side ? 0.02 : g.headband ? (bandLo + bandHi) / 2 : Math.min(1.3, Math.max(0.56, faceTop + (r + 0.06) / H[1]));
    const { p, n } = headSurf(side ? -1.1 : bumps.length ? -0.3 : -0.52, sunEl);
    const basis = basisFacing(n);
    const lift = g.headband ? 0.06 : 0.015;
    const c0 = V.add(p, V.mul(n, lift));
    add(ellipsoid(c0, [r, r, 0.08 + lift], basis, { k: 0.03, paint: 'sun' }));
    // 떠오르는 해: 햇살은 위쪽 반에만 (아침 해 느낌, 아래쪽 안경테와 겹치지 않게)
    for (let i = 0; i < 5; i++) {
      const ang = (i / 4) * Math.PI * 0.9 + Math.PI * 0.05;
      const d = V.add(V.mul(basis[0], Math.cos(ang)), V.mul(basis[1], Math.sin(ang)));
      const inner = V.add(c0, V.mul(d, r * 0.8));
      const outer = onHead(V.add(p, V.mul(d, r * rayK * (i % 2 ? 1.55 : 1.85))), lift * 0.6 + 0.02).p;
      add(roundCone(inner, outer, 0.075, 0.068, { k: 0.08, paint: 'ray' }));
    }
  }

  // --- 무늬 (7일 연속마다 1개): 첫 무늬는 이마 한가운데, 이어서 등·뒤통수·옆구리 순서 ---
  // 이마에 머리띠·해님·학사모가 있으면 첫 무늬는 등 위쪽으로
  const slots = g.headband || g.sunPin || g.cap ? PATTERN_SLOTS.slice(1).concat([['b', -2.2, 0.5]]) : PATTERN_SLOTS;
  for (let i = 0; i < a.patterns; i++) {
    const [where, az0, el] = slots[i];
    const az = az0 + Math.sin(t.patternOffset + i * 1.7) * 0.08;
    const { p, n } = where === 'h' ? headSurf(az, el) : backSurf(az, el);
    const rad = (where === 'h' ? 0.2 : 0.19) * (st === 1 ? 0.85 : 1) * (i === 0 && slots === PATTERN_SLOTS ? 0.75 : 1);
    const basis = basisFacing(n);
    const sc = t.spotStyle === 'oval' ? [1.3, 0.78] : t.spotStyle === 'diamond' ? [0.8, 1.2] : [1, 1];
    const spin = i === 0 && slots === PATTERN_SLOTS ? 0 : i * 1.1 + t.patternOffset;
    const bx = V.add(V.mul(basis[0], Math.cos(spin)), V.mul(basis[1], Math.sin(spin)));
    const by = V.cross(basis[2], bx);
    add(ellipsoid(V.sub(p, V.mul(n, 0.035)), [rad * sc[0], rad * sc[1], 0.075], [bx, by, basis[2]], { k: 0.03, paint: 'spot' }));
  }

  // --- 별 흔적 (3일 이상 쉬고 돌아올 때마다 1개): 배 양옆 ---
  for (let i = 0; i < a.stars; i++) {
    const [xo, yo] = STAR_SLOTS[i];
    const { p, n } = surfDir(bodyC, B, [xo, yo, Math.sqrt(Math.max(0.05, 1 - xo * xo - yo * yo))]);
    add(star(V.sub(p, V.mul(n, 0.055)), n, 0.145 * (st === 1 ? 0.8 : 1), 0.15, i * 0.7 + t.starOffset, { k: 0.02, paint: 'star', sharp: 2.3, round: 0.2 }));
  }

  // --- 범위 ---
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const pr of prims.concat(printPrims)) {
    for (let i = 0; i < 3; i++) {
      bounds[i] = Math.min(bounds[i], pr.box[i] - (pr.k ?? 0));
      bounds[i + 3] = Math.max(bounds[i + 3], pr.box[i + 3] + (pr.k ?? 0));
    }
  }
  bounds[1] = Math.max(bounds[1], -0.2);

  return {
    prims,
    printPrims,
    paints,
    features: { eyes, mouth: mouthOn ? { p: mouthAt.p, n: mouthAt.n, wide: SP.mouth === 'wide' ? 2.3 : 1 } : null, eyeR, eyeShape, sparkle: a.smart, glasses },
    palette: pal,
    bounds,
    info: {
      isEgg: false,
      species: t.species,
      height: bounds[4],
      footprint: Math.max(B[0] + legR * 0.8, (bounds[3] - bounds[0]) * 0.45),
      headTop,
      headC,
      mouth: mouthAt.p,
    },
  };
}

const EYE_SCALE = { round: [0.96, 1.15], tall: [0.86, 1.26], wide: [1.06, 1.02] };

// 무늬 자리 [머리(h)/몸통(b), 방위각, 고도]. 개수가 늘어도 앞의 자리는 그대로.
// 머리띠·학사모·해님 머리핀, 등 가운데의 꼬리와 겹치지 않는 곳으로 골랐다.
const PATTERN_SLOTS = [
  ['h', 0, 0.72],
  ['b', Math.PI - 0.62, 0.42],
  ['h', Math.PI, 0.12],
  ['b', -1.95, 0.15],
  ['b', 1.95, 0.15],
  ['b', Math.PI + 0.75, -0.25],
  ['h', Math.PI - 0.8, 0.02],
  ['h', Math.PI + 0.8, 0.02],
  ['b', -2.55, 0.45],
  ['b', 2.55, 0.45],
  ['b', -1.4, -0.35],
  ['b', 1.4, -0.35],
];

// 별 자리: 몸통 앞면의 [가로, 세로] (복근이 있는 가운데는 비워 둔다)
const STAR_SLOTS = [
  [-0.5, -0.1],
  [0.5, -0.1],
  [-0.52, -0.42],
  [0.52, -0.42],
  [-0.46, 0.18],
  [0.46, 0.18],
  [-0.68, -0.26],
  [0.68, -0.26],
];

// ---------- 부품 ----------

function addEar(type, side, es, headSurf, add, paints) {
  if (type === 'round') {
    const { p, n } = headSurf(side * 0.8, 0.8);
    const dir = V.norm(V.lerp(n, UP, 0.3));
    const basis = basisYZ(dir, [side * 0.15, 0, 1]);
    const c = V.add(p, V.mul(dir, 0.2 * es));
    add(ellipsoid(c, [0.3 * es, 0.3 * es, 0.16 * es], basis, { k: 0.1, paint: 'body' }));
    paints.push({ ...ellipsoid(V.add(c, V.add(V.mul(basis[2], 0.13 * es), V.mul(dir, 0.03))), [0.19 * es, 0.19 * es, 0.08], basis), paint: 'inner', soft: 0.03 });
  } else if (type === 'pointy') {
    const { p, n } = headSurf(side * 0.68, 0.82);
    const dir = V.norm(V.add(V.lerp(n, UP, 0.5), [side * 0.08, 0, 0]));
    const a = V.sub(p, V.mul(dir, 0.08));
    const b = V.add(p, V.mul(dir, 0.48 * es));
    add(flatCone(a, b, 0.27 * es, 0.125, [0, 0, 1], 0.66, { k: 0.08, paint: 'body' }));
    const f = basisYZ(dir, [0, 0, 1])[2];
    paints.push({ ...flatCone(V.add(a, V.add(V.mul(f, 0.11 * es), V.mul(dir, 0.1))), V.add(b, V.mul(f, 0.03)), 0.16 * es, 0.04, [0, 0, 1], 0.5), paint: 'inner', soft: 0.025 });
  } else if (type === 'long') {
    const { p, n } = headSurf(side * 0.5, 0.92);
    const dir = V.norm(V.add(V.lerp(n, UP, 0.62), [side * 0.18, 0, -0.05]));
    const a = V.sub(p, V.mul(dir, 0.1));
    const b = V.add(p, V.mul(dir, 0.78 * es));
    add(flatCone(a, b, 0.17 * es, 0.145 * es, [0, 0, 1], 0.68, { k: 0.08, paint: 'body' }));
    const f = basisYZ(dir, [0, 0, 1])[2];
    paints.push({ ...flatCone(V.add(a, V.add(V.mul(f, 0.08 * es), V.mul(dir, 0.18))), V.add(b, V.mul(f, 0.06 * es)), 0.1 * es, 0.08 * es, [0, 0, 1], 0.5), paint: 'inner', soft: 0.025 });
  } else if (type === 'gills') {
    // gills: 우파루파처럼 머리 옆으로 뻗은 세 갈래 깃
    for (const [j, el] of [[0, 0.5], [1, 0.18], [2, -0.14]]) {
      const { p, n } = headSurf(side * (1.22 + 0.08 * j), el);
      const dir = V.norm(V.add(V.add(V.mul(n, 1), [0, 0.55 - 0.32 * j, -0.35]), [side * 0.1, 0, 0]));
      const len = (0.36 - 0.04 * j) * es;
      const a = V.sub(p, V.mul(n, 0.06));
      const b = V.add(p, V.mul(dir, len));
      add(roundCone(a, b, 0.13 * es, Math.max(MIN_PART_R, 0.1 * es), { k: 0.08, paint: 'body' }));
      paints.push({ ...sphere(b, 0.11 * es), paint: 'inner', soft: 0.05 });
    }
  } else {
    // floppy: 옆으로 늘어진 귀
    const { p, n } = headSurf(side * 1.0, 0.68);
    const dir = V.norm([side * 0.42, -0.88, 0.08]);
    const basis = basisYZ(dir, [side * 1, 0, 0.35]);
    const c = V.add(V.add(p, V.mul(dir, 0.3 * es)), V.mul(n, 0.06));
    add(ellipsoid(c, [0.19 * es, 0.42 * es, 0.12 * es], basis, { k: 0.1, paint: 'body' }));
    paints.push({ ...ellipsoid(V.add(c, V.mul(n, 0.02)), [0.06, 0.06, 0.06]), paint: 'inner', soft: 0.001 });
  }
}

function addTail(type, ts, bodySurf, add, B, curlBend = 0.62) {
  if (type === 'none') return null;
  const { p, n } = bodySurf(Math.PI, -0.32);
  if (type === 'ball') {
    add(sphere(V.add(p, V.mul(n, 0.1)), 0.25 * ts, { k: 0.1, paint: 'ruff' }));
  } else if (type === 'curl') {
    // 앉은 종은 덜 말아서 꼬리 끝이 등으로 돌아와 붙지 않게
    chain(add, V.sub(p, V.mul(n, 0.06)), V.norm(V.add(n, [0, 0.35, 0])), 5, 0.14 * ts, 0.13, 0.095, X, curlBend, 0.08, 'body');
  } else if (type === 'long') {
    // 바닥까지 내려와 받침이 되는 긴 꼬리 (3D 출력 시 안정성)
    const p0 = V.sub(p, V.mul(n, 0.05));
    const p1 = [0, Math.max(0.16, p0[1] * 0.5), p0[2] - 0.45 * ts];
    const p2 = [0, 0.09, p0[2] - 0.82 * ts];
    const p3 = [0, 0.34 * ts, p0[2] - 1.02 * ts];
    add(roundCone(p0, p1, 0.17, 0.14, { k: 0.1, paint: 'body' }));
    add(roundCone(p1, p2, 0.14, 0.12, { k: 0.05, paint: 'body' }));
    add(roundCone(p2, p3, 0.12, 0.1, { k: 0.05, paint: 'ruff' }));
  } else if (type === 'fluffy') {
    // fluffy: 여우처럼 크고 복슬한 꼬리 (위로 말려 올라감)
    // 등에서 충분히 떨어져 말려 올라가게 (등과 꼬리 사이에 좁은 틈이 생기지 않게)
    const c1 = V.add(p, V.add(V.mul(n, 0.26 * ts), [0, 0.1 * ts, 0]));
    const c2 = V.add(c1, V.add(V.mul(n, 0.16 * ts), [0, 0.34 * ts, 0]));
    add(ellipsoid(c1, [0.26 * ts, 0.3 * ts, 0.3 * ts], undefined, { k: 0.16, paint: 'body' }));
    add(ellipsoid(c2, [0.24 * ts, 0.3 * ts, 0.24 * ts], basisYZ(V.norm(V.add(UP, V.mul(n, 0.5))), Z), { k: 0.16, paint: 'body' }));
    add(sphere(V.add(c2, V.add(V.mul(n, 0.1 * ts), [0, 0.2 * ts, 0])), 0.16 * ts, { k: 0.12, paint: 'ruff' }));
  } else if (type === 'feather') {
    // 새: 위로 부채처럼 펼친 깃털 세 장
    const q = bodySurf(Math.PI, -0.12);
    for (const j of [-1, 0, 1]) {
      const dir = V.norm(V.add(V.add(V.mul(q.n, 1), [0, 0.85, 0]), V.mul(X, j * 0.62)));
      const len = (0.4 - 0.06 * Math.abs(j)) * ts;
      add(flatCone(V.sub(q.p, V.mul(q.n, 0.08)), V.add(q.p, V.mul(dir, len)), 0.15, 0.115, q.n, 0.62, { k: 0.08, paint: 'body' }));
    }
  } else if (type === 'flipper') {
    // 물범: 바닥에 붙은 꼬리지느러미 두 장 (받침 역할)
    const p0 = [0, 0.1, -B[2] * 0.92];
    for (const side of [-1, 1]) {
      const tip = [side * 0.36 * ts, 0.07, p0[2] - 0.42 * ts];
      add(flatCone(p0, tip, 0.18, 0.14, UP, 0.62, { k: 0.12, paint: 'body' }));
    }
  } else if (type === 'dino') {
    // 공룡: 바닥까지 내려오는 굵은 꼬리 (세 번째 다리처럼 받쳐 준다)
    const p0 = V.sub(p, V.mul(n, 0.12));
    const p1 = [0, Math.max(0.24, p0[1] * 0.55), p0[2] - 0.5 * ts];
    const p2 = [0, 0.13, p0[2] - 0.98 * ts];
    add(roundCone(p0, p1, 0.3, 0.22, { k: 0.12, paint: 'body' }));
    add(roundCone(p1, p2, 0.22, 0.13, { k: 0.06, paint: 'body' }));
    // 꼬리 골판 자리: 등 골판과 떨어지게 꼬리 중간쯤
    const mid = V.lerp(p1, p2, 0.4);
    const up = V.norm(V.add(UP, [0, 0, -0.3]));
    return { top: { p: V.add(mid, V.mul(up, 0.2)), n: up } };
  } else if (type === 'stub') {
    // 거북: 등딱지 아래로 빼꼼 나온 짧은 꼬리
    const q = bodySurf(Math.PI, -0.55);
    add(roundCone(V.sub(q.p, V.mul(q.n, 0.05)), V.add(q.p, V.add(V.mul(q.n, 0.16), [0, -0.05, 0])), 0.13, 0.1, { k: 0.06, paint: 'body' }));
  } else {
    // leaf: 위로 선 납작한 잎 모양
    // 등과 잎 사이가 좁은 틈(출력 시 얇은 곳)이 되지 않게 뒤로 젖히고 밑동을 두툼하게
    const dir = V.norm(V.add(V.mul(n, 0.9), UP));
    const basis = basisYZ(dir, n);
    add(ellipsoid(V.add(p, V.mul(dir, 0.32 * ts)), [0.3 * ts, 0.44 * ts, 0.14 * ts], basis, { k: 0.16, paint: 'ruff' }));
  }
  return null;
}

/** 둥근 원뿔을 이어 휘어지는 사슬 (뿔, 꼬리) */
function chain(add, start, dir, n, segLen, r0, r1, axis, bend, k, paint) {
  let p = start;
  let d = V.norm(dir);
  const joints = [];
  for (let i = 0; i < n; i++) {
    const ra = r0 + ((r1 - r0) * i) / n;
    const rb = r0 + ((r1 - r0) * (i + 1)) / n;
    const q = V.add(p, V.mul(d, segLen));
    add(roundCone(p, q, ra, rb, { k: i === 0 ? k * 1.6 : k, paint }));
    joints.push({ p: q, d, r: rb });
    p = q;
    d = V.norm(V.rot(d, axis, bend));
  }
  return joints;
}

const dirAE = (az, el) => [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];

/** 점 o에서 방향 d로 나간 광선이 여러 타원체({c, R})의 합집합을 빠져나가는 가장 바깥 점과 법선 */
function outerSurf(o, d, hulls) {
  const u = V.norm(d);
  let best = null;
  for (const { c, R } of hulls) {
    const oc = [(o[0] - c[0]) / R[0], (o[1] - c[1]) / R[1], (o[2] - c[2]) / R[2]];
    const du = [u[0] / R[0], u[1] / R[1], u[2] / R[2]];
    const A = V.dot(du, du);
    const Bq = 2 * V.dot(oc, du);
    const C = V.dot(oc, oc) - 1;
    const disc = Bq * Bq - 4 * A * C;
    if (disc < 0) continue;
    const tt = (-Bq + Math.sqrt(disc)) / (2 * A);
    if (tt <= 0 || (best && tt <= best.t)) continue;
    const p = V.add(o, V.mul(u, tt));
    best = { t: tt, p, n: V.norm([(p[0] - c[0]) / (R[0] * R[0]), (p[1] - c[1]) / (R[1] * R[1]), (p[2] - c[2]) / (R[2] * R[2])]) };
  }
  return best ?? surfDir(o, [0.01, 0.01, 0.01], d);
}

/** 타원체 표면의 점과 법선 (방위각 az: 정면 0, 고도 el) */
function surfE(c, R, az, el) {
  return surfDir(c, R, [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]);
}
function surfDir(c, R, d) {
  const u = V.norm(d);
  const p = [c[0] + u[0] * R[0], c[1] + u[1] * R[1], c[2] + u[2] * R[2]];
  const n = V.norm([u[0] / R[0], u[1] / R[1], u[2] / R[2]]);
  return { p, n };
}
