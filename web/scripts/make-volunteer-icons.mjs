// Makes the on-field volunteer side's app icons from the owner's artwork in scripts/icons/.
// The member portal's icons come from make-icons.mjs and are separate.
// Run from web/ when the artwork changes: node scripts/make-volunteer-icons.mjs
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';

const url = (f) => `data:image/png;base64,${readFileSync(`scripts/icons/${f}`).toString('base64')}`;
const browser = await chromium.launch();
const page = await browser.newPage();
const out = await page.evaluate(async ({ ios, android }) => {
  const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; });
  const [i, a] = await Promise.all([load(ios), load(android)]);
  const px = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data; };
  // How far the white figure reaches from the centre: Android may crop anything beyond 0.4 of the width.
  const d = px(a); let far = 0;
  for (let y = 0; y < a.height; y += 2) for (let x = 0; x < a.width; x += 2) if (d[(y * a.width + x) * 4] > 128) far = Math.max(far, Math.hypot(x - a.width / 2, y - a.height / 2));
  const reach = far / a.width;
  const bg = `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
  const make = (img, size, scale = 1) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, size, size); x.imageSmoothingQuality = 'high';
    const w = size * scale; x.drawImage(img, (size - w) / 2, (size - w) / 2, w, w);
    return c.toDataURL('image/png');
  };
  const fit = Math.min(1, 0.395 / reach);
  return { reach, fit, files: { 'volunteer-touch-icon.png': make(i, 180), 'volunteer-icon-192.png': make(a, 192), 'volunteer-icon-512.png': make(a, 512), 'volunteer-maskable-512.png': make(a, 512, fit) } };
}, { ios: url('volunteer-ios.png'), android: url('volunteer-android.png') });
await browser.close();
for (const [name, data] of Object.entries(out.files)) writeFileSync(`public/brand/${name}`, Buffer.from(data.split(',')[1], 'base64'));
console.log(`figure reaches ${out.reach.toFixed(3)} of the width (limit 0.4); maskable drawn at ${out.fit.toFixed(3)}`);
