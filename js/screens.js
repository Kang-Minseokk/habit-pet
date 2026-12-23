// 기록(달력), 도감, 설정 화면과 STL 내보내기 흐름.
import { getState, setState, toast, today, escapeHtml, isDebug, APP_VERSION, pauseHome } from './app.js';
import { renderLab, closeLab } from './lab.js';

// 조합 실험실(도감 아래, 테스트용). 정식 출시 때는 false로.
export const LAB_ENABLED = true;
import { HABITS, normalizeState, renameHabit, namePet } from './model.js';
import { formatDayKo, addDays, diffDays } from './days.js';
import { saveFile, dataURLToBlob, makeGrowthCard, petPhoto } from './files.js';
import { runPrintChecks, toSTL, PRINT_HEIGHT_MM } from './print.js';

const $ = (s) => document.querySelector(s);
let calMonth = null; // 'YYYY-MM'
let selDay = null;

export function initScreens() {
  $('#cal-prev').onclick = () => {
    calMonth = shiftMonth(calMonth, -1);
    renderRecords();
  };
  $('#cal-next').onclick = () => {
    calMonth = shiftMonth(calMonth, 1);
    renderRecords();
  };
  $('#cal-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    selDay = b.dataset.day;
    renderRecords();
  });
  $('#cal-legend').innerHTML = HABITS.map((h) => `<span><i class="dot ${h.id}"></i>${h.emoji}</span>`).join('');

  // 설정: 습관 이름
  const fields = $('#names-fields');
  fields.innerHTML = HABITS.map((h) => `<label class="field"><span>${h.emoji}</span><input name="${h.id}" maxlength="20" autocomplete="off" aria-label="${h.name} 이름"></label>`).join('');
  $('#names-form').onsubmit = (e) => {
    e.preventDefault();
    let st = getState();
    for (const h of HABITS) st = renameHabit(st, h.id, fields.querySelector(`[name="${h.id}"]`).value);
    setState(st);
    toast('습관 이름을 저장했어요');
  };

  // 내보내기 / 가져오기
  $('#export-btn').onclick = async () => {
    const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' });
    const r = await saveFile(blob, `habit-pet-backup-${today()}${isDebug ? '-debug' : ''}.json`, ['application/json', 'text/plain']);
    if (r !== 'cancelled') toast('백업 파일을 저장했어요');
  };
  $('#import-input').onchange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let next = null;
    try {
      next = normalizeState(JSON.parse(await file.text()));
    } catch {
      next = null;
    }
    if (!next) {
      toast('올바른 백업 파일이 아니에요');
      return;
    }
    if (!confirm(`기록 ${next.records.length}개, 도감 ${next.collection.length}마리를 불러올까요?\n지금 이 기기의 데이터는 바뀌어요.`)) return;
    setState(next);
    toast('백업을 불러왔어요');
  };
  $('#app-version').textContent = `버전 ${APP_VERSION}${isDebug ? ' · 디버그 모드 (실제 데이터와 따로 저장)' : ''}`;
}

export function renderScreens() {
  const active = document.querySelector('.screen.active')?.dataset.screen;
  if (active === 'records') renderRecords();
  if (active === 'dex') renderDex();
  if (active === 'settings') renderSettings();
}

// ---------- 기록 ----------
function shiftMonth(m, d) {
  let [y, mo] = m.split('-').map(Number);
  mo += d;
  while (mo < 1) {
    mo += 12;
    y--;
  }
  while (mo > 12) {
    mo -= 12;
    y++;
  }
  return `${y}-${String(mo).padStart(2, '0')}`;
}

