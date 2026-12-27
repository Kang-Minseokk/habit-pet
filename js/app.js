// 앱 진입점: 상태, 홈 화면, 완성 흐름, 개발용 모드.
import { dayKey, addDays, formatDayKo, diffDays } from './days.js';
import { computeAppearance, summarize, stageProgress, stageIndex, STAGES, COMPLETE_SCORE, HABIT_IDS, appearanceFromCounts, GEAR } from './growth.js';
import { HABITS, createState, petRecords, findRecord, toggleRecord, settle, fillDays, currentStreak, namePet } from './model.js';
import * as store from './store.js';
import { randomSeed } from './rng.js';
import { PetView } from './petview.js';
import { saveFile, dataURLToBlob, makeGrowthCard } from './files.js';
import { initScreens, renderScreens, stlFlow } from './screens.js';

export const APP_VERSION = '1.3.0';
const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
const $ = (s) => document.querySelector(s);

// ---------- 시간 ----------
let meta = DEBUG ? store.loadDebugMeta() : { dayOffset: 0 };
const now = () => new Date(Date.now() + meta.dayOffset * 86400000);
export const today = () => dayKey(now());

// ---------- 상태 ----------
let state = store.loadState(DEBUG);
if (!state) {
  state = createState(randomSeed(), today());
  store.saveState(state, DEBUG);
}
let viewDay = 'today'; // 'today' | 'yesterday'
let finale = null; // 완성 흐름 진행 중
let lastToday = today();
let warnedStorage = false;

export const getState = () => state;
export const isDebug = DEBUG;
export function setState(next, { silent = false } = {}) {
  state = next;
  const ok = store.saveState(state, DEBUG);
  if (!ok && !warnedStorage) {
    warnedStorage = true;
    toast('저장 공간을 쓸 수 없어 기록이 유지되지 않을 수 있어요');
  }
  if (!silent) render();
}

// ---------- 펫 뷰 ----------
const view = new PetView($('#pet-canvas'));
/** 다른 3D 화면(조합 실험실)이 열려 있는 동안 홈 펫 그리기를 멈춘다 */
export const pauseHome = (on) => (view.paused = on);
const currentAppearance = () => computeAppearance(petRecords(state), state.pet.seed);

// ---------- 토스트 ----------
let toastTimer = 0;
export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ---------- 홈 ----------
const habitsEl = $('#habits');
for (const h of HABITS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'habit';
  b.dataset.id = h.id;
  b.innerHTML = `<span class="emoji">${h.emoji}</span><span class="name"></span><span class="state"></span>`;
  b.addEventListener('click', () => onHabit(h.id));
  habitsEl.append(b);
}
// 단계 눈금
for (const s of STAGES.slice(1, -1)) {
  const t = document.createElement('i');
  t.className = 'tick';
  t.style.left = `${(s.min / COMPLETE_SCORE) * 100}%`;
  $('#gauge-bar').append(t);
}

$('#day-toggle').addEventListener('click', () => {
  viewDay = viewDay === 'today' ? 'yesterday' : 'today';
  render();
});

// 습관 상징이 새로 생기면 알려 준다 (growth.js의 GEAR 기준)
const GEAR_TOAST = {
  headband: `운동 ${GEAR.headband}번! 머리띠를 질끈 묶었어요`,
  abs: `운동 ${GEAR.abs}번! 배에 복근이 생겼어요`,
  wristbands: `운동 ${GEAR.wristbands}번! 손목 밴드를 찼어요`,
  glasses: `공부 ${GEAR.glasses}번! 동그란 안경을 썼어요`,
  cap: `공부 ${GEAR.cap}번! 학사모를 썼어요`,
  sunPin: `일찍 일어나기 ${GEAR.sunPin}번! 해님 머리핀을 꽂았어요`,
  sunMane: '아침형 펫! 해바라기 갈기가 피었어요',
};
function gearGained(c0, c1) {
  const g0 = appearanceFromCounts(c0, 0).gear;
  const g1 = appearanceFromCounts(c1, 0).gear;
  const k = Object.keys(g1).find((x) => g1[x] && !g0[x]);
  return k ? GEAR_TOAST[k] : null;
}

