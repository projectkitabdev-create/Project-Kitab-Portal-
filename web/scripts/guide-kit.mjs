// Helpers for the guide videos (UI_VIDEO=<dir> UI_ONLY=guide-... npm run check:ui).
// Records the portal with made-up data, draws a cursor, spotlight, progress bar and captions into the
// page, and logs a cue (sound name + time) for everything that moves or appears, so scripts/guide-mix.mjs
// can lay a matching sound on each one. No real member data is ever on screen.

// Runs in the page before it loads.
export const GUIDE_INIT = () => {
  const style = document.createElement('style');
  style.textContent = `
    #g-cursor{position:fixed;left:0;top:0;width:30px;height:30px;margin:-4px 0 0 -4px;z-index:2147483647;pointer-events:none;
      filter:drop-shadow(0 3px 4px rgba(0,0,0,.6))}
    .g-ripple{position:fixed;z-index:2147483646;pointer-events:none;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;
      border:4px solid #f4b400;animation:g-ripple 460ms ease-out forwards}
    @keyframes g-ripple{to{transform:scale(5);opacity:0}}
    #g-spot{position:fixed;z-index:2147483640;pointer-events:none;border-radius:16px;opacity:0;
      box-shadow:0 0 0 9999px rgba(3,10,16,.66),0 0 0 4px #f4b400,0 0 34px 6px rgba(244,180,0,.55);
      transition:left 240ms cubic-bezier(.2,.9,.3,1),top 240ms cubic-bezier(.2,.9,.3,1),width 240ms cubic-bezier(.2,.9,.3,1),height 240ms cubic-bezier(.2,.9,.3,1),opacity 180ms}
    #g-spot.on{opacity:1}
    #g-cap{position:fixed;left:50%;bottom:120px;transform:translate(-50%,24px) scale(.9);z-index:2147483645;max-width:min(1000px,88vw);
      padding:16px 34px;border-radius:18px;background:#f4b400;color:#07131e;font:800 40px/1.15 system-ui,sans-serif;letter-spacing:-.01em;
      text-align:center;opacity:0;pointer-events:none;box-shadow:0 10px 30px rgba(0,0,0,.45);
      transition:opacity 140ms ease-out,transform 260ms cubic-bezier(.2,1.4,.4,1)}
    #g-cap.on{opacity:1;transform:translate(-50%,0) scale(1)}
    #g-prog{position:fixed;left:0;top:0;height:7px;width:0;z-index:2147483645;background:linear-gradient(90deg,#f4b400,#ffd966);
      box-shadow:0 0 12px rgba(244,180,0,.8);transition:width 300ms ease-out;pointer-events:none}
    #g-title{position:fixed;inset:0;z-index:2147483644;display:grid;place-content:center;gap:16px;text-align:center;
      background:radial-gradient(circle at 50% 40%,#16405f,#07131e);color:#fff;opacity:0;pointer-events:none;
      transition:opacity 160ms ease-out;font-family:system-ui,sans-serif}
    #g-title.on{opacity:1}
    #g-title b{font:900 84px/1.05 system-ui,sans-serif;letter-spacing:-.02em;transform:scale(.86);transition:transform 420ms cubic-bezier(.2,1.4,.4,1)}
    #g-title.on b{transform:scale(1)}
    #g-title span{font:700 34px/1.3 system-ui,sans-serif;color:#f4b400;letter-spacing:.04em;text-transform:uppercase}
    #g-title i{display:block;height:6px;width:0;margin:6px auto 0;background:#f4b400;border-radius:3px;transition:width 700ms cubic-bezier(.2,.9,.3,1)}
    #g-title.on i{width:260px}`;
  document.addEventListener('DOMContentLoaded', () => {
    document.head.append(style);
    document.body.insertAdjacentHTML('beforeend',
      '<svg id="g-cursor" viewBox="0 0 26 26"><path d="M3 2l17 9-7 2-3 7z" fill="#fff" stroke="#07131e" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
      '<div id="g-spot"></div><div id="g-cap"></div><div id="g-prog"></div><div id="g-title"><span></span><b></b><i></i></div>');
    const cur = document.getElementById('g-cursor');
    addEventListener('mousemove', (e) => { cur.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div'); r.className = 'g-ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.body.append(r); setTimeout(() => r.remove(), 560);
    }, true);
    const $ = (id) => document.getElementById(id);
    window.__cap = (t) => { const c = $('g-cap'); if (!t) { c.classList.remove('on'); return; } c.textContent = t; c.classList.add('on'); };
    window.__title = (a, b) => { const t = $('g-title'); if (!a) { t.classList.remove('on'); return; }
      t.querySelector('b').textContent = a; t.querySelector('span').textContent = b ?? ''; t.classList.add('on'); };
    window.__spot = (r) => { const s = $('g-spot'); if (!r) { s.classList.remove('on'); return; }
      const pad = 10; Object.assign(s.style, { left: r.x - pad + 'px', top: r.y - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' }); s.classList.add('on'); };
    window.__prog = (f) => { $('g-prog').style.width = Math.round(f * 100) + '%'; };
  });
};

export function makeKit(page, startedAt, total = 1) {
  const cues = [];
  const at = () => Date.now() - startedAt;
  const cue = (sound, gain = 1) => cues.push({ t: at(), sound, gain });
  let n = 0;            // rotates the variant of a sound so repeats do not sound the same
  let pos = { x: 720, y: 450 };
  let step = 0;
  const frame = () => page.waitForTimeout(16);
  const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
  const kit = {
    cues,
    cue,
    shots: 0,
    wait: (ms) => page.waitForTimeout(ms),
    /** Progress along the top edge: call once per beat. */
    async beat() { step += 1; await page.evaluate((f) => window.__prog?.(f), Math.min(1, step / total)); },
    /** A short caption (aim for 2 to 6 words). It pops in with a tick. */
    async say(text, ms = 1500) {
      cue('tap_0' + (3 + (n++ % 2)), 0.5);
      await page.evaluate((t) => window.__cap?.(t), text);
      await page.waitForTimeout(ms);
      if (process.env.UI_VIDEO_SHOTS) await page.screenshot({ path: process.env.UI_VIDEO_SHOTS + '/shot-' + String(++kit.shots).padStart(2, '0') + '.png' });
    },
    async hush(ms = 120) { await page.evaluate(() => window.__cap?.('')); await page.waitForTimeout(ms); },
    /** A full-screen title card between parts. */
    async chapter(title, sub = '', ms = 1300) {
      await page.evaluate(() => window.__cap?.(''));
      cue('transition_up');
      await page.evaluate(([a, b]) => window.__title?.(a, b), [title, sub]);
      await page.waitForTimeout(ms);
      await page.evaluate(() => window.__title?.(''));
      await page.waitForTimeout(250);
    },
    /** Dims everything but the element and rings it in gold. The whoosh plays as the ring lands. */
    async spot(locator, ms = 900) {
      const box = await locator.boundingBox();
      if (!box) throw new Error('nothing to spotlight');
      cue('swipe_0' + (1 + (n++ % 5)), 0.55);
      await page.evaluate((r) => window.__spot?.(r), box);
      await page.waitForTimeout(ms);
    },
    /** Spotlights the nth match of a selector if it is on screen; false when it is not. */
    async spotSel(sel, i = 0, ms = 700) {
      const loc = page.locator(sel).nth(i);
      if (!(await loc.isVisible().catch(() => false))) return false;
      await loc.scrollIntoViewIfNeeded().catch(() => {});
      const box = await loc.boundingBox();
      const vp = page.viewportSize();
      if (!box || !vp) return false;
      const x = Math.max(box.x, 8), y = Math.max(box.y, 8);
      const r = { x, y, width: Math.min(box.x + box.width, vp.width - 8) - x, height: Math.min(box.y + box.height, vp.height - 80) - y };
      cue('swipe_0' + (1 + (n++ % 5)), 0.55);
      await page.evaluate((b) => window.__spot?.(b), r);
      await page.waitForTimeout(ms);
      return true;
    },
    /** Goes to a page the way a member does: the rail link when it is there, otherwise in-app navigation. */
    async visit(href) {
      const link = page.locator('.sidebar a[href="' + href + '"]').first();
      if (await link.isVisible().catch(() => false)) { await kit.press(link, { sound: 'select', page: true, after: 700 }); return; }
      cue('select', 0.7);
      await page.evaluate((h) => { history.pushState({}, '', h); dispatchEvent(new PopStateEvent('popstate')); }, href);
      await page.waitForTimeout(90); cue('transition_down', 0.5);
      await page.waitForTimeout(800);
    },
    async unspot(ms = 160) { await page.evaluate(() => window.__spot?.(null)); await page.waitForTimeout(ms); },
    /** Glides the cursor to the element in about 0.4 s, with a whoosh that lasts as long as the move. */
    async glide(locator, ms = 420) {
      const box = await locator.boundingBox();
      if (!box) throw new Error('nothing to move to');
      const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const from = pos;
      cue('swipe_0' + (1 + (n++ % 5)), 0.35);
      const frames = Math.max(6, Math.round(ms / 16));
      for (let i = 1; i <= frames; i++) {
        const p = ease(i / frames);
        await page.mouse.move(from.x + (to.x - from.x) * p, from.y + (to.y - from.y) * p);
        await frame();
      }
      pos = to;
    },
    /** Moves to the element, presses it, and plays the click on the same beat. */
    async press(locator, { sound = 'tap_01', after = 450, page: goes = false } = {}) {
      await kit.glide(locator);
      cue(sound);
      await locator.click();
      if (goes) { await page.waitForTimeout(90); cue('transition_down', 0.5); }
      await page.waitForTimeout(after);
    },
    async point(locator, ms = 500) { await kit.glide(locator); await page.waitForTimeout(ms); },
    /** Types into a field, a key sound on every other letter. */
    async type(locator, text, { delay = 55 } = {}) {
      await kit.press(locator, { sound: 'select', after: 150 });
      let i = 0;
      for (const ch of text) {
        if (ch !== ' ' && i++ % 2 === 0) cue('type_0' + (1 + (n++ % 5)), 0.7);
        await page.keyboard.type(ch, { delay });
      }
      await page.waitForTimeout(250);
    },
    success() { cue('celebration', 0.9); }
  };
  return kit;
}
