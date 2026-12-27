// 도감의 조합 실험실 캡처 (아이폰 15, WebKit)
import { webkit, devices } from 'playwright';
const out = process.argv[2] || '../screenshots';
const browser = await webkit.launch();
const ctx = await browser.newContext({ ...devices['iPhone 15'] });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('http://localhost:8765/?debug=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
await page.click('[data-tab="dex"]');
await page.waitForFunction(() => [...document.querySelectorAll('#lab-list img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 60000 });
await page.evaluate(() => document.querySelector('#lab-list').scrollIntoView());
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/lab-01-list.png` });
await page.click('[data-combo="ex-st"]');
await page.waitForTimeout(1800);
await page.screenshot({ path: `${out}/lab-02-ex-st.png` });
// 공부를 0으로 → 운동만 30
await page.$eval('#lab-controls input[data-k="study"]', (el) => { el.value = 0; el.dispatchEvent(new Event('input')); });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/lab-03-slider.png` });
// 다른 개체
await page.click('#lab-seed');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/lab-04-seed.png` });
// 돌려 보기 (드래그)
const box = await page.locator('#lab-canvas').boundingBox();
await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(250);
await page.screenshot({ path: `${out}/lab-05-rotate.png` });
await page.click('#lab-close');
const paused = await page.evaluate(() => document.querySelector('#lab').hidden);
console.log('closed', paused, errors.length ? 'ERRORS: ' + errors.join(' | ') : 'no errors');
await browser.close();
