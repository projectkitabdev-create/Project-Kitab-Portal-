// Makes the install icons (manifest) from public/brand/emblem.png and the navy of the
// iPhone icon. Run once when the brand changes: node scripts/make-icons.mjs
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';

const emblem = `data:image/png;base64,${readFileSync('public/brand/emblem.png').toString('base64')}`;
const touch = `data:image/png;base64,${readFileSync('public/brand/apple-touch-icon.png').toString('base64')}`;
const browser = await chromium.launch();
const page = await browser.newPage();
const out = await page.evaluate(async ({ emblem, touch }) => {
  const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; });
  const [e, t] = await Promise.all([load(emblem), load(touch)]);
  // The navy from the middle of the iPhone icon's top edge.
  const probe = document.createElement('canvas'); probe.width = t.width; probe.height = t.height;
  const pc = probe.getContext('2d'); pc.drawImage(t, 0, 0);
  const [r, g, b] = pc.getImageData(Math.floor(t.width / 2), 12, 1, 1).data;
  const bg = `rgb(${r}, ${g}, ${b})`;
  const make = (size, scale) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, size, size);
    x.imageSmoothingQuality = 'high';
    const w = size * scale; x.drawImage(e, (size - w) / 2, (size - w) / 2, w, w);
    return c.toDataURL('image/png');
  };
  // "any" icons fill 78%; the maskable one keeps the emblem inside the 60% safe circle.
  return { bg, i192: make(192, 0.78), i512: make(512, 0.78), m512: make(512, 0.6) };
}, { emblem, touch });
await browser.close();
const save = (name, url) => writeFileSync(`public/brand/${name}`, Buffer.from(url.split(',')[1], 'base64'));
save('icon-192.png', out.i192); save('icon-512.png', out.i512); save('icon-maskable-512.png', out.m512);
console.log('background', out.bg);
