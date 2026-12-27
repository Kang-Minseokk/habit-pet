// 아이폰 화면 크기에서 실제로 눌러 보는 E2E 테스트 (Playwright).
// 사용법: (프로젝트 폴더에서) python3 -m http.server 8765 & 후
//         PLAYWRIGHT_BROWSERS_PATH=.devtools/browsers node .devtools/e2e.mjs [webkit|chromium]
import { webkit, chromium, devices } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSTL, analyzeMesh } from '../js/print.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.E2E_BASE || 'http://localhost:8765/';
const SHOTS = path.join(ROOT, 'screenshots');
const which = process.argv[2] || 'webkit';
const engine = which === 'chromium' ? chromium : webkit;
const device = which === 'chromium' ? { ...devices['iPhone 15'], defaultBrowserType: 'chromium' } : devices['iPhone 15'];
delete device.defaultBrowserType;
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const allErrors = [];
let browser;

function at(day, hm = '10:00') {
  return new Date(`${day}T${hm}:00+09:00`);
}

async function newPage({ time, offline = false, keepShare = false } = {}) {
  const ctx = await browser.newContext({ ...device, timezoneId: 'Asia/Seoul', locale: 'ko-KR', acceptDownloads: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  if (!keepShare) {
    // 데스크톱 브라우저에는 아이폰 공유 시트가 없으므로 다운로드 경로로 확인한다
    await page.addInitScript(() => {
      try {
        delete Navigator.prototype.share;
        delete Navigator.prototype.canShare;
      } catch {}
    });
  }
  page.on('dialog', (d) => d.accept());
  const errs = [];
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  page.on('pageerror', (e) => errs.push(String(e)));
  page.errs = errs;
  if (time) await page.clock.setFixedTime(time);
  return { ctx, page };
}

async function open(page, q = '') {
  await page.goto(BASE + 'index.html' + q);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
}
const text = (page, sel) => page.locator(sel).innerText();
async function idle(page) {
  await page.waitForFunction(() => !window.__app.busy(), null, { timeout: 15000 });
}
async function tap(page, id) {
  await idle(page);
  await page.click(`.habit[data-id="${id}"]`);
  await page.waitForTimeout(80);
}
const isDone = (page, id) => page.locator(`.habit[data-id="${id}"]`).evaluate((el) => el.classList.contains('done'));

async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`✅ ${name}`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t0, err: e.message.split('\n')[0] });
    console.log(`❌ ${name}\n   ${e.message.split('\n').slice(0, 3).join('\n   ')}`);
  }
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
async function finish(ctx, page, name) {
  if (page.errs.length) allErrors.push(`${name}: ${page.errs.join(' | ')}`);
  await ctx.close();
}

browser = await engine.launch();

// 1. 첫 실행 → 기록 → 취소 → 새로고침 후 유지
await check('첫 실행 → 기록 → 취소 → 새로고침 후 유지', async () => {
  const { ctx, page } = await newPage({ time: at('2026-12-23') });
  await open(page);
  expect((await text(page, '#stage-badge')) === '알 · 0점', '첫 화면은 알 0점');
  expect((await text(page, '#today-label')).includes('12월 23일'), '오늘 날짜 표시');
  await page.screenshot({ path: path.join(SHOTS, 'e2e-01-first-run.png') });
  await tap(page, 'exercise');
  expect((await text(page, '#stage-badge')) === '알 · 1점', '운동 누르면 1점');
  expect(await isDone(page, 'exercise'), '운동 버튼 완료 표시');
  await tap(page, 'exercise');
  expect((await text(page, '#stage-badge')) === '알 · 0점', '다시 누르면 취소되어 0점');
  await tap(page, 'exercise');
  await tap(page, 'study');
  expect((await text(page, '#stage-badge')) === '알 · 2점', '2점');
  await page.reload();
  await page.waitForFunction(() => window.__ready === true);
  expect((await text(page, '#stage-badge')) === '알 · 2점', '새로고침 후 2점 유지');
  expect((await isDone(page, 'exercise')) && (await isDone(page, 'study')) && !(await isDone(page, 'wake')), '버튼 상태 유지');
  await finish(ctx, page, 'first-run');
});

