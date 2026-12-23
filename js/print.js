// 3D 출력용 메시 만들기, 검사, STL 쓰기 (순수 함수).
// 기준: 높이 80mm, 평평한 바닥으로 혼자 설 것, 닫힌 메시, 떠 있는 부품 없음, 2mm보다 얇은 곳 없음.

import { petPlan } from './petshape.js';
import { meshFromPlan, GROUND_Y } from './petmesh.js';
import { vertexNormals, evalField } from './sdf.js';

export const PRINT_HEIGHT_MM = 80;
export const MIN_THICKNESS_MM = 2;

/** 출력용 메시 (단위: mm, y가 위). */
export function buildPrintMesh(appearance, { heightMm = PRINT_HEIGHT_MM, cellMm = 0.75 } = {}) {
  const plan = petPlan(appearance);
  // 1차: 실제 높이를 재서 배율을 정한다
  const rough = meshFromPlan(plan, { cell: 0.06, smooth: 0, print: true });
  const h0 = maxY(rough.positions);
  let scale = heightMm / h0;
  const mesh = meshFromPlan(plan, { cell: cellMm / scale, smooth: 2, method: 'tets', print: true });
  scale = heightMm / maxY(mesh.positions); // 다듬은 뒤 다시 맞춤
  const P = new Float32Array(mesh.positions.length);
  for (let i = 0; i < P.length; i++) P[i] = mesh.positions[i] * scale;
  return { plan, scale, modelPositions: mesh.positions, positions: P, indices: mesh.indices };
}

function maxY(P) {
  let m = -Infinity;
  for (let i = 1; i < P.length; i += 3) m = Math.max(m, P[i]);
  return m;
}

/** 메시 구조 검사: 닫힘, 방향 일관성, 덩어리 수, 크기, 부피, 바닥, 자립 */
export function analyzeMesh(P, I) {
  const nv = P.length / 3;
  const nt = I.length / 3;
  // 모서리 검사
  const directed = new Map();
  let degenerate = 0;
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3];
    const b = I[t * 3 + 1];
    const c = I[t * 3 + 2];
    if (a === b || b === c || a === c) degenerate++;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = u * nv + v;
      directed.set(key, (directed.get(key) || 0) + 1);
    }
  }
  let boundary = 0;
  let nonManifold = 0;
  let flipped = 0;
  for (const [key, cnt] of directed) {
    const u = Math.floor(key / nv);
    const v = key % nv;
    const rev = directed.get(v * nv + u) || 0;
    if (cnt > 1) nonManifold++;
    if (rev === 0) boundary++;
    else if (rev !== cnt) flipped++;
  }

  // 덩어리 수 (떠 있는 부품)
  const parent = new Int32Array(nv).map((_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const used = new Uint8Array(nv);
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3];
    used[a] = used[I[t * 3 + 1]] = used[I[t * 3 + 2]] = 1;
    for (const b of [I[t * 3 + 1], I[t * 3 + 2]]) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    }
  }
  const roots = new Set();
  for (let v = 0; v < nv; v++) if (used[v]) roots.add(find(v));

  // 크기, 부피, 무게중심
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < nv; v++)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], P[v * 3 + k]);
      max[k] = Math.max(max[k], P[v * 3 + k]);
    }
  let vol = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let bottomArea = 0;
  for (let t = 0; t < nt; t++) {
    const a = I[t * 3] * 3;
    const b = I[t * 3 + 1] * 3;
    const c = I[t * 3 + 2] * 3;
    const v6 =
      P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) -
      P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) +
      P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
    vol += v6;
    cx += v6 * (P[a] + P[b] + P[c]);
    cy += v6 * (P[a + 1] + P[b + 1] + P[c + 1]);
    cz += v6 * (P[a + 2] + P[b + 2] + P[c + 2]);
    const flat = Math.max(P[a + 1], P[b + 1], P[c + 1]) - min[1] < 0.05;
    if (flat) {
      const ux = P[b] - P[a];
      const uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a];
      const vz = P[c + 2] - P[a + 2];
      bottomArea += Math.abs(ux * vz - uz * vx) / 2;
    }
  }
  const volume = vol / 6;
  const com = [cx / (4 * vol), cy / (4 * vol), cz / (4 * vol)];

  // 자립: 무게중심이 바닥 접지면(볼록 껍질) 안에 있는지
  const pts = [];
  for (let v = 0; v < nv; v++) if (P[v * 3 + 1] - min[1] < 0.05) pts.push([P[v * 3], P[v * 3 + 2]]);
  const hull = convexHull(pts);
  const margin = hull.length >= 3 ? insideMargin(hull, [com[0], com[2]]) : -Infinity;

  return {
    vertices: nv,
    triangles: nt,
    degenerate,
    boundaryEdges: boundary,
    nonManifoldEdges: nonManifold,
    flippedEdges: flipped,
    closed: boundary === 0 && nonManifold === 0 && flipped === 0,
    components: roots.size,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    minY: min[1],
    volume,
    bottomArea,
    com,
    stabilityMargin: margin,
    stable: margin > 1,
  };
}

