// 부호 거리장(SDF)으로 펫을 "하나로 이어진 몸"으로 만들고 메시로 바꾼다.
// 화면 표시와 STL 출력이 같은 코드를 쓴다. three.js에 의존하지 않는 순수 함수.

// ---------- 벡터 ----------
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]),
  norm: (a) => {
    const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  /** 축 axis(단위벡터) 둘레로 ang 회전 (로드리게스) */
  rot: (v, axis, ang) => {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const d = V.dot(axis, v) * (1 - c);
    const x = V.cross(axis, v);
    return [v[0] * c + x[0] * s + axis[0] * d, v[1] * c + x[1] * s + axis[1] * d, v[2] * c + x[2] * s + axis[2] * d];
  },
};

/** y축을 yDir에 맞추고 z축을 zHint 쪽으로 둔 직교 기저 [x, y, z] */
export function basisYZ(yDir, zHint) {
  const y = V.norm(yDir);
  let x = V.cross(y, zHint);
  if (V.len(x) < 1e-6) x = V.cross(y, [1, 0, 0]);
  x = V.norm(x);
  const z = V.cross(x, y);
  return [x, y, z];
}
/** z축을 n에 맞추고 y축을 위쪽으로 둔 기저 */
export function basisFacing(n) {
  const nn = V.norm(n);
  let up = V.sub([0, 1, 0], V.mul(nn, nn[1]));
  if (V.len(up) < 1e-6) up = [0, 0, -1];
  const y = V.norm(up);
  const x = V.cross(y, nn);
  return [x, y, nn];
}

// ---------- 부드러운 합치기 ----------
export function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return (a < b ? a : b) - h * h * k * 0.25;
}

// ---------- 기본 도형 ----------
// 각 도형: { f(x,y,z) → 거리, box: [x0,y0,z0,x1,y1,z1], k: 합칠 때 부드러움, paint }

function box(c, r) {
  return [c[0] - r, c[1] - r, c[2] - r, c[0] + r, c[1] + r, c[2] + r];
}

export function sphere(c, r, opt = {}) {
  const [cx, cy, cz] = c;
  return {
    ...opt,
    f: (x, y, z) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r,
    box: box(c, r),
  };
}

/** 회전된 타원체. basis = [x축, y축, z축] (월드 기준 단위벡터) */
export function ellipsoid(c, radii, basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], opt = {}) {
  const [cx, cy, cz] = c;
  const [rx, ry, rz] = radii;
  const [ux, uy, uz] = basis;
  return {
    ...opt,
    f: (x, y, z) => {
      const px = x - cx;
      const py = y - cy;
      const pz = z - cz;
      const lx = (px * ux[0] + py * ux[1] + pz * ux[2]) / rx;
      const ly = (px * uy[0] + py * uy[1] + pz * uy[2]) / ry;
      const lz = (px * uz[0] + py * uz[1] + pz * uz[2]) / rz;
      const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
      const k1 = Math.sqrt((lx / rx) ** 2 + (ly / ry) ** 2 + (lz / rz) ** 2);
      return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
    },
    box: box(c, Math.max(rx, ry, rz)),
  };
}

/** 두 점 사이 굵기가 변하는 둥근 원뿔 (팔, 다리, 뿔, 꼬리) */
export function roundCone(a, b, r1, r2, opt = {}) {
  return { ...opt, f: roundConeFn(a, b, r1, r2), box: segBox(a, b, Math.max(r1, r2)) };
}

function segBox(a, b, r) {
  return [
    Math.min(a[0], b[0]) - r,
    Math.min(a[1], b[1]) - r,
    Math.min(a[2], b[2]) - r,
    Math.max(a[0], b[0]) + r,
    Math.max(a[1], b[1]) + r,
    Math.max(a[2], b[2]) + r,
  ];
}

function roundConeFn(a, b, r1, r2) {
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const srr = Math.sign(rr);
  return (x, y, z) => {
    const pax = x - a[0];
    const pay = y - a[1];
    const paz = z - a[2];
    const yy = pax * bax + pay * bay + paz * baz;
    const zz = yy - l2;
    const qx = pax * l2 - bax * yy;
    const qy = pay * l2 - bay * yy;
    const qz = paz * l2 - baz * yy;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * l2;
    const z2 = zz * zz * l2;
    const k = srr * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
  };
}