function renderRecords() {
  const st = getState();
  const t = today();
  if (!calMonth) calMonth = t.slice(0, 7);
  if (!selDay) selDay = t;
  const [y, m] = calMonth.split('-').map(Number);
  $('#cal-title').textContent = `${y}년 ${m}월`;
  const byDay = new Map();
  for (const r of st.records) {
    if (!byDay.has(r.d)) byDay.set(r.d, new Set());
    byDay.get(r.d).add(r.h);
  }
  const first = `${calMonth}-01`;
  const startW = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const nDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let html = '';
  for (let i = 0; i < startW; i++) html += '<span class="cal-day out"></span>';
  for (let d = 1; d <= nDays; d++) {
    const key = addDays(first, d - 1);
    const set = byDay.get(key) || new Set();
    const cls = ['cal-day'];
    if (key === t) cls.push('today');
    if (key === selDay) cls.push('sel');
    if (set.size === 3) cls.push('full');
    if (diffDays(t, key) > 0) cls.push('future');
    const dots = HABITS.map((h) => `<i class="dot ${set.has(h.id) ? h.id : ''}"></i>`).join('');
    html += `<button type="button" class="${cls.join(' ')}" data-day="${key}" aria-label="${formatDayKo(key)} ${set.size}개 달성"><span class="num">${d}</span><span class="dots">${dots}</span></button>`;
  }
  $('#cal-grid').innerHTML = html;

  const set = byDay.get(selDay) || new Set();
  const items = HABITS.map((h) => `<li>${set.has(h.id) ? '✅' : '▫️'} ${h.emoji} ${escapeHtml(st.names[h.id])}</li>`).join('');
  const back = diffDays(selDay, t);
  const note = back === 0 ? '오늘 기록은 홈에서 바꿀 수 있어요.' : back === 1 ? '어제 기록은 홈의 "어제 기록 추가"에서 더할 수 있어요.' : back < 0 ? '아직 오지 않은 날이에요.' : '';
  $('#cal-detail').innerHTML = `<h3>${formatDayKo(selDay)}</h3><ul class="day-list">${items}</ul>${note ? `<p class="hint">${note}</p>` : ''}`;

  const inMonth = st.records.filter((r) => r.d.startsWith(calMonth));
  const cnt = { exercise: 0, study: 0, wake: 0 };
  for (const r of inMonth) cnt[r.h]++;
  const active = new Set(inMonth.map((r) => r.d)).size;
  $('#cal-summary').innerHTML = `<h3>${m}월 요약 · ${active}일 기록</h3><div class="sum-grid">${HABITS.map((h) => `<div><b>${cnt[h.id]}</b><small>${h.emoji} ${escapeHtml(st.names[h.id])}</small></div>`).join('')}</div>`;
}

// ---------- 도감 ----------
function renderDex() {
  const st = getState();
  const grid = $('#dex-grid');
  $('#dex-empty').hidden = st.collection.length > 0;
  const list = st.collection.map((p, i) => ({ p, i })).reverse();
  grid.innerHTML = list
    .map(({ p, i }) => `<button type="button" class="dex-card" data-i="${i}"><img alt="" data-i="${i}"><b>${escapeHtml(p.name || '이름 없음')}</b><small>${p.endDay ? formatDayKo(p.endDay) : ''} 완성</small></button>`)
    .join('');
  // 사진은 하나씩 천천히 (화면이 멈추지 않게)
  const imgs = [...grid.querySelectorAll('img')];
  let k = 0;
  const next = () => {
    if (k >= imgs.length) return;
    const img = imgs[k++];
    const p = st.collection[Number(img.dataset.i)];
    if (p) img.src = petPhoto(p.appearance, { width: 400, height: 480 });
    setTimeout(next, 16);
  };
  next();
  for (const b of grid.querySelectorAll('.dex-card')) b.onclick = () => openPetDetail(Number(b.dataset.i));
  const lab = $('#lab-list');
  lab.hidden = !LAB_ENABLED;
  if (LAB_ENABLED && !lab.dataset.ready) {
    lab.dataset.ready = '1';
    renderLab(lab, { stlFlow, onOpen: () => pauseHome(true), onClose: () => pauseHome(false) });
  }
}
$('#lab').addEventListener('click', (e) => {
  if (e.target.id === 'lab') closeLab();
});