// 2. 새벽 4시 경계 + 어제 기록 추가
await check('새벽 4시 경계와 어제 기록 추가', async () => {
  const { ctx, page } = await newPage({ time: at('2026-12-23', '23:30') });
  await open(page);
  await tap(page, 'wake');
  // 다음 날 새벽 3:59 → 아직 23일
  await page.clock.setFixedTime(at('2026-12-24', '03:59'));
  await page.reload();
  await page.waitForFunction(() => window.__ready === true);
  expect((await text(page, '#today-label')).includes('12월 23일'), `3:59는 전날이어야 함: ${await text(page, '#today-label')}`);
  expect(await isDone(page, 'wake'), '3:59에도 같은 날 기록이 보임');
  await tap(page, 'study'); // 3:59에 누른 기록은 23일 기록
  // 4:00 → 24일
  await page.clock.setFixedTime(at('2026-12-24', '04:00'));
  await page.reload();
  await page.waitForFunction(() => window.__ready === true);
  expect((await text(page, '#today-label')).includes('12월 24일'), '4:00부터 새 날');
  expect(!(await isDone(page, 'wake')) && !(await isDone(page, 'study')), '새 날은 버튼이 비어 있음');
  const recs = await page.evaluate(() => window.__app.getState().records.map((r) => `${r.d}:${r.h}`));
  expect(recs.includes('2026-12-23:study'), `3:59 기록은 23일로 저장: ${recs}`);
  // 어제 기록 추가 → 오늘 추가한 것은 취소 가능, 원래 어제 누른 건 취소 불가
  await page.click('#day-toggle');
  expect((await text(page, '#panel-title')).includes('어제'), '어제 모드');
  expect(await isDone(page, 'wake'), '어제 기록 보임');
  await tap(page, 'exercise');
  expect(await isDone(page, 'exercise'), '어제 운동 추가됨');
  await tap(page, 'exercise');
  expect(!(await isDone(page, 'exercise')), '오늘 추가한 어제 기록은 취소 가능');
  await tap(page, 'wake');
  expect(await isDone(page, 'wake'), '어제 눌렀던 기록은 오늘 취소할 수 없음');
  expect((await text(page, '#toast')).includes('오늘 누른 기록만'), '취소 불가 안내');
  await page.click('#day-toggle');
  expect((await text(page, '#stage-badge')) === '알 · 2점', `점수 2점: ${await text(page, '#stage-badge')}`);
  await finish(ctx, page, '4am');
});

// 3. 7일 연속 → 무늬, 3일 쉬고 복귀 → 별
await check('7일 연속이면 무늬, 3일 쉬고 돌아오면 별', async () => {
  const { ctx, page } = await newPage({ time: at('2026-12-01') });
  for (let i = 0; i < 7; i++) {
    const d = `2026-12-${String(1 + i).padStart(2, '0')}`;
    await page.clock.setFixedTime(at(d));
    await open(page);
    await tap(page, 'study');
  }
  expect((await text(page, '#gauge-stats')).includes('무늬 1개'), `7일 뒤 무늬 1개: ${await text(page, '#gauge-stats')}`);
  expect((await text(page, '#gauge-stats')).includes('연속 7일'), '연속 7일');
  // 8, 9, 10일 쉼 → 11일 복귀
  await page.clock.setFixedTime(at('2026-12-11'));
  await open(page);
  expect((await text(page, '#gauge-stats')).includes('연속 0일'), '쉬면 연속 0일');
  await tap(page, 'study');
  expect((await text(page, '#gauge-stats')).includes('별 1개'), `복귀하면 별 1개: ${await text(page, '#gauge-stats')}`);
  await idle(page);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-03-pattern-star.png') });
  await finish(ctx, page, 'streak');
});