/**
 * 두께 검사: 표면의 각 점에서 안쪽으로 광선을 쏴 반대편까지 거리를 잰다 (SDF 구 추적).
 * 결과는 mm. stride로 표본 수를 줄일 수 있다.
 */
export function thicknessCheck(plan, modelPositions, indices, scale, { minMm = MIN_THICKNESS_MM, stride = 1 } = {}) {
  const N = vertexNormals(modelPositions, indices);
  const prims = plan.printPrims?.length ? plan.prims.concat(plan.printPrims) : plan.prims;
  const minStep = 0.15 / scale; // 0.15mm
  let checked = 0;
  let thin = 0;
  let minFound = Infinity;
  const thinPoints = [];
  for (let v = 0; v < modelPositions.length / 3; v += stride) {
    const px = modelPositions[v * 3];
    const py = modelPositions[v * 3 + 1];
    const pz = modelPositions[v * 3 + 2];
    // 바닥 1mm 이내는 출력판에 붙는 접촉부라 부품 두께 검사에서 뺀다
    if (py * scale < 1) continue;
    // 실제 표면 법선 = 거리장의 기울기 (메시 법선은 뾰족한 끝에서 부정확)
    const e = 0.25 / scale;
    let nx = evalField(prims, [px + e, py, pz], GROUND_Y) - evalField(prims, [px - e, py, pz], GROUND_Y);
    let ny = evalField(prims, [px, py + e, pz], GROUND_Y) - evalField(prims, [px, py - e, pz], GROUND_Y);
    let nz = evalField(prims, [px, py, pz + e], GROUND_Y) - evalField(prims, [px, py, pz - e], GROUND_Y);
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-9) {
      nx = N[v * 3];
      ny = N[v * 3 + 1];
      nz = N[v * 3 + 2];
    } else {
      nx /= nl;
      ny /= nl;
      nz /= nl;
    }
    // 1) 메시 정점은 다듬기 때문에 실제 표면과 조금 어긋날 수 있다: 먼저 실제 표면 안으로 들어간다
    let t = -2 * minStep;
    let entry = null;
    for (let i = 0; i < 40 && t < 8 * minStep; i++) {
      const d = evalField(prims, [px - nx * t, py - ny * t, pz - nz * t], GROUND_Y);
      if (d < 0) {
        entry = t;
        break;
      }
      t += minStep * 0.5;
    }
    checked++;
    if (entry == null) continue;
    // 2) 안에서 반대편 표면까지 구 추적
    let exit = null;
    t = entry + minStep;
    for (let i = 0; i < 300 && t < 6; i++) {
      const d = evalField(prims, [px - nx * t, py - ny * t, pz - nz * t], GROUND_Y);
      if (d > 0) {
        exit = t;
        break;
      }
      t += Math.max(-d, minStep);
    }
    if (exit == null) continue;
    // 바닥면으로 빠져나간 광선은 출력판에 붙는 부분이므로 얇은 부품이 아니다
    if (py - ny * exit <= GROUND_Y + 2 * minStep) continue;
    const mm = (exit - entry) * scale;
    if (mm < minFound) minFound = mm;
    if (mm < minMm) {
      thin++;
      if (thinPoints.length < 20) thinPoints.push([px * scale, py * scale, pz * scale, mm]);
    }
  }
  return { checked, thin, minMm: minFound, ok: thin === 0, thinPoints };
}