/** 납작하게 누른 둥근 원뿔 (고양이 귀, 토끼 귀). flat = 두께 방향(z) 비율 */
export function flatCone(a, b, r1, r2, zHint, flat, opt = {}) {
  const [ux, uy, uz] = basisYZ(V.sub(b, a), zHint);
  const lb = V.len(V.sub(b, a));
  const inner = roundConeFn([0, 0, 0], [0, lb, 0], r1, r2);
  return {
    ...opt,
    f: (x, y, z) => {
      const px = x - a[0];
      const py = y - a[1];
      const pz = z - a[2];
      const lx = px * ux[0] + py * ux[1] + pz * ux[2];
      const ly = px * uy[0] + py * uy[1] + pz * uy[2];
      const lz = (px * uz[0] + py * uz[1] + pz * uz[2]) / flat;
      return inner(lx, ly, lz) * flat;
    },
    box: segBox(a, b, Math.max(r1, r2)),
  };
}

/** 표면에 붙는 오각 별 (두께 있는 판) */
export function star(c, n, R, thick, spin = 0, opt = {}) {
  const [bx, by, bz] = basisFacing(n);
  const cs = Math.cos(spin);
  const sn = Math.sin(spin);
  const N = 5;
  const m = opt.sharp ?? 2.6; // 2에 가까울수록 통통한 별
  const an = Math.PI / N;
  const en = Math.PI / m;
  const acx = Math.cos(an);
  const acy = Math.sin(an);
  const ecx = Math.cos(en);
  const ecy = Math.sin(en);
  const round = R * (opt.round ?? 0.12);
  const r = R - round;
  const star2 = (px, py) => {
    const bn = mod(Math.atan2(px, py), 2 * an) - an;
    const l = Math.sqrt(px * px + py * py);
    let qx = l * Math.cos(bn) - r * acx;
    let qy = l * Math.abs(Math.sin(bn)) - r * acy;
    const t = Math.min(Math.max(-(qx * ecx + qy * ecy), 0), (r * acy) / ecy);
    qx += ecx * t;
    qy += ecy * t;
    return Math.sqrt(qx * qx + qy * qy) * Math.sign(qx) - round;
  };
  return {
    ...opt,
    f: (x, y, z) => {
      const px = x - c[0];
      const py = y - c[1];
      const pz = z - c[2];
      const lx0 = px * bx[0] + py * bx[1] + pz * bx[2];
      const ly0 = px * by[0] + py * by[1] + pz * by[2];
      const lz = px * bz[0] + py * bz[1] + pz * bz[2];
      const lx = lx0 * cs - ly0 * sn;
      const ly = lx0 * sn + ly0 * cs;
      const dx = star2(lx, ly);
      const dz = Math.abs(lz) - thick / 2;
      const ox = Math.max(dx, 0);
      const oz = Math.max(dz, 0);
      return Math.min(Math.max(dx, dz), 0) + Math.sqrt(ox * ox + oz * oz);
    },
    box: box(c, R + thick),
  };
}

/**
 * 타원체 껍질을 고도각으로 자른 덩어리 (머리띠, 모자 밑동). n: 기준 축, aLo~aHi: 그 축에서 잰 고도(라디안).
 * 평면이 아니라 중심을 지나는 원뿔로 자르므로 가장자리가 표면과 거의 직각으로 만나
 * 얇은 날(출력하면 부러지는 부분)이 생기지 않는다. round: 가장자리 둥글기.
 */
export function shellBand(c, radii, n, aLo, aHi, round = 0.02, opt = {}) {
  const e = ellipsoid(c, radii);
  const [nx, ny, nz] = V.norm(n);
  return {
    ...opt,
    f: (x, y, z) => {
      const px = x - c[0];
      const py = y - c[1];
      const pz = z - c[2];
      const l = Math.sqrt(px * px + py * py + pz * pz) || 1e-9;
      const el = Math.asin(Math.max(-1, Math.min(1, (px * nx + py * ny + pz * nz) / l)));
      const cut = Math.max((aLo - el) * l, (el - aHi) * l);
      return smax(e.f(x, y, z), cut, round);
    },
    box: e.box,
  };
}

export function smax(a, b, k) {
  return -smin(-a, -b, k);
}