// 4. 알부터 완성까지 (매일 3개 × 20일) → 이름 → 카드 → 이미지·STL 저장 → 새 알
await check('알부터 완성, 이름 짓기, 카드 이미지·STL 저장, 새 알 시작', async () => {
  const { ctx, page } = await newPage({ time: at('2026-11-01') });
  const stageShots = { 3: 'stage-1-baby', 15: 'stage-2-child', 35: 'stage-3-teen' };
  let score = 0;
  for (let i = 0; i < 20; i++) {
    const d = `2026-11-${String(1 + i).padStart(2, '0')}`;
    await page.clock.setFixedTime(at(d));
    await open(page);
    if (i === 0) {
      await page.screenshot({ path: path.join(SHOTS, 'app-stage-0-egg.png') });
    }
    for (const h of ['exercise', 'study', 'wake']) {
      await tap(page, h);
      score++;
      if (stageShots[score]) {
        await idle(page);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SHOTS, `app-${stageShots[score]}.png`) });
      }
    }
  }
  // 완성 연출
  await page.waitForSelector('#finale:not([hidden])', { timeout: 5000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, 'app-stage-4-complete.png') });
  await page.click('#fin-next');
  await page.fill('#fin-name', '보리');
  await page.click('#fin-form button[type=submit]');
  await page.waitForSelector('#fin-card img', { timeout: 20000 });
  await page.screenshot({ path: path.join(SHOTS, 'e2e-04-growth-card.png') });
  // 이미지 저장
  const [imgDl] = await Promise.all([page.waitForEvent('download'), page.click('#fin-img')]);
  const imgPath = path.join(SHOTS, 'e2e-growth-card.png');
  await imgDl.saveAs(imgPath);
  expect(imgDl.suggestedFilename().endsWith('.png') && fs.statSync(imgPath).size > 50000, '카드 이미지 저장');
  // STL
  await page.click('#fin-stl [data-act="make"]');
  await page.waitForSelector('#fin-stl .checks', { timeout: 60000 });
  const checksOk = await page.locator('#fin-stl .checks').getAttribute('data-ok');
  const checkText = await text(page, '#fin-stl .checks');
  expect(checksOk === 'true', `출력 검사 통과: ${checkText}`);
  const [stlDl] = await Promise.all([page.waitForEvent('download'), page.click('#fin-stl [data-act="save"]')]);
  const stlPath = path.join(ROOT, '.devtools', 'out-boree.stl');
  await stlDl.saveAs(stlPath);
  const buf = fs.readFileSync(stlPath);
  const m = analyzeMesh(...Object.values(parseSTL(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))));
  expect(m.closed && m.components === 1 && Math.abs(m.size[1] - 80) < 0.5 && m.stable, `내려받은 STL 검사: ${JSON.stringify({ closed: m.closed, comp: m.components, h: m.size[1], stable: m.stable })}`);
  results.stl = { file: stlDl.suggestedFilename(), triangles: m.triangles, sizeMm: m.size.map((x) => +x.toFixed(1)), checks: checkText.replace(/\n/g, ' / ') };
  // 새 알
  await page.click('#fin-done');
  await page.waitForTimeout(400);
  expect((await text(page, '#stage-badge')) === '알 · 0점', '새 알 0점');
  await page.click('#tabs [data-tab="dex"]');
  await page.waitForTimeout(800);
  expect((await text(page, '#dex-grid')).includes('보리'), '도감에 보리');
  await page.screenshot({ path: path.join(SHOTS, 'e2e-05-dex.png') });
  await page.click('.dex-card');
  await page.waitForSelector('#dt-card img', { timeout: 20000 });
  await page.click('#dt-close');
  // 새로고침해도 도감과 새 알 유지
  await page.reload();
  await page.waitForFunction(() => window.__ready === true);
  const st = await page.evaluate(() => ({ n: window.__app.getState().collection.length, name: window.__app.getState().collection[0].name, score: window.__app.getState().records.length }));
  expect(st.n === 1 && st.name === '보리' && st.score === 60, `새로고침 후 유지: ${JSON.stringify(st)}`);
  await page.click('#tabs [data-tab="records"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-06-calendar.png') });
  await finish(ctx, page, 'full-flow');
});