function onHabit(id) {
  if (finale || view.evo) return;
  const t = today();
  const day = viewDay === 'today' ? t : addDays(t, -1);
  const before = summarize(petRecords(state));
  const res = toggleRecord(state, day, id, t);
  if (!res.ok) {
    toast(res.reason);
    view.react('shake');
    return;
  }
  const settled = settle(res.state, randomSeed);
  const btn = habitsEl.querySelector(`[data-id="${id}"]`);
  if (res.action === 'add') {
    btn.classList.remove('pop');
    void btn.offsetWidth;
    btn.classList.add('pop');
  }
  if (settled.completed.length) {
    state = settled.state;
    store.saveState(state, DEBUG);
    startFinale();
    render();
    return;
  }
  const prevStage = stageIndex(before.score);
  setState(settled.state, { silent: true });
  const after = summarize(petRecords(state));
  const nextStage = stageIndex(after.score);
  const name = state.names[id];
  if (res.action === 'add' && nextStage > prevStage) {
    view.evolve(currentAppearance());
    toast(STAGE_UP[nextStage]);
    renderHome({ skipPet: true });
    return;
  }
  renderHome();
  if (res.action === 'add') {
    view.react(HABITS.find((h) => h.id === id).reaction);
    const newGear = gearGained(before.counts, after.counts);
    if (newGear) toast(newGear);
    else if (after.patterns > before.patterns) toast('7일 연속! 몸에 무늬가 하나 생겼어요');
    else if (after.stars > before.stars) toast('다시 와 줘서 반가워요! 별 흔적이 생겼어요');
    else toast(`${name} 완료! +1점`);
  } else {
    view.react('droop');
    toast(`${name} 기록을 취소했어요`);
  }
}

const STAGE_UP = {
  1: '알에서 깨어났어요!',
  2: '어린이로 자랐어요!',
  3: '청소년이 되었어요!',
  4: '다 자랐어요!',
};

function renderHome({ skipPet = false } = {}) {
  const t = today();
  const isY = viewDay === 'yesterday';
  const day = isY ? addDays(t, -1) : t;
  $('#today-label').textContent = `${formatDayKo(t)}${DEBUG ? ' · 디버그' : ''}`;
  $('#panel').classList.toggle('yesterday', isY);
  $('#panel-title').textContent = isY ? `어제 (${formatDayKo(day)}) 기록` : '오늘의 습관';
  $('#day-toggle').textContent = isY ? '오늘로 돌아가기' : '어제 기록 추가';

  for (const h of HABITS) {
    const b = habitsEl.querySelector(`[data-id="${h.id}"]`);
    const rec = findRecord(state, day, h.id);
    const locked = rec && (rec.s <= state.pet.fromSeq || rec.at !== t);
    b.classList.toggle('done', !!rec);
    b.querySelector('.name').textContent = state.names[h.id];
    b.querySelector('.state').textContent = rec ? (locked ? '기록됨' : '완료 · 취소 가능') : isY ? '어제 했어요' : '눌러서 기록';
    b.setAttribute('aria-pressed', rec ? 'true' : 'false');
    b.setAttribute('aria-label', `${state.names[h.id]} ${rec ? '완료' : '기록 안 함'}`);
  }

  const sum = summarize(petRecords(state));
  const pr = stageProgress(sum.score);
  $('#stage-badge').textContent = finale ? `완성 · ${COMPLETE_SCORE}점 🎉` : `${STAGES[pr.index].name} · ${sum.score}점`;
  $('#gauge-stage').textContent = `${STAGES[pr.index].name} · ${sum.score}점`;
  $('#gauge-next').textContent =
    pr.next == null ? '완성!' : pr.index === 0 ? `깨어나기까지 ${pr.toNext}점` : `${STAGES[pr.next].name}까지 ${pr.toNext}점`;
  $('#gauge-fill').style.width = `${Math.min(1, sum.score / COMPLETE_SCORE) * 100}%`;
  $('#gauge-stats').innerHTML = `<span>🔥 연속 ${currentStreak(state, t)}일</span><span>🌀 무늬 ${sum.patterns}개</span><span>⭐ 별 ${sum.stars}개</span>`;
  if (!skipPet && !finale) view.setAppearance(currentAppearance());
}