/** 모서리가 둥근 상자. half: 반 길이, basis: [x축, y축, z축], round: 모서리 반지름 */
export function roundBox(c, half, basis, round, opt = {}) {
  const [ux, uy, uz] = basis;
  const hx = half[0] - round;
  const hy = half[1] - round;
  const hz = half[2] - round;
  const R = Math.sqrt(half[0] ** 2 + half[1] ** 2 + half[2] ** 2);
  return {
    ...opt,
    f: (x, y, z) => {
      const px = x - c[0];
      const py = y - c[1];
      const pz = z - c[2];
      const qx = Math.abs(px * ux[0] + py * ux[1] + pz * ux[2]) - hx;
      const qy = Math.abs(px * uy[0] + py * uy[1] + pz * uy[2]) - hy;
      const qz = Math.abs(px * uz[0] + py * uz[1] + pz * uz[2]) - hz;
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const oz = Math.max(qz, 0);
      return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - round;
    },
    box: box(c, R),
  };
}

/** 위가 좁은 알 모양 */
export function egg(c, rx, ry, opt = {}) {
  const [cx, cy, cz] = c;
  return {
    ...opt,
    f: (x, y, z) => {
      const ly = (y - cy) / ry;
      const taper = 1 - 0.17 * Math.max(-1, Math.min(1, ly));
      const lx = (x - cx) / (rx * taper);
      const lz = (z - cz) / (rx * taper);
      const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
      return (k0 - 1) * Math.min(rx * 0.83, ry);
    },
    box: [cx - rx * 1.2, cy - ry, cz - rx * 1.2, cx + rx * 1.2, cy + ry, cz + rx * 1.2],
  };
}

function mod(a, b) {
  return a - b * Math.floor(a / b);
}

// ---------- 거리장 ----------

function inBox(p, b, pad) {
  return p[0] >= b[0] - pad && p[1] >= b[1] - pad && p[2] >= b[2] - pad && p[0] <= b[3] + pad && p[1] <= b[4] + pad && p[2] <= b[5] + pad;
}

const FAR = 1e3;

/** 한 점의 거리. groundY가 있으면 그 아래를 잘라 바닥을 평평하게 한다. */
export function evalField(prims, p, groundY = null) {
  let d = FAR;
  for (const pr of prims) {
    const k = pr.k ?? 0;
    if (!inBox(p, pr.box, k + 0.02)) continue;
    d = smin(d, pr.f(p[0], p[1], p[2]), k);
  }
  if (groundY != null) d = Math.max(d, groundY - p[1]);
  return d;
}

/** 격자에 거리장을 채운다. 도형마다 자기 상자 안만 계산해 빠르다. */
export function sampleGrid(prims, bounds, cell, groundY = null) {
  const pad = cell * 2;
  const ox = bounds[0] - pad;
  const oy = (groundY != null ? Math.max(bounds[1], groundY) : bounds[1]) - pad - cell * 0.37;
  const oz = bounds[2] - pad;
  const nx = Math.ceil((bounds[3] + pad - ox) / cell) + 1;
  const ny = Math.ceil((bounds[4] + pad - oy) / cell) + 1;
  const nz = Math.ceil((bounds[5] + pad - oz) / cell) + 1;
  const F = new Float32Array(nx * ny * nz).fill(FAR);
  for (const pr of prims) {
    const k = (pr.k ?? 0) + 0.02;
    const b = pr.box;
    const x0 = Math.max(0, Math.floor((b[0] - k - ox) / cell));
    const y0 = Math.max(0, Math.floor((b[1] - k - oy) / cell));
    const z0 = Math.max(0, Math.floor((b[2] - k - oz) / cell));
    const x1 = Math.min(nx - 1, Math.ceil((b[3] + k - ox) / cell));
    const y1 = Math.min(ny - 1, Math.ceil((b[4] + k - oy) / cell));
    const z1 = Math.min(nz - 1, Math.ceil((b[5] + k - oz) / cell));
    const f = pr.f;
    const kk = pr.k ?? 0;
    for (let z = z0; z <= z1; z++) {
      const pz = oz + z * cell;
      for (let y = y0; y <= y1; y++) {
        const py = oy + y * cell;
        let idx = (z * ny + y) * nx + x0;
        for (let x = x0; x <= x1; x++, idx++) {
          F[idx] = smin(F[idx], f(ox + x * cell, py, pz), kk);
        }
      }
    }
  }
  if (groundY != null) {
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++) {
        const cut = groundY - (oy + y * cell);
        let idx = (z * ny + y) * nx;
        for (let x = 0; x < nx; x++, idx++) if (F[idx] < cut) F[idx] = cut;
      }
  }
  // 가장자리는 항상 바깥(닫힌 메시 보장)
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++)
        if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) F[(z * ny + y) * nx + x] = Math.max(F[(z * ny + y) * nx + x], cell);
  return { F, nx, ny, nz, origin: [ox, oy, oz], cell };
}

