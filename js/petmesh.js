// 설계도 → 색칠된 하나의 메시 (순수 함수). 화면 표시용.
import { petPlan } from './petshape.js';
import { sampleGrid, surfaceNets, marchingTets, smoothMesh, vertexNormals, evalField } from './sdf.js';

export const GROUND_Y = 0;

const sstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** 메시 만들기. cell이 작을수록 곱다(느리다). */
export function meshFromPlan(plan, { cell = 0.05, smooth = 1, method = 'nets', print = false } = {}) {
  const prims = print && plan.printPrims?.length ? plan.prims.concat(plan.printPrims) : plan.prims;
  const grid = sampleGrid(prims, plan.bounds, cell, GROUND_Y);
  const raw = method === 'tets' ? marchingTets(grid) : surfaceNets(grid);
  let P = raw.positions;
  if (smooth) {
    P = smoothMesh(P, raw.indices, smooth, GROUND_Y + 1e-4);
    for (let i = 1; i < P.length; i += 3) if (P[i] < GROUND_Y) P[i] = GROUND_Y;
  }
  return { positions: P, indices: raw.indices };
}

export function buildPetMesh(a, opts = {}) {
  const plan = petPlan(a);
  const { positions, indices } = meshFromPlan(plan, opts);
  const normals = vertexNormals(positions, indices);
  const colors = paintVertices(plan, positions, normals, opts.ao !== false);
  return { plan, positions, indices, normals, colors };
}

/** 정점 색 (sRGB 0~1): 부위별 색 + 배·볼·귀 안쪽 영역 + 오목한 곳 그늘(AO) */
export function paintVertices(plan, P, N, ao = true) {
  const pal = plan.palette;
  const base = plan.info.isEgg ? pal.egg : pal.body;
  const geo = plan.prims.filter((p) => p.paint && p.paint !== 'body' && p.paint !== 'egg');
  // 뒤에 올수록 위에 칠해진다
  const order = ['shell', 'ruff', 'mane', 'plate', 'horn', 'claw', 'beak', 'spot', 'abs', 'star', 'band', 'ray', 'sun', 'cap', 'tassel', 'frame', 'nose', 'eye'];
  const width = { ruff: 0.07, mane: 0.06, horn: 0.05, abs: 0.03, band: 0.03, cap: 0.035, tassel: 0.03, shell: 0.04, plate: 0.05, beak: 0.03, nose: 0.02 };
  geo.sort((a, b) => order.indexOf(a.paint) - order.indexOf(b.paint));
  const out = new Float32Array(P.length);
  const p = [0, 0, 0];
  for (let v = 0; v < P.length; v += 3) {
    p[0] = P[v];
    p[1] = P[v + 1];
    p[2] = P[v + 2];
    let r = base[0];
    let g = base[1];
    let b = base[2];
    const blend = (c, m) => {
      if (m <= 0) return;
      r += (c[0] - r) * m;
      g += (c[1] - g) * m;
      b += (c[2] - b) * m;
    };
    for (const rg of plan.paints) {
      if (!inBoxPad(p, rg.box, 0.1)) continue;
      const soft = rg.soft ?? 0.04;
      blend(pal[rg.paint], sstep(soft, -soft, rg.f(p[0], p[1], p[2])));
    }
    for (const pr of geo) {
      if (!inBoxPad(p, pr.box, 0.08)) continue;
      const d = pr.f(p[0], p[1], p[2]);
      const w = width[pr.paint] ?? 0.025;
      const col = pr.paint === 'ruff' ? pal.belly : pal[pr.paint];
      blend(col, sstep(w, -0.005, d));
    }
    if (ao) {
      const nx = N[v];
      const ny = N[v + 1];
      const nz = N[v + 2];
      let occ = 0;
      let sca = 1;
      for (let i = 1; i <= 4; i++) {
        const h = 0.035 * i;
        const d = evalField(plan.prims, [p[0] + nx * h, p[1] + ny * h, p[2] + nz * h], GROUND_Y);
        occ += (h - Math.min(h, d)) * sca;
        sca *= 0.75;
      }
      let k = Math.min(1, Math.max(0, 1 - 3.2 * occ));
      k *= 0.78 + 0.22 * Math.min(1, p[1] / 0.35); // 바닥 근처 접지 그늘
      const f = 0.62 + 0.38 * k;
      r *= f;
      g *= f;
      b *= f;
    }
    out[v] = r;
    out[v + 1] = g;
    out[v + 2] = b;
  }
  return out;
}

function inBoxPad(p, b, pad) {
  return p[0] >= b[0] - pad && p[1] >= b[1] - pad && p[2] >= b[2] - pad && p[0] <= b[3] + pad && p[1] <= b[4] + pad && p[2] <= b[5] + pad;
}