// 5. 내보내기 → 가져오기 똑같이 복원 + 습관 이름 바꾸기
await check('설정: 이름 바꾸기, 내보내기 → 새 기기에서 가져오기 = 똑같이 복원', async () => {
  const { ctx, page } = await newPage({ time: at('2026-12-23') });
  await open(page, '?debug=1');
  await page.click('#dbg-toggle');
  await page.selectOption('#dbg-pattern', 'random');
  await page.click('#dbg-fill');
  await page.waitForTimeout(500);
  if (await page.locator('#finale:not([hidden])').count()) {
    await page.click('#fin-next');
    await page.click('#fin-form button[type=submit]');
    await page.click('#fin-done');
  }
  await page.click('#tabs [data-tab="settings"]');
  await page.fill('#names-fields [name="study"]', '독서');
  await page.click('#names-form button[type=submit]');
  await page.click('#tabs [data-tab="home"]');
  expect((await text(page, '.habit[data-id="study"] .name')) === '독서', '이름이 바뀜');
  const before = await page.evaluate(() => JSON.stringify(window.__app.getState()));
  await page.click('#tabs [data-tab="settings"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-btn')]);
  const file = path.join(ROOT, '.devtools', 'out-backup.json');
  await dl.saveAs(file);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-07-settings.png') });
  await finish(ctx, page, 'export');

  const fresh = await newPage({ time: at('2026-12-23') });
  await open(fresh.page, '?debug=1');
  const empty = await fresh.page.evaluate(() => window.__app.getState().records.length);
  expect(empty === 0, '새 기기는 비어 있음');
  await fresh.page.click('#tabs [data-tab="settings"]');
  await fresh.page.setInputFiles('#import-input', file);
  await fresh.page.waitForTimeout(500);
  const after = await fresh.page.evaluate(() => JSON.stringify(window.__app.getState()));
  expect(after === before, '가져온 데이터가 내보낸 데이터와 완전히 같음');
  await fresh.page.reload();
  await fresh.page.waitForFunction(() => window.__ready === true);
  const after2 = await fresh.page.evaluate(() => JSON.stringify(window.__app.getState()));
  expect(after2 === before, '새로고침 후에도 같음');
  // 실제 데이터와 디버그 데이터는 분리
  const realKey = await fresh.page.evaluate(() => localStorage.getItem('habitpet:v1'));
  expect(realKey === null || !JSON.parse(realKey).records.length, '디버그 데이터가 실제 데이터에 섞이지 않음');
  await finish(fresh.ctx, fresh.page, 'import');
});

// 6. 앱 안에서 운동만 / 공부만 / 골고루 30일 캡처 (디버그 채우기)
await check('앱 화면에서 운동만/공부만/골고루 30일 캡처', async () => {
  for (const [pattern, name] of [['exercise', 'exercise'], ['study', 'study'], ['rotate', 'balanced'], ['wake', 'wake']]) {
    const { ctx, page } = await newPage({ time: at('2026-12-23') });
    await open(page, '?debug=1');
    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.reload();
    await page.waitForFunction(() => window.__ready === true);
    // 같은 시드로 비교
    await page.evaluate(() => {
      const st = JSON.parse(localStorage.getItem('habitpet:debug:v1'));
      st.pet.seed = 20261222;
      localStorage.setItem('habitpet:debug:v1', JSON.stringify(st));
    });
    await page.reload();
    await page.waitForFunction(() => window.__ready === true);
    await page.click('#dbg-toggle');
    await page.selectOption('#dbg-pattern', pattern);
    await page.click('#dbg-fill');
    await page.click('#dbg-toggle');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(SHOTS, `app-30days-${name}.png`) });
    await finish(ctx, page, `30days-${name}`);
  }
});

