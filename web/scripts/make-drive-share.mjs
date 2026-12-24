// Makes the picture WhatsApp shows under a shared drive link (public/brand/drive-share.jpg).
// Run from web/ when the ticket's look changes: node scripts/make-drive-share.mjs
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { Art } from '../src/volunteer/art.ts';

const file = (p, type) => `data:${type};base64,${readFileSync(p).toString('base64')}`;
const font = 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>@font-face{font-family:A;src:url(${file(font, 'font/woff2')});font-weight:100 900}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;background:radial-gradient(120% 90% at 30% 0,#11809a,#0a6b80 45%,#075466);font-family:A;color:#0b2234;padding:44px 70px}
img{height:62px;display:block;margin-bottom:34px}.t{display:grid;grid-template-columns:1fr 330px;height:440px;filter:drop-shadow(0 18px 24px #02222b80)}
.a{background:#fdfcf7;border-radius:28px 0 0 28px;overflow:hidden}.p{height:236px;overflow:hidden}.p svg{width:100%;height:100%;display:block}
h1{font-size:68px;line-height:1;font-weight:800;letter-spacing:-.025em;padding:34px 40px}
.s{background:#f5b800;border-radius:0 28px 28px 0;border-left:7px dotted #0a6073;padding:40px 34px;display:flex;align-items:end;font-size:58px;line-height:.98;font-weight:850;letter-spacing:-.03em}</style>
<img src="${file('public/brand/wordmark.png', 'image/png')}"><div class="t"><div class="a"><div class="p">${Art.reading()}</div><h1>You’re invited to volunteer</h1></div><div class="s">Save your place</div></div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: 'public/brand/drive-share.jpg', type: 'jpeg', quality: 84 });
await browser.close();