export function openPetDetail(index) {
  const st = getState();
  const p = st.collection[index];
  if (!p) return;
  const sheet = $('#detail-sheet');
  const s = p.stats || {};
  const days = p.startDay && p.endDay ? diffDays(p.startDay, p.endDay) + 1 : null;
  sheet.innerHTML = `<h2>${escapeHtml(p.name || '이름 없음')}</h2>
    <p>${p.startDay ? `${formatDayKo(p.startDay)} ~ ${formatDayKo(p.endDay)} · ${days}일` : ''}<br>
    ${HABITS.map((h) => `${h.emoji} ${s.counts?.[h.id] ?? 0}회`).join(' · ')} · 최장 연속 ${s.longestRun ?? '-'}일</p>
    <div class="grow-card" id="dt-card"><div class="spinner">카드를 만드는 중…</div></div>
    <button class="secondary" type="button" id="dt-img" disabled>이미지 저장</button>
    <div id="dt-stl"></div>
    <button class="secondary" type="button" id="dt-rename">이름 바꾸기</button>
    <button class="primary" type="button" id="dt-close">닫기</button>`;
  $('#detail').hidden = false;
  let url = null;
  makeGrowthCard(p, st.names).then((u) => {
    url = u;
    const box = sheet.querySelector('#dt-card');
    if (box) box.innerHTML = `<img alt="성장 기록 카드" src="${u}">`;
    const b = sheet.querySelector('#dt-img');
    if (b) b.disabled = false;
  });
  sheet.querySelector('#dt-img').onclick = async () => {
    if (!url) return;
    const r = await saveFile(dataURLToBlob(url), `${p.name || 'pet'}-성장기록.png`);
    if (r !== 'cancelled') toast('이미지를 저장했어요');
  };
  stlFlow(sheet.querySelector('#dt-stl'), p);
  sheet.querySelector('#dt-rename').onclick = () => {
    const name = prompt('새 이름', p.name || '');
    if (name && name.trim()) {
      setState(namePet(getState(), index, name));
      openPetDetail(index);
    }
  };
  sheet.querySelector('#dt-close').onclick = () => ($('#detail').hidden = true);
}
$('#detail').addEventListener('click', (e) => {
  if (e.target.id === 'detail') $('#detail').hidden = true;
});

/** STL: 1) 만들고 검사 → 결과 표시 2) 저장 (iOS 공유 시트는 사용자가 누른 직후에만 열리므로 두 단계) */
export function stlFlow(box, entry) {
  box.innerHTML = `<button class="secondary" type="button" data-act="make">3D 출력용 STL 만들기 (${PRINT_HEIGHT_MM}mm)</button>`;
  box.querySelector('[data-act="make"]').onclick = () => {
    box.innerHTML = '<div class="spinner">모델을 만들고 출력 검사를 하는 중… (몇 초 걸려요)</div>';
    setTimeout(() => {
      let res;
      try {
        res = runPrintChecks(entry.appearance);
      } catch (err) {
        box.innerHTML = `<p class="hint">STL을 만들지 못했어요: ${escapeHtml(err.message)}</p>`;
        return;
      }
      const stl = toSTL(res.positions, res.indices, entry.name || 'habit-pet');
      const items = res.items.map((x) => `<li class="${x.ok ? 'ok' : 'bad'}">${x.label} <small>${escapeHtml(x.detail)}</small></li>`).join('');
      box.innerHTML = `<ul class="checks" data-ok="${res.ok}">${items}</ul>
        <p class="hint">${res.ok ? '출력 검사를 모두 통과했어요.' : '일부 검사를 통과하지 못했어요. 출력 전에 슬라이서에서 확인해 주세요.'} 삼각형 ${res.mesh.triangles.toLocaleString()}개, ${(stl.byteLength / 1048576).toFixed(1)}MB</p>
        <button class="secondary" type="button" data-act="save">STL 파일 저장</button>`;
      box.querySelector('[data-act="save"]').onclick = async () => {
        const blob = new Blob([stl], { type: 'model/stl' });
        const r = await saveFile(blob, `${entry.name || 'habit-pet'}-${PRINT_HEIGHT_MM}mm.stl`, ['model/stl', 'application/octet-stream']);
        if (r !== 'cancelled') toast('STL 파일을 저장했어요');
      };
    }, 60);
  };
}

// ---------- 설정 ----------
function renderSettings() {
  const st = getState();
  const fields = $('#names-fields');
  for (const h of HABITS) {
    const inp = fields.querySelector(`[name="${h.id}"]`);
    if (document.activeElement !== inp) inp.value = st.names[h.id];
  }
  const persisted = window.__persisted;
  $('#storage-status').textContent =
    persisted === true
      ? '이 기기에 오래 보관하도록 허락받았어요.'
      : persisted === false
        ? '브라우저가 오래 보관을 허락하지 않았어요. 홈 화면에 추가해서 쓰고, 가끔 백업해 주세요.'
        : '';
}