export function render() {
  renderHome();
  renderScreens();
  if (DEBUG) $('#dbg-date').textContent = formatDayKo(today());
}

// ---------- 탭 ----------
let tab = 'home';
export function showTab(name) {
  tab = name;
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('active', s.dataset.screen === name);
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('active', b.dataset.tab === name);
  renderScreens();
  if (name === 'home') view.resize();
}
for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => showTab(b.dataset.tab));

// ---------- 완성 흐름: 축하 → 이름 → 성장 기록 카드(이미지·STL) → 새 알 ----------
const NAME_IDEAS = ['몽실이', '보리', '콩떡이', '두부', '말랑이', '찹쌀이', '구름이', '호빵이', '모찌', '도토리', '감자', '솜사탕'];

function unnamedIndex() {
  return state.collection.findIndex((p) => !p.name);
}

function startFinale() {
  const index = unnamedIndex();
  if (index < 0) return;
  const entry = state.collection[index];
  finale = { index, step: 'celebrate' };
  view.setAppearance(entry.appearance);
  view.react('celebrate');
  confetti();
  $('#finale').hidden = false;
  drawFinale();
}

function drawFinale() {
  const sheet = $('#finale-sheet');
  const entry = state.collection[finale.index];
  const st = entry.stats || {};
  if (finale.step === 'celebrate') {
    const days = entry.startDay && entry.endDay ? diffDays(entry.startDay, entry.endDay) + 1 : null;
    sheet.innerHTML = `<div class="big-emoji">🎉</div><h2>다 자랐어요!</h2>
      <p>${days ? `${days}일 동안 ` : ''}모은 ${COMPLETE_SCORE}점으로<br>세상에 하나뿐인 모습이 되었어요.</p>
      <button class="primary" type="button" id="fin-next">이름 지어주기</button>`;
    sheet.querySelector('#fin-next').onclick = () => {
      finale.step = 'name';
      drawFinale();
    };
  } else if (finale.step === 'name') {
    const idea = NAME_IDEAS[(entry.seed >>> 0) % NAME_IDEAS.length];
    sheet.innerHTML = `<h2>이름을 지어 주세요</h2><p>도감과 성장 기록 카드에 남아요.</p>
      <form id="fin-form"><input class="name-input" id="fin-name" maxlength="20" value="${idea}" aria-label="펫 이름" autocomplete="off">
      <button class="primary" type="submit">이 이름으로 할게요</button></form>`;
    sheet.querySelector('#fin-form').onsubmit = (e) => {
      e.preventDefault();
      const name = sheet.querySelector('#fin-name').value.trim() || idea;
      setState(namePet(state, finale.index, name), { silent: true });
      finale.step = 'card';
      drawFinale();
    };
  } else if (finale.step === 'card') {
    sheet.innerHTML = `<h2>${escapeHtml(entry.name)}의 성장 기록</h2>
      <p>도감에 저장했어요 ✓<br>${st.activeDays ?? '-'}일 기록 · 최장 연속 ${st.longestRun ?? '-'}일</p>
      <div class="grow-card" id="fin-card"><div class="spinner">카드를 만드는 중…</div></div>
      <button class="secondary" type="button" id="fin-img" disabled>이미지 저장</button>
      <div id="fin-stl"></div>
      <button class="primary" type="button" id="fin-done">새 알 맞이하기</button>`;
    let cardUrl = null;
    makeGrowthCard(entry, state.names).then((url) => {
      cardUrl = url;
      const box = sheet.querySelector('#fin-card');
      if (box) box.innerHTML = `<img alt="성장 기록 카드" src="${url}">`;
      const b = sheet.querySelector('#fin-img');
      if (b) b.disabled = false;
    });
    sheet.querySelector('#fin-img').onclick = async () => {
      if (!cardUrl) return;
      const r = await saveFile(dataURLToBlob(cardUrl), `${entry.name}-성장기록.png`);
      if (r !== 'cancelled') toast('이미지를 저장했어요');
    };
    stlFlow(sheet.querySelector('#fin-stl'), entry);
    sheet.querySelector('#fin-done').onclick = endFinale;
  }
}

