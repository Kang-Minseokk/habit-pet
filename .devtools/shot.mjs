// 사용법: node .devtools/shot.mjs <url경로> <출력png> [width] [height] [browser]
import { webkit, chromium } from 'playwright';
const [, , path, out, w = '1420', h = '560', which = 'webkit'] = process.argv;
const browser = await (which === 'chromium' ? chromium : webkit).launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://localhost:8765/${path}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(300);
await page.screenshot({ path: out, fullPage: true });
console.log('saved', out, errors.length ? 'ERRORS: ' + errors.join(' | ') : 'no errors');
await browser.close();
