// 조합 실험실 (테스트용): 습관 조합마다 어떤 모습이 되는지 도감에서 3D로 돌려 본다.
// 실제 기록과는 상관없고 저장도 하지 않는다. 나중에 빼려면 screens.js의 LAB_ENABLED를 false로.
import { appearanceFromCounts, STAGES, GEAR, SPECIES, SPECIES_IDS, speciesTraits } from './growth.js';
import { COMBOS } from './combos.js';
import { HABITS } from './model.js';
import { petPhoto } from './files.js';
import { PetView } from './petview.js';
import { randomSeed } from './rng.js';

const $ = (s) => document.querySelector(s);
const LAB_SEED = 20261222;

const GEAR_NAMES = {
  headband: `머리띠 (운동 ${GEAR.headband}회)`,
  abs: `복근 (운동 ${GEAR.abs}회)`,
  wristbands: `손목 밴드 (운동 ${GEAR.wristbands}회)`,
  glasses: `안경 (공부 ${GEAR.glasses}회)`,
  cap: `학사모 (공부 ${GEAR.cap}회)`,
  sunPin: `해님 머리핀 (일찍 ${GEAR.sunPin}회)`,
  sunMane: `해바라기 갈기 (일찍 ${GEAR.sunMane}회, 완성)`,
};

const COAT_NAMES = { plain: '단색', twotone: '투톤', socks: '양말', patch: '눈 얼룩' };
const BALANCED = COMBOS.find((c) => c.id === 'all');

let view = null;
let state = null; // { name, counts, seed, patterns, stars, species, coat }
let timer = 0;
let hooks = null;
let listSpecies = 'mochi'; // 목록에서 고른 종
let photoJob = 0;

const traitsOf = (o) => {
  const t = {};
  if (o.species) t.species = o.species;
  if (o.coat) t.coat = o.coat;
  return t;
};
const photo = (counts, traits, extra = {}) => petPhoto(appearanceFromCounts(counts, LAB_SEED, { traits, ...extra }), { width: 300, height: 360 });

/** 도감 아래 "조합 실험실" 목록을 그린다. hooks: { stlFlow, onOpen, onClose } */
export function renderLab(box, h) {
  hooks = h;
  box.innerHTML = `<h2 class="lab-title">🧪 조합 실험실 <small>테스트용</small></h2>
    <p class="hint">알에서 어떤 종이 태어나는지(7종), 습관을 어떻게 섞으면 어떤 모습이 되는지 미리 볼 수 있어요. 눌러서 돌려 보고, 횟수도 바꿔 보세요.</p>
    <h3 class="lab-sub">종 7가지 <small>골고루 60점</small></h3>
    <div class="dex-grid lab-grid" id="lab-species">${SPECIES_IDS.map(
      (id) => `<button type="button" class="dex-card" data-species="${id}"><img alt=""><b>${SPECIES[id].name}</b><small>${SPECIES[id].desc}</small></button>`,
    ).join('')}</div>
    <h3 class="lab-sub">습관 조합 10가지</h3>
    <div class="chips" id="lab-pick">${SPECIES_IDS.map((id) => `<button type="button" class="chip" data-pick="${id}">${SPECIES[id].name}</button>`).join('')}</div>
    <div class="dex-grid lab-grid" id="lab-combos"></div>`;
  for (const b of box.querySelectorAll('[data-species]')) b.onclick = () => openLab(BALANCED, { species: b.dataset.species });
  for (const b of box.querySelectorAll('[data-pick]')) b.onclick = () => pickSpecies(box, b.dataset.pick);
  const jobs = [...box.querySelectorAll('[data-species]')].map((b) => () => (b.querySelector('img').src = photo(BALANCED.counts, { species: b.dataset.species }, { patterns: 2, stars: 1 })));
  pickSpecies(box, listSpecies, jobs);
}