// ---------- Surface Nets 메싱 ----------
const CORNERS = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];
const EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

/** 격자 → 닫힌 삼각형 메시 { positions: Float32Array, indices: Uint32Array } */
export function surfaceNets(grid) {
  const { F, nx, ny, nz, origin, cell } = grid;
  const cx = nx - 1;
  const cy = ny - 1;
  const cz = nz - 1;
  const vid = new Int32Array(cx * cy * cz).fill(-1);
  const pos = [];
  const idx = [];
  const val = new Float64Array(8);
  const at = (x, y, z) => F[(z * ny + y) * nx + x];

  for (let z = 0; z < cz; z++)
    for (let y = 0; y < cy; y++)
      for (let x = 0; x < cx; x++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const o = CORNERS[c];
          const v = at(x + o[0], y + o[1], z + o[2]);
          val[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [a, b] of EDGES) {
          const ia = (mask >> a) & 1;
          const ib = (mask >> b) & 1;
          if (ia === ib) continue;
          const t = val[a] / (val[a] - val[b]);
          const A = CORNERS[a];
          const B = CORNERS[b];
          sx += A[0] + (B[0] - A[0]) * t;
          sy += A[1] + (B[1] - A[1]) * t;
          sz += A[2] + (B[2] - A[2]) * t;
          n++;
        }
        vid[(z * cy + y) * cx + x] = pos.length / 3;
        pos.push(origin[0] + (x + sx / n) * cell, origin[1] + (y + sy / n) * cell, origin[2] + (z + sz / n) * cell);
      }

  const cellV = (x, y, z) => vid[(z * cy + y) * cx + x];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // 짧은 대각선으로 나눈다
    const dac = dist2(pos, a, c);
    const dbd = dist2(pos, b, d);
    let tris = dac <= dbd ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    if (flip) tris = [tris[0], tris[2], tris[1], tris[3], tris[5], tris[4]];
    idx.push(...tris);
  };

  for (let z = 0; z < cz; z++)
    for (let y = 0; y < cy; y++)
      for (let x = 0; x < cx; x++) {
        const inside0 = at(x, y, z) < 0;
        // x 방향 모서리
        if (y > 0 && z > 0 && inside0 !== at(x + 1, y, z) < 0)
          quad(cellV(x, y, z), cellV(x, y - 1, z), cellV(x, y - 1, z - 1), cellV(x, y, z - 1), !inside0);
        // y 방향 모서리
        if (x > 0 && z > 0 && inside0 !== at(x, y + 1, z) < 0)
          quad(cellV(x, y, z), cellV(x, y, z - 1), cellV(x - 1, y, z - 1), cellV(x - 1, y, z), !inside0);
        // z 방향 모서리
        if (x > 0 && y > 0 && inside0 !== at(x, y, z + 1) < 0)
          quad(cellV(x, y, z), cellV(x - 1, y, z), cellV(x - 1, y - 1, z), cellV(x, y - 1, z), !inside0);
      }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

function dist2(p, a, b) {
  const dx = p[a * 3] - p[b * 3];
  const dy = p[a * 3 + 1] - p[b * 3 + 1];
  const dz = p[a * 3 + 2] - p[b * 3 + 2];
  return dx * dx + dy * dy + dz * dz;
}

/** 면 넓이 가중 정점 법선 */
export function vertexNormals(positions, indices) {
  const N = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) {
      N[o] += nx;
      N[o + 1] += ny;
      N[o + 2] += nz;
    }
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l;
    N[i + 1] /= l;
    N[i + 2] /= l;
  }
  return N;
}

