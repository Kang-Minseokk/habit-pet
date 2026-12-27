// 아이콘 PNG 만들기: tools/icon.html을 찍어 크기별로 저장
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
await page.goto('http://localhost:8765/tools/icon.html');
await page.waitForFunction(() => window.__ready === true);
await page.waitForTimeout(300);
const el = await page.$('#box');
const out = '../icons/';
await el.screenshot({ path: out + 'icon-512.png' });
await el.screenshot({ path: out + 'icon-maskable-512.png' });
for (const [name, size] of [['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  const p2 = await browser.newPage({ viewport: { width: size, height: size } });
  await p2.setContent(`<img src="data:image/png;base64,${(await el.screenshot()).toString('base64')}" style="width:${size}px;height:${size}px;display:block">`);
  await p2.locator('img').screenshot({ path: out + name });
  await p2.close();
}
await browser.close();
console.log('icons done');