function pickSpecies(box, id, before = []) {
  listSpecies = id;
  for (const b of box.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', String(b.dataset.pick === id));
  const grid = box.querySelector('#lab-combos');
  grid.innerHTML = COMBOS.map(
    (c) => `<button type="button" class="dex-card" data-combo="${c.id}"><img alt=""><b>${c.name}</b><small>${HABITS.map((x) => `${x.emoji}${c.counts[x.id]}`).join(' ')}</small></button>`,
  ).join('');
  const cards = [...grid.querySelectorAll('[data-combo]')];
  for (const b of cards) b.onclick = () => openLab(COMBOS.find((c) => c.id === b.dataset.combo), { species: id });
  const jobs = before.concat(
    cards.map((b) => () => {
      const c = COMBOS.find((x) => x.id === b.dataset.combo);
      b.querySelector('img').src = photo(c.counts, { species: id });
    }),
  );
  // 사진은 하나씩 (화면이 멈추지 않게). 종을 바꾸면 이전 작업은 멈춘다
  const job = ++photoJob;
  let k = 0;
  const next = () => {
    if (job !== photoJob || k >= jobs.length || !box.isConnected) return;
    jobs[k++]();
    setTimeout(next, 30);
  };
  setTimeout(next, 60);
}

function current() {
  return appearanceFromCounts(state.counts, state.seed, { patterns: state.patterns, stars: state.stars, traits: traitsOf(state) });
}

function chipRow(key, label, entries) {
  return `<div class="lab-chiprow"><span>${label}</span><div class="chips">${entries
    .map(([v, name]) => `<button type="button" class="chip" data-${key}="${v}">${name}</button>`)
    .join('')}</div></div>`;
}

function openLab(combo, opts = {}) {
  state = { name: combo.name, counts: { ...combo.counts }, seed: LAB_SEED, patterns: 0, stars: 0, species: opts.species ?? null, coat: null };
  const slider = (key, label, max, value) =>
    `<label class="lab-row"><span>${label}</span><input type="range" min="0" max="${max}" step="1" value="${value}" data-k="${key}"><b>${value}</b></label>`;
  const title = () => `${state.species ? SPECIES[state.species].name + ' · ' : ''}${combo.name}`;
  $('#lab-name').textContent = title();
  const sheet = $('#lab-controls');
  sheet.innerHTML = `<ul class="lab-gear" id="lab-gear"></ul>
    ${chipRow('sp', '종', [['', '개체대로'], ...SPECIES_IDS.map((id) => [id, SPECIES[id].name])])}
    ${chipRow('coat', '털 무늬', [['', '개체대로'], ...Object.entries(COAT_NAMES)])}
    <div class="lab-sliders">
      ${HABITS.map((x) => slider(x.id, `${x.emoji} ${x.name}`, 60, state.counts[x.id])).join('')}
      ${slider('patterns', '🌀 무늬', 12, 0)}
      ${slider('stars', '⭐ 별', 8, 0)}
    </div>
    <div class="btn-row">
      <button class="secondary" type="button" id="lab-seed">🎲 다른 개체</button>
      <button class="secondary" type="button" id="lab-reset">처음 조합으로</button>
    </div>
    <div id="lab-stl"></div>
    <button class="primary" type="button" id="lab-close">닫기</button>`;
  $('#lab').hidden = false;
  $('#lab-sheet').scrollTop = 0;
  hooks?.onOpen?.();
  // 3D 뷰는 하나만 만들어 계속 쓴다 (WebGL 컨텍스트 절약)
  if (!view) view = new PetView($('#lab-canvas'), { interactive: true, animate: true, frame: 'fit', rotation: 0.35 });
  view.paused = false;
  view.resize();
  apply(true);

  let edited = false;
  const changed = () => {
    $('#lab-name').textContent = edited ? `${title()} → 직접 조정` : title();
    clearTimeout(timer);
    timer = setTimeout(() => apply(false), 90);
  };
  for (const inp of sheet.querySelectorAll('input[type=range]')) {
    inp.oninput = () => {
      const v = Number(inp.value);
      inp.nextElementSibling.textContent = v;
      const k = inp.dataset.k;
      if (k === 'patterns' || k === 'stars') state[k] = v;
      else state.counts[k] = v;
      edited = true;
      changed();
    };
  }
  for (const b of sheet.querySelectorAll('[data-sp]')) b.onclick = () => ((state.species = b.dataset.sp || null), changed());
  for (const b of sheet.querySelectorAll('[data-coat]')) b.onclick = () => ((state.coat = b.dataset.coat || null), changed());
  $('#lab-seed').onclick = () => {
    state.seed = randomSeed();
    apply(false);
  };
  $('#lab-reset').onclick = () => openLab(combo, opts);
  $('#lab-close').onclick = closeLab;
}

function apply(first) {
  const a = current();
  view.setAppearance(a);
  if (!first) view.react?.(a.stage === 0 ? 'wobble' : 'hop');
  const pct = (x) => `${Math.round(x * 100)}%`;
  const t = speciesTraits(a.traits);
  const parts = [`${STAGES[a.stage].name} · ${a.score}점`, `근육 ${pct(a.strength)} · 눈빛 ${pct(a.smart)} · 따뜻함 ${pct(a.warmth)}`, SPECIES[t.species].name];
  if (t.earType !== 'none') parts.push(`귀 ${earName(t.earType)}`);
  if (t.tailType !== 'none') parts.push(`꼬리 ${tailName(t.tailType)}`);
  parts.push(`털 ${COAT_NAMES[t.coat]}`);
  $('#lab-sub').textContent = parts.join(' · ');
  for (const b of document.querySelectorAll('#lab-controls [data-sp]')) b.setAttribute('aria-pressed', String((b.dataset.sp || null) === state.species));
  for (const b of document.querySelectorAll('#lab-controls [data-coat]')) b.setAttribute('aria-pressed', String((b.dataset.coat || null) === state.coat));
  const gear = Object.entries(a.gear).filter(([, v]) => v);
  $('#lab-gear').innerHTML = gear.length ? gear.map(([k]) => `<li>${GEAR_NAMES[k]}</li>`).join('') : '<li class="none">아직 장식 없음</li>';
  hooks?.stlFlow?.($('#lab-stl'), { appearance: a, name: `실험-${state.name}` });
}

const earName = (t) => ({ round: '동글', pointy: '뾰족', long: '토끼', floppy: '늘어진', gills: '우파루파' })[t] || t;
const tailName = (t) => ({ ball: '방울', curl: '돌돌', long: '긴', leaf: '잎', fluffy: '복슬', feather: '깃털', flipper: '지느러미', dino: '공룡', stub: '짧은' })[t] || t;

export function closeLab() {
  $('#lab').hidden = true;
  if (view) view.paused = true;
  hooks?.onClose?.();
}
