// 여러 캡처를 한 장으로 (라벨 포함). 사용법: node montage.mjs out.png "라벨=파일" ...
import { chromium } from 'playwright';
import fs from 'node:fs';
const [, , out, ...items] = process.argv;
const cells = items.map((s) => { const [label, file] = s.split('='); return { label, src: 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') }; });
const html = `<html><body style="margin:0;background:#efdccb;font-family:-apple-system,'Apple SD Gothic Neo',sans-serif">
<div style="display:flex;gap:16px;padding:16px">${cells.map((c) => `<figure style="margin:0;text-align:center"><img src="${c.src}" style="height:640px;border-radius:18px;display:block"><figcaption style="font-size:20px;font-weight:700;color:#4b3a30;margin-top:8px">${c.label}</figcaption></figure>`).join('')}</div></body></html>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 400, height: 400 } });
await p.setContent(html);
await p.waitForTimeout(200);
await p.screenshot({ path: out, fullPage: true });
await b.close();
console.log('saved', out);