// 6-2. 도감의 조합 실험실 (테스트용): 10가지 조합을 3D로, 횟수를 바꾸면 상징이 바뀌고 STL도 검사된다
await check('도감 조합 실험실: 3D 보기, 횟수에 따른 상징, STL 검사·저장', async () => {
  const { ctx, page } = await newPage({ time: at('2026-12-23') });
  await open(page, '?debug=1');
  await page.click('[data-tab="dex"]');
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('#lab-list img')];
    return imgs.length === 17 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  }, null, { timeout: 90000 });
  // 종 7가지: 카드를 누르면 그 종으로 열린다
  await page.click('[data-species="chick"]');
  await page.waitForTimeout(800);
  expect((await text(page, '#lab-name')).includes('삐약이'), `종 카드: ${await text(page, '#lab-name')}`);
  await page.click('#lab-controls [data-sp="frog"]');
  await page.waitForTimeout(600);
  expect((await text(page, '#lab-sub')).includes('개굴이'), `종 바꾸기: ${await text(page, '#lab-sub')}`);
  await page.click('#lab-controls [data-coat="twotone"]');
  await page.waitForTimeout(600);
  expect((await text(page, '#lab-sub')).includes('투톤'), `털 무늬: ${await text(page, '#lab-sub')}`);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-11-lab-species.png') });
  await page.click('#lab-close');
  // 조합 목록을 다른 종으로
  await page.click('[data-pick="turtle"]');
  await page.waitForFunction(() => [...document.querySelectorAll('#lab-combos img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 60000 });
  await page.click('[data-combo="st"]');
  await page.waitForTimeout(800);
  const gear = () => page.locator('#lab-gear').innerText();
  let g = await gear();
  expect((await text(page, '#lab-name')).includes('거부기'), `고른 종으로 열림: ${await text(page, '#lab-name')}`);
  expect(g.includes('안경') && g.includes('학사모') && !g.includes('머리띠'), `공부만: ${g}`);
  const setSlider = (k, v) => page.$eval(`#lab-controls input[data-k="${k}"]`, (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); }, v);
  await setSlider('study', 9);
  await page.waitForTimeout(500);
  g = await gear();
  expect(!g.includes('안경') && !g.includes('학사모'), `공부 9회면 안경 없음: ${g}`);
  await setSlider('exercise', 20);
  await page.waitForTimeout(500);
  g = await gear();
  expect(g.includes('머리띠') && g.includes('복근') && !g.includes('손목'), `운동 20회: ${g}`);
  expect((await text(page, '#lab-name')).includes('직접 조정'), '조정 표시');
  await page.screenshot({ path: path.join(SHOTS, 'e2e-09-lab.png') });
  // STL: 만들고 검사 → 저장
  await page.click('#lab-stl [data-act="make"]');
  await page.waitForSelector('#lab-stl .checks', { timeout: 60000 });
  const ok = await page.locator('#lab-stl .checks').getAttribute('data-ok');
  expect(ok === 'true', 'STL 출력 검사 통과');
  const dl = page.waitForEvent('download');
  await page.click('#lab-stl [data-act="save"]');
  const file = await dl;
  expect(file.suggestedFilename().endsWith('80mm.stl'), file.suggestedFilename());
  await page.click('#lab-close');
  expect(await page.locator('#lab').isHidden(), '닫힘');
  await finish(ctx, page, 'lab');
});

// 7. 오프라인 실행 (서비스 워커)
await check('오프라인 실행 (서비스 워커 캐시)', async () => {
  const ctx = await browser.newContext({ ...device, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(BASE + 'index.html');
  await page.waitForFunction(() => window.__ready === true);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => window.__ready === true && !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 });
  await page.click('.habit[data-id="wake"]');
  await page.waitForTimeout(500);
  expect((await text(page, '#stage-badge')).includes('1점'), '오프라인에서도 기록됨');
  const caches = await page.evaluate(async () => (await self.caches.keys()).join(','));
  expect(caches.split(',').length === 1, `캐시는 현재 버전 하나만: ${caches}`);
  await page.screenshot({ path: path.join(SHOTS, 'e2e-08-offline.png') });
  if (errs.length) allErrors.push(`offline: ${errs.join(' | ')}`);
  await ctx.close();
});

await check('콘솔 오류 0개', async () => {
  expect(allErrors.length === 0, allErrors.join('\n'));
});

await browser.close();
const okN = results.filter((r) => r.ok).length;
console.log(`\n${which}: ${okN}/${results.length} 통과`);
fs.writeFileSync(path.join(ROOT, '.devtools', `e2e-result-${which}.json`), JSON.stringify({ results, stl: results.stl, errors: allErrors }, null, 2));
process.exit(okN === results.length ? 0 : 1);
