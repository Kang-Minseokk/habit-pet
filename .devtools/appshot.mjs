// 사용법: node appshot.mjs <경로> <출력> [스크립트(js 문자열)]
import { webkit, devices } from 'playwright';
const [, , path, out, script] = process.argv;
const browser = await webkit.launch();
const ctx = await browser.newContext({ ...devices['iPhone 15'] });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:8765/${path}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
if (script) await page.evaluate(script);
await page.waitForTimeout(1800);
await page.screenshot({ path: out });
console.log('saved', out, errors.length ? 'ERRORS: ' + errors.join(' | ') : 'no errors');
await browser.close();
