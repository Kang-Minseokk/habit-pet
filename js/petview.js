// 펫 장면: 조명, 그림자, 카메라, 손가락 회전, 숨쉬기·깜빡임, 반응·진화 연출.
import * as THREE from '../vendor/three.module.min.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { buildPet, disposePet } from './pet3d.js';

const TAU = Math.PI * 2;
const REF_FRAME = { h: 2.75, r: 1.45 }; // 작은 펫도 이 크기 기준으로 찍어 성장이 보이게
const DUR = { jump: 0.95, eat: 1.5, sparkle: 1.3, shake: 0.6, droop: 0.8, hop: 0.55, wobble: 1.0, celebrate: 2.6, evolve: 2.6 };

const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class PetView {
  constructor(canvas, opts = {}) {
    this.opts = { interactive: true, animate: true, frame: 'auto', rotation: 0, pixelRatio: 2, ...opts };
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opts.preserve });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.opts.pixelRatio));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

    const hemi = new THREE.HemisphereLight(0xfff3e6, 0xd8b89c, 1.25);
    const key = new THREE.DirectionalLight(0xfff1df, 2.1);
    key.position.set(2.2, 5.5, 3.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 4.5;
    key.shadow.camera.bottom = -1;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 14;
    key.shadow.radius = 5;
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight(0xffd9b8, 0.9);
    rim.position.set(-3, 3, -3.5);
    scene.add(hemi, key, rim);
    this.keyLight = key;

    // 바닥: 부드러운 그림자만 받는 투명한 면 + 발밑 접지 그림자
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ color: 0x6b4a33, opacity: 0.16 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    this.blob = makeBlob();
    scene.add(this.blob);

    this.turn = new THREE.Group();
    scene.add(this.turn);

    this.particles = [];
    this.starTex = makeStarTexture();
    this.food = makeFood();
    this.rig = null;
    this.key = '';
    this.pending = null;
    this.rotY = this.opts.rotation;
    this.vel = 0;
    this.tilt = 0;
    this.dragging = false;
    this.lastTouch = -10;
    this.anim = null;
    this.evo = null;
    this.blink = { next: 1.2, start: -1, twice: false };
    this.time = 0;
    this.frame = { ...REF_FRAME };
    this.cam = null;
    this.onTap = null;
    this.paused = false; // 보이지 않을 때 그리기를 멈춘다

    if (this.opts.interactive) this.bindPointer();
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      const a = this.appearance;
      this.key = '';
      if (a) this.setAppearance(a);
    });
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => {
        this.resize();
        if (!this.opts.animate) this.renderOnce();
      });
      this.ro.observe(canvas);
    }
    if (this.opts.animate) {
      this.prev = performance.now();
      requestAnimationFrame(this.loop);
    }
  }

  loop = (ts) => {
    requestAnimationFrame(this.loop);
    if (document.hidden || this.paused) {
      this.prev = ts;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (ts - this.prev) / 1000));
    this.prev = ts;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.cam = null; // 다음 프레임에 바로 맞춤
  }

  /** 외형 수치로 펫을 다시 만든다. 같은 수치면 아무것도 하지 않는다. */
  setAppearance(a) {
    const key = JSON.stringify(a);
    this.appearance = a;
    if (this.evo) {
      this.pending = a;
      return false;
    }
    if (key === this.key) return false;
    this.key = key;
    this.swapRig(buildPet(a));
    if (!this.opts.animate) this.renderOnce();
    return true;
  }

  swapRig(rig) {
    if (this.rig) {
      this.turn.remove(this.rig.root);
      disposePet(this.rig);
    }
    this.rig = rig;
    this.turn.add(rig.root);
    const b = rig.box;
    let r = 0;
    for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) r = Math.max(r, Math.hypot(x, z));
    this.petFrame = { h: b.max.y, r: r * 0.86 };
    if (this.opts.frame === 'auto') this.frame = { h: Math.max(this.petFrame.h, REF_FRAME.h), r: Math.max(this.petFrame.r, REF_FRAME.r) };
    else if (this.opts.frame === 'fit') this.frame = { h: Math.max(this.petFrame.h, 1.2), r: Math.max(this.petFrame.r, 0.8) };
    const fp = (rig.info.footprint || 0.9) * rig.root.scale.x;
    this.blob.scale.set(fp * 2.3, fp * 2.3, 1);
  }

  setFrame(f) {
    this.frame = { ...f };
    this.cam = null;
  }

  cameraTarget() {
    const f = this.frame;
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const aspect = this.camera.aspect || 1;
    const top = this.opts.frame === 'auto' ? 1.42 : 1.1; // 앱 화면은 위쪽 배지 자리까지 여유를 둔다
    const dist = Math.max((f.h * 0.5 * top) / tanV, (f.r * 1.12) / (tanV * aspect)) + f.r * 0.4;
    return { dist, y: f.h * (this.opts.frame === 'auto' ? 0.54 : 0.5) };
  }

  /** 반응 연출. 알일 때는 흔들림으로 바뀐다. */
  react(kind) {
    if (!this.rig || this.evo) return;
    if (this.rig.isEgg && !['shake', 'celebrate'].includes(kind)) kind = 'wobble';
    this.anim = { kind, t0: this.time, dur: DUR[kind] ?? 0.8 };
    if (kind === 'sparkle') this.burst(18, { gold: true });
    if (kind === 'wobble') this.burst(8, {});
    if (kind === 'celebrate') this.burst(30, { gold: true, ring: true });
    if (kind === 'eat') this.food.userData.t0 = this.time;
  }

  /** 진화 연출: 빛나며 고동치다가 새 모습으로 터져 나온다 */
  evolve(next) {
    if (!this.rig) return this.setAppearance(next);
    const nextRig = buildPet(next);
    this.evo = { t0: this.time, nextRig, nextKey: JSON.stringify(next), swapped: false };
    this.anim = null;
    this.appearance = next;
  }

  burst(n, { gold = false, ring = false } = {}) {
    if (!this.rig) return;
    const s = this.rig.root.scale.x;
    const h = this.rig.box.max.y;
    const r = this.petFrame?.r ?? 1;
    for (let i = 0; i < n; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.starTex, transparent: true, depthWrite: false, color: new THREE.Color().setHSL(gold ? 0.11 + Math.random() * 0.05 : 0.95 + Math.random() * 0.1, 0.9, 0.72) });
      const sp = new THREE.Sprite(mat);
      const ang = Math.random() * TAU;
      const rad = ring ? r * 0.9 : r * (0.3 + Math.random() * 0.7);
      sp.position.set(Math.cos(ang) * rad, h * (0.45 + Math.random() * 0.55), Math.sin(ang) * rad * 0.7 + 0.3);
      const size = (0.12 + Math.random() * 0.16) * Math.max(0.7, s);
      sp.scale.setScalar(size);
      this.scene.add(sp);
      this.particles.push({ sp, v: new THREE.Vector3(Math.cos(ang) * 0.5, 0.7 + Math.random() * 0.8, Math.sin(ang) * 0.3), age: 0, life: 0.9 + Math.random() * 0.7, size });
    }
  }

  bindPointer() {
    const c = this.canvas;
    let lastMove = 0;
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.moved = 0;
      this.px = e.clientX;
      this.py = e.clientY;
      this.vel = 0;
      this.lastTouch = this.time;
      c.setPointerCapture?.(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.px;
      const dy = e.clientY - this.py;
      this.px = e.clientX;
      this.py = e.clientY;
      this.moved += Math.abs(dx) + Math.abs(dy);
      const d = dx * 0.012;
      this.rotY += d;
      this.vel = d;
      this.tilt = clamp(this.tilt + dy * 0.003, -0.22, 0.3);
      this.lastTouch = this.time;
      lastMove = performance.now();
    });
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.lastTouch = this.time;
      if (performance.now() - lastMove > 90) this.vel = 0;
      if (this.moved < 6) {
        this.react('hop');
        this.onTap?.();
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  update(dt) {
    this.time += dt;
    const t = this.time;

    // 회전: 관성 → 잠시 뒤 정면으로 천천히 돌아옴
    if (!this.dragging) {
      this.rotY += this.vel;
      this.vel *= Math.pow(0.04, dt);
      if (Math.abs(this.vel) < 1e-4) this.vel = 0;
      if (this.opts.interactive && t - this.lastTouch > 4) {
        const target = Math.round(this.rotY / TAU) * TAU + this.opts.rotation;
        this.rotY += (target - this.rotY) * Math.min(1, dt * 1.1);
        this.tilt += (0 - this.tilt) * Math.min(1, dt * 1.5);
      }
    }

    let jy = 0;
    let sx = 1;
    let sy = 1;
    let rz = 0;
    let ry = 0;
    let mouth = 0;
    let glow = 0;
    let pop = 1;

    // 진화 연출
    if (this.evo) {
      const u = (t - this.evo.t0) / DUR.evolve;
      if (u < 0.45) {
        const k = u / 0.45;
        glow = ease(k) * 0.95;
        const freq = 6 + 22 * k;
        const amp = 0.03 + 0.05 * k;
        sy *= 1 + amp * Math.sin(t * freq);
        sx *= 1 - amp * 0.6 * Math.sin(t * freq);
        if (Math.random() < dt * 30) this.burst(1, { gold: true });
      } else {
        if (!this.evo.swapped) {
          this.evo.swapped = true;
          this.key = this.evo.nextKey;
          this.swapRig(this.evo.nextRig);
          this.burst(34, { gold: true, ring: true });
        }
        const k = (u - 0.45) / 0.55;
        glow = Math.max(0, 1 - k * 1.6);
        pop = k < 0.35 ? 0.75 + 0.4 * ease(k / 0.35) : 1.15 - 0.15 * ease((k - 0.35) / 0.65);
        jy = Math.max(0, Math.sin(Math.min(1, k * 1.4) * Math.PI)) * 0.35;
      }
      if (u >= 1) {
        this.evo = null;
        if (this.pending) {
          const p = this.pending;
          this.pending = null;
          this.setAppearance(p);
        }
        this.react('hop');
      }
    }

    const rig = this.rig;
    if (!rig) return;

    // 평소: 숨쉬기
    const br = Math.sin(t * 2.1);
    if (rig.isEgg) {
      rz += Math.sin(t * 1.3) * 0.02;
    } else {
      sy *= 1 + 0.024 * br;
      sx *= 1 - 0.012 * br;
      rz += Math.sin(t * 0.7) * 0.015;
    }

    const a = this.anim;
    if (a) {
      const u = (t - a.t0) / a.dur;
      if (u >= 1) this.anim = null;
      else {
        switch (a.kind) {
          case 'jump': {
            if (u < 0.2) {
              const e = Math.sin((u / 0.2) * Math.PI * 0.5);
              sy *= 1 - 0.16 * e;
              sx *= 1 + 0.1 * e;
            } else if (u < 0.72) {
              const k = (u - 0.2) / 0.52;
              jy = 0.9 * 4 * k * (1 - k);
              sy *= 1 + 0.1 * (1 - k);
              sx *= 1 - 0.05 * (1 - k);
              ry = Math.sin(k * Math.PI) * 0.0;
            } else {
              const e = Math.sin(((u - 0.72) / 0.28) * Math.PI);
              sy *= 1 - 0.14 * e;
              sx *= 1 + 0.08 * e;
            }
            break;
          }
          case 'eat': {
            if (u > 0.22) {
              const k = (u - 0.22) / 0.78;
              mouth = Math.max(0, Math.sin(k * Math.PI * 3));
              sy *= 1 - 0.035 * mouth;
              sx *= 1 + 0.02 * mouth;
              rz += 0.05 * Math.sin(k * Math.PI * 3);
            } else {
              mouth = u / 0.22;
            }
            break;
          }
          case 'sparkle':
            glow = Math.sin(u * Math.PI) * 0.35;
            jy = 0.14 * Math.sin(u * Math.PI);
            ry = Math.sin(u * Math.PI * 2) * 0.15;
            break;
          case 'shake':
            ry = 0.3 * Math.sin(u * Math.PI * 4) * (1 - u);
            break;
          case 'droop':
            sy *= 1 - 0.1 * Math.sin(u * Math.PI);
            sx *= 1 + 0.05 * Math.sin(u * Math.PI);
            break;
          case 'hop':
            jy = 0.28 * Math.sin(u * Math.PI);
            sy *= 1 + 0.05 * Math.sin(u * Math.PI);
            break;
          case 'wobble':
            rz = 0.22 * Math.sin(u * Math.PI * 5) * (1 - u);
            jy = 0.05 * Math.abs(Math.sin(u * Math.PI * 5)) * (1 - u);
            break;
          case 'celebrate':
            ry = ease(Math.min(1, u * 1.4)) * TAU;
            jy = 0.5 * Math.abs(Math.sin(u * Math.PI * 3)) * (1 - u * 0.5);
            if (Math.random() < dt * 24) this.burst(1, { gold: true });
            break;
        }
      }
    }

    rig.bounce.position.y = jy;
    rig.bounce.rotation.z = rz;
    rig.bounce.rotation.y = ry;
    rig.squash.scale.set(sx * pop, sy * pop, sx * pop);

    // 눈 깜빡임 (가끔 두 번)
    let eye = 1;
    if (!rig.isEgg) {
      const bl = this.blink;
      if (t >= bl.next) {
        bl.start = t;
        bl.twice = Math.random() < 0.25;
        bl.next = t + 2.2 + Math.random() * 3.2;
      }
      const u = (t - bl.start) / 0.16;
      if (u >= 0 && u < 1) eye = 1 - Math.sin(u * Math.PI) * 0.92;
      else if (bl.twice && u >= 1.6 && u < 2.6) eye = 1 - Math.sin((u - 1.6) * Math.PI) * 0.92;
      if (mouth > 0.3) eye = Math.min(eye, 0.35); // 먹을 때 눈을 가늘게
    }
    for (const e of rig.eyes) e.scale.y = eye;
    if (rig.mouthOpen) {
      rig.mouthOpen.visible = mouth > 0.08;
      rig.mouthOpen.scale.set(0.7 + 0.3 * mouth, 0.85 * mouth, 0.35);
      rig.mouth.visible = mouth <= 0.08;
    }
    for (const m of rig.materials) if (m.emissive) m.emissive.setRGB(glow, glow * 0.95, glow * 0.85);

    // 먹이: 앞에서 날아와 입으로
    const food = this.food;
    const ft = food.userData.t0 != null ? (t - food.userData.t0) / (DUR.eat * 0.25) : 2;
    if (ft < 1 && rig.info.mouth) {
      if (!food.parent) this.turn.add(food);
      const s = rig.root.scale.x;
      const m = rig.info.mouth;
      const k = ease(ft);
      food.position.set(m[0] * s, (m[1] + 0.55 * (1 - k)) * s + jy + Math.sin(k * Math.PI) * 0.25, (m[2] + 1.1 * (1 - k) + 0.05) * s);
      food.scale.setScalar((1 - 0.6 * k) * Math.max(0.7, s));
    } else if (food.parent) food.parent.remove(food);

    this.turn.rotation.set(this.tilt, this.rotY, 0);
    const bs = 1 - Math.min(0.4, jy * 0.5);
    this.blob.material.opacity = 0.42 * bs;

    // 반짝이 입자
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        this.scene.remove(p.sp);
        p.sp.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.sp.position.addScaledVector(p.v, dt);
      p.v.multiplyScalar(Math.pow(0.4, dt));
      p.sp.material.opacity = k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8;
      p.sp.material.rotation += dt * 2;
      p.sp.scale.setScalar(p.size * (0.6 + 0.6 * Math.sin(k * Math.PI)));
    }

    // 카메라: 펫 크기에 맞춰 부드럽게
    const target = this.cameraTarget();
    if (!this.cam) this.cam = { ...target };
    else {
      const k = Math.min(1, dt * 2.5);
      this.cam.dist += (target.dist - this.cam.dist) * k;
      this.cam.y += (target.y - this.cam.y) * k;
    }
    this.camera.position.set(0, this.cam.y + this.cam.dist * 0.16, this.cam.dist);
    this.camera.lookAt(0, this.cam.y * 0.92, 0);
  }

  renderOnce() {
    this.update(0);
    this.renderer.render(this.scene, this.camera);
  }

  /** 지금 모습을 PNG(data URL)로. 배경을 칠하려면 bg 색을 준다. */
  snapshot({ width = 900, height = 1100, bg = null, rotation = null } = {}) {
    const r = this.renderer;
    const oldSize = r.getSize(new THREE.Vector2());
    const oldPR = r.getPixelRatio();
    const oldAspect = this.camera.aspect;
    const oldRot = this.rotY;
    const oldCam = this.cam;
    r.setPixelRatio(1);
    r.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (rotation != null) this.rotY = rotation;
    this.cam = null;
    this.update(0);
    if (bg) r.setClearColor(bg, 1);
    r.render(this.scene, this.camera);
    const url = this.canvas.toDataURL('image/png');
    r.setClearColor(0x000000, 0);
    r.setPixelRatio(oldPR);
    r.setSize(oldSize.x, oldSize.y, false);
    this.camera.aspect = oldAspect;
    this.camera.updateProjectionMatrix();
    this.rotY = oldRot;
    this.cam = oldCam;
    r.render(this.scene, this.camera);
    return url;
  }
}

function makeBlob() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(90,60,40,0.55)');
  grd.addColorStop(0.5, 'rgba(90,60,40,0.22)');
  grd.addColorStop(1, 'rgba(90,60,40,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.42 }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.003;
  return m;
}

function makeStarTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 7 : 31;
    const a = (i / 8) * TAU;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  return new THREE.CanvasTexture(c);
}

function makeFood() {
  const g = new THREE.Group();
  const berry = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({ color: 0xf2884b, roughness: 0.4 }));
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0x7fbf6a, roughness: 0.6 }));
  leaf.scale.set(1.4, 0.5, 0.8);
  leaf.position.set(0.03, 0.11, 0);
  g.add(berry, leaf);
  g.userData.t0 = null;
  return g;
}