/** 메시를 한 번 부드럽게 다듬는다 (Taubin λ/μ, 부피 유지형) */
export function smoothMesh(positions, indices, iterations = 1, pinY = null) {
  const n = positions.length / 3;
  const nb = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    nb[a].add(b).add(c);
    nb[b].add(a).add(c);
    nb[c].add(a).add(b);
  }
  const P = Float32Array.from(positions);
  const step = (lambda) => {
    const Q = Float32Array.from(P);
    for (let v = 0; v < n; v++) {
      if (pinY != null && P[v * 3 + 1] <= pinY + 1e-4) continue; // 바닥면은 평평하게 유지
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const u of nb[v]) {
        sx += P[u * 3];
        sy += P[u * 3 + 1];
        sz += P[u * 3 + 2];
      }
      const k = nb[v].size || 1;
      Q[v * 3] += lambda * (sx / k - P[v * 3]);
      Q[v * 3 + 1] += lambda * (sy / k - P[v * 3 + 1]);
      Q[v * 3 + 2] += lambda * (sz / k - P[v * 3 + 2]);
    }
    P.set(Q);
  };
  for (let i = 0; i < iterations; i++) {
    step(0.5);
    step(-0.53);
  }
  return P;
}

// ---------- Marching Tetrahedra (출력용: 모호한 경우가 없어 항상 닫힌 매니폴드) ----------
// 정육면체를 대각선 0-7을 공유하는 사면체 6개로 나눈다. 이웃 칸과 면 분할이 일치한다.
const TETS = [
  [0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7],
  [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7],
];

export function marchingTets(grid) {
  const { F, nx, ny, nz, origin, cell } = grid;
  const total = nx * ny * nz;
  const vmap = new Map();
  const pos = [];
  const idx = [];
  const gi = (x, y, z) => (z * ny + y) * nx + x;
  const gp = (g) => {
    const x = g % nx;
    const y = Math.floor(g / nx) % ny;
    const z = Math.floor(g / (nx * ny));
    return [origin[0] + x * cell, origin[1] + y * cell, origin[2] + z * cell];
  };
  const edgeVertex = (ga, gb) => {
    const a = ga < gb ? ga : gb;
    const b = ga < gb ? gb : ga;
    const key = a * total + b;
    let id = vmap.get(key);
    if (id !== undefined) return id;
    const fa = F[a];
    const fb = F[b];
    let t = fa / (fa - fb);
    t = Math.min(0.995, Math.max(0.005, t)); // 같은 점에 정점이 겹치지 않게
    const pa = gp(a);
    const pb = gp(b);
    id = pos.length / 3;
    pos.push(pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t);
    vmap.set(key, id);
    return id;
  };
  const tri = (a, b, c, gIn, gOut) => {
    // 바깥(gOut) 쪽을 향하도록 방향을 맞춘다
    const A = pos.slice(a * 3, a * 3 + 3);
    const B = pos.slice(b * 3, b * 3 + 3);
    const C = pos.slice(c * 3, c * 3 + 3);
    const n = V.cross(V.sub(B, A), V.sub(C, A));
    const dir = V.sub(gp(gOut), gp(gIn));
    if (V.dot(n, dir) < 0) idx.push(a, c, b);
    else idx.push(a, b, c);
  };
  const g = new Array(8);
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        let any = 0;
        for (let c = 0; c < 8; c++) {
          const o = CORNERS[c];
          g[c] = gi(x + o[0], y + o[1], z + o[2]);
          any |= (F[g[c]] < 0 ? 1 : 2);
        }
        if (any !== 3) continue;
        for (const T of TETS) {
          const v = [g[T[0]], g[T[1]], g[T[2]], g[T[3]]];
          const ins = v.filter((q) => F[q] < 0);
          const outs = v.filter((q) => F[q] >= 0);
          if (ins.length === 0 || ins.length === 4) continue;
          if (ins.length === 1 || ins.length === 3) {
            const lone = ins.length === 1 ? ins[0] : outs[0];
            const others = ins.length === 1 ? outs : ins;
            const e = others.map((o) => edgeVertex(lone, o));
            const gIn = ins.length === 1 ? lone : others[0];
            const gOut = ins.length === 1 ? others[0] : lone;
            tri(e[0], e[1], e[2], gIn, gOut);
          } else {
            const [i0, i1] = ins;
            const [o0, o1] = outs;
            const a = edgeVertex(i0, o0);
            const b = edgeVertex(i0, o1);
            const c = edgeVertex(i1, o1);
            const d = edgeVertex(i1, o0);
            tri(a, b, c, i0, o0);
            tri(a, c, d, i0, o0);
          }
        }
      }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}