/** 이진 STL (Z가 위). 화면 좌표(y 위)를 x축으로 90° 돌린다. */
export function toSTL(P, I, name = 'habit-pet') {
  const nt = I.length / 3;
  const buf = new ArrayBuffer(84 + nt * 50);
  const dv = new DataView(buf);
  const header = `${name} - habit pet figure (mm)`.slice(0, 79);
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i) & 0x7f);
  dv.setUint32(80, nt, true);
  let o = 84;
  const tr = (v) => [P[v * 3], -P[v * 3 + 2], P[v * 3 + 1]];
  for (let t = 0; t < nt; t++) {
    const a = tr(I[t * 3]);
    const b = tr(I[t * 3 + 1]);
    const c = tr(I[t * 3 + 2]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = n.map((x) => x / l);
    for (const vec of [n, a, b, c]) {
      dv.setFloat32(o, vec[0], true);
      dv.setFloat32(o + 4, vec[1], true);
      dv.setFloat32(o + 8, vec[2], true);
      o += 12;
    }
    dv.setUint16(o, 0, true);
    o += 2;
  }
  return buf;
}

/** STL 파일을 다시 읽어 정점·면으로 (검증용) */
export function parseSTL(buf) {
  const dv = new DataView(buf);
  const nt = dv.getUint32(80, true);
  const map = new Map();
  const P = [];
  const I = new Uint32Array(nt * 3);
  let o = 84;
  for (let t = 0; t < nt; t++) {
    o += 12;
    for (let k = 0; k < 3; k++) {
      const x = dv.getFloat32(o, true);
      const y = dv.getFloat32(o + 4, true);
      const z = dv.getFloat32(o + 8, true);
      o += 12;
      const key = `${x},${y},${z}`;
      let id = map.get(key);
      if (id == null) {
        id = P.length / 3;
        map.set(key, id);
        // 다시 y가 위인 좌표로
        P.push(x, z, -y);
      }
      I[t * 3 + k] = id;
    }
    o += 2;
  }
  return { positions: Float32Array.from(P), indices: I };
}

/** 전체 검사 묶음 */
export function runPrintChecks(appearance, opts = {}) {
  const pm = buildPrintMesh(appearance, opts);
  const mesh = analyzeMesh(pm.positions, pm.indices);
  const thick = thicknessCheck(pm.plan, pm.modelPositions, pm.indices, pm.scale, { stride: opts.stride ?? 1 });
  const items = [
    { id: 'closed', label: '닫힌 메시', ok: mesh.closed && mesh.degenerate === 0, detail: `열린 모서리 ${mesh.boundaryEdges}, 겹친 모서리 ${mesh.nonManifoldEdges}` },
    { id: 'single', label: '떠 있는 부품 없음', ok: mesh.components === 1, detail: `덩어리 ${mesh.components}개` },
    { id: 'thick', label: `${MIN_THICKNESS_MM}mm보다 얇은 곳 없음`, ok: thick.ok, detail: `가장 얇은 곳 ${thick.minMm.toFixed(1)}mm` },
    { id: 'height', label: `높이 ${PRINT_HEIGHT_MM}mm`, ok: Math.abs(mesh.size[1] - PRINT_HEIGHT_MM) < 0.5, detail: `${mesh.size.map((x) => x.toFixed(1)).join(' × ')} mm (가로×높이×깊이)` },
    { id: 'flat', label: '평평한 바닥', ok: Math.abs(mesh.minY) < 0.01 && mesh.bottomArea > 80, detail: `바닥 면적 ${mesh.bottomArea.toFixed(0)}mm²` },
    { id: 'stand', label: '혼자 설 수 있음', ok: mesh.stable, detail: `무게중심 여유 ${mesh.stabilityMargin.toFixed(1)}mm` },
  ];
  return { ...pm, mesh, thick, items, ok: items.every((x) => x.ok) };
}

// ---------- 2D 도우미 ----------
function convexHull(pts) {
  if (pts.length < 3) return pts.slice();
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** 점이 볼록 다각형(반시계) 안쪽으로 얼마나 들어가 있는지. 밖이면 음수. */
function insideMargin(hull, q) {
  let m = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const l = Math.hypot(ex, ey) || 1;
    const d = (ex * (q[1] - a[1]) - ey * (q[0] - a[0])) / l;
    m = Math.min(m, d);
  }
  return m;
}