function endFinale() {
  $('#finale').hidden = true;
  $('#confetti').innerHTML = '';
  finale = null;
  if (unnamedIndex() >= 0) {
    startFinale();
    return;
  }
  render();
  view.react('wobble');
  toast('새 알이 왔어요! 다시 함께 자라요');
}

function confetti() {
  const box = $('#confetti');
  box.innerHTML = '';
  const colors = ['#f0a77f', '#7c9bd8', '#e7ad3f', '#f3c1d0', '#9fd1a8', '#fff'];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.left = `${Math.random() * 100}%`;
    p.style.background = colors[i % colors.length];
    p.style.animationDuration = `${2.2 + Math.random() * 2}s`;
    p.style.animationDelay = `${Math.random() * 0.8}s`;
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.append(p);
  }
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---------- 날짜 바뀜 ----------
function checkDay() {
  const t = today();
  if (t !== lastToday) {
    lastToday = t;
    viewDay = 'today';
    render();
  }
}
setInterval(checkDay, 20000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkDay();
});

// ---------- 개발용 ----------
if (DEBUG) {
  $('#debug').hidden = false;
  $('#dbg-toggle').onclick = () => $('#dbg-body').classList.toggle('closed');
  $('#dbg-next').onclick = () => {
    meta.dayOffset += 1;
    store.saveDebugMeta(meta);
    lastToday = today();
    viewDay = 'today';
    render();
    toast(`${formatDayKo(today())}로 넘어갔어요`);
  };
  $('#dbg-reset').onclick = () => {
    if (!confirm('디버그 데이터를 모두 지울까요? (실제 데이터는 그대로예요)')) return;
    meta = { dayOffset: 0 };
    store.saveDebugMeta(meta);
    lastToday = today();
    setState(createState(randomSeed(), today()));
    toast('디버그 데이터를 초기화했어요');
  };
  $('#dbg-fill').onclick = () => {
    if (finale) return;
    const pattern = $('#dbg-pattern').value;
    const start = today();
    let rest = 0;
    const pick = (i) => {
      if (pattern === 'all') return HABIT_IDS;
      if (pattern === 'rotate') return [HABIT_IDS[i % 3]];
      if (HABIT_IDS.includes(pattern)) return [pattern];
      if (rest > 0) {
        rest--;
        return [];
      }
      if (Math.random() < 0.08) {
        rest = 2 + Math.floor(Math.random() * 3);
        return [];
      }
      return HABIT_IDS.filter(() => Math.random() < 0.6);
    };
    const filled = fillDays(state, start, 30, pick);
    meta.dayOffset += 30;
    store.saveDebugMeta(meta);
    lastToday = today();
    const settled = settle(filled, randomSeed);
    setState(settled.state);
    toast('30일치 기록을 채웠어요');
    if (settled.completed.length) startFinale();
  };
}

// ---------- 시작 ----------
initScreens();
render();
if (unnamedIndex() >= 0) startFinale(); // 이름 짓기 전에 앱이 닫혔다면 이어서
store.requestPersist().then((ok) => {
  window.__persisted = ok;
  renderScreens();
});
window.__app = { getState, today, version: APP_VERSION, busy: () => !!view.evo || !!view.anim };

// 서비스 워커 (오프라인 실행, 새 버전 자동 반영)
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded || finale) return;
    reloaded = true;
    location.reload();
  });
}
window.__ready = true;
