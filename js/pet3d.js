// 외형 수치 → three.js 오브젝트. 몸은 하나로 이어진 메시, 눈과 입은 화면용으로 위에 얹는다.
import * as THREE from '../vendor/three.module.min.js';
import { buildPetMesh } from './petmesh.js';
import { basisFacing } from './sdf.js';

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function placeFacing(obj, p, n) {
  const [x, y, z] = basisFacing(n);
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z));
  obj.quaternion.setFromRotationMatrix(m);
  obj.position.set(p[0], p[1], p[2]);
}

/**
 * rig = { root, bounce, squash, body, eyes[], mouth, mouthOpen, materials[], info, box }
 * root: 전체 크기(size) / bounce: 점프·흔들기 / squash: 숨쉬기·찌그러짐 (바닥 기준)
 */
export function buildPet(a, { cell = 0.045 } = {}) {
  const m = buildPetMesh(a, { cell: a.stage === 0 ? Math.min(cell, 0.03) : cell });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
  const col = new Float32Array(m.colors.length);
  for (let i = 0; i < col.length; i++) col[i] = toLinear(m.colors[i]);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
  geo.computeBoundingSphere();

  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0, envMapIntensity: 0.55 });
  const body = new THREE.Mesh(geo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;

  const root = new THREE.Group();
  const bounce = new THREE.Group();
  const squash = new THREE.Group();
  root.add(bounce);
  bounce.add(squash);
  squash.add(body);
  root.scale.setScalar(a.size);

  const materials = [bodyMat];
  const rig = { root, bounce, squash, body, eyes: [], mouth: null, mouthOpen: null, materials, info: m.plan.info, plan: m.plan, isEgg: m.plan.info.isEgg };

  const f = m.plan.features;
  if (f.eyes.length) {
    const sp = f.sparkle || 0; // 공부: 눈이 초롱초롱해진다
    const [esx, esy] = f.eyeShape || [0.96, 1.15];
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x241a17, roughness: 0.12, metalness: 0, envMapIntensity: 1.4 });
    const hue = (((m.plan.palette.hue % 360) + 360) % 360) / 360;
    const irisMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.35 + 0.3 * sp, 0.32 + 0.14 * sp, THREE.SRGBColorSpace), roughness: 0.2 });
    const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
    materials.push(eyeMat, irisMat, shine);
    const sparkleGeo = sp > 0.3 ? sparkleShape() : null;
    for (const e of f.eyes) {
      const g = new THREE.Group();
      placeFacing(g, e.p, e.n);
      const r = e.r;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), eyeMat);
      ball.scale.set(esx * 0.96, esy * 0.96, 0.56);
      const ir = 0.62 + 0.1 * sp;
      const iris = new THREE.Mesh(new THREE.SphereGeometry(r * ir, 20, 14), irisMat);
      iris.position.set(0, -r * 0.3 * esy, r * 0.24);
      iris.scale.set(0.95 * esx, 0.72 * esy, 0.4);
      const bigR = r * (0.3 + 0.07 * sp);
      const big = new THREE.Mesh(new THREE.SphereGeometry(bigR, 14, 10), shine);
      big.position.set(r * 0.28 * esx, r * 0.42 * esy, r * 0.44);
      big.scale.set(1, 1, 0.5);
      const small = new THREE.Mesh(new THREE.SphereGeometry(r * 0.13, 10, 8), shine);
      small.position.set(-r * 0.28 * esx, -r * 0.34 * esy, r * 0.47);
      small.scale.set(1, 1, 0.5);
      g.add(ball, iris, big, small);
      if (sp > 0.3) {
        // 반짝이는 별빛 하나와 작은 점 하나 더
        const twinkle = new THREE.Mesh(sparkleGeo, shine);
        const k = r * (0.22 + 0.18 * sp);
        twinkle.scale.set(k, k, k);
        twinkle.position.set(-r * 0.3 * esx, r * 0.22 * esy, r * 0.5);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.08, 8, 6), shine);
        dot.position.set(r * 0.05, -r * 0.5 * esy, r * 0.45);
        dot.scale.set(1, 1, 0.5);
        g.add(twinkle, dot);
      }
      squash.add(g);
      rig.eyes.push(g);
    }
    // 안경 (공부): 머리 표면을 따라가는 가는 테
    if (f.glasses) {
      const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...m.plan.palette.frame, THREE.SRGBColorSpace), roughness: 0.3, metalness: 0.1 });
      materials.push(frameMat);
      for (const path of f.glasses.paths) {
        const pts = path.pts.map((q) => {
          const c = new THREE.Vector3(q[0], q[1], q[2]);
          const n = c.clone().sub(new THREE.Vector3(...m.plan.info.headC)).normalize();
          return c.add(n.multiplyScalar(0.035));
        });
        const curve = new THREE.CatmullRomCurve3(pts, path.closed, 'catmullrom', 0.5);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, path.closed ? 48 : 16, 0.026, 8, path.closed), frameMat);
        tube.castShadow = true;
        squash.add(tube);
      }
    }
    // 입: 작은 ω 모양 미소 + 먹을 때 벌어지는 입 (부리가 있는 종은 없음, 개구리는 넓게)
    if (f.mouth) {
    const mouthMat = new THREE.MeshStandardMaterial({ color: 0x4a2a24, roughness: 0.5 });
    const openMat = new THREE.MeshStandardMaterial({ color: 0xc4505a, roughness: 0.5 });
    materials.push(mouthMat, openMat);
    const mg = new THREE.Group();
    placeFacing(mg, f.mouth.p, f.mouth.n);
    const smile = new THREE.Group();
    const arcR = 0.052;
    for (const s of [-1, 1]) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(arcR, 0.017, 8, 16, Math.PI), mouthMat);
      arc.rotation.z = Math.PI;
      arc.position.set(s * arcR, 0, 0);
      smile.add(arc);
    }
    const open = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), openMat);
    open.scale.set(1, 0.85, 0.35);
    open.position.y = -0.03;
    open.visible = false;
    mg.add(smile, open);
    if (f.mouth.wide > 1) {
      smile.scale.set(f.mouth.wide, 1, 1);
      open.scale.x *= 1.6;
    }
    squash.add(mg);
    rig.mouth = smile;
    rig.mouthOpen = open;
    rig.mouthGroup = mg;
    }
  }

  root.updateMatrixWorld(true);
  rig.box = new THREE.Box3().setFromObject(root);
  return rig;
}

/** 네 갈래 반짝이 (지름 2) */
function sparkleShape() {
  const sh = new THREE.Shape();
  const N = 4;
  for (let i = 0; i <= N * 2; i++) {
    const a = (i / (N * 2)) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 ? 0.28 : 1;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) sh.moveTo(x, y);
    else sh.lineTo(x, y);
  }
  return new THREE.ShapeGeometry(sh);
}

export function disposePet(rig) {
  rig.root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
  });
  for (const m of rig.materials) m.dispose();
}
