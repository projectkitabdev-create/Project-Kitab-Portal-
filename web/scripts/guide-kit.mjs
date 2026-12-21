// Helpers for the guide videos (UI_VIDEO=<dir> UI_ONLY=guide-... npm run check:ui).
// Records the portal with made-up data, draws a cursor and captions into the page, and logs a cue
// (sound name + time) for every click, key and title card. scripts/guide-mix.mjs lays the sounds on
// the recording afterwards. No real member data is ever on screen.

// Runs in the page before it loads: cursor, click ripple, caption bar and title card.
export const GUIDE_INIT = () => {
  const style = document.createElement('style');
  style.textContent = `
    #g-cursor{position:fixed;left:0;top:0;width:26px;height:26px;margin:-4px 0 0 -4px;z-index:2147483647;pointer-events:none;
      transition:transform 60ms linear;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}
    .g-ripple{position:fixed;z-index:2147483646;pointer-events:none;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;
      border:3px solid #f4b400;animation:g-ripple 520ms ease-out forwards}
    @keyframes g-ripple{to{transform:scale(4.2);opacity:0}}
    #g-cap{position:fixed;left:50%;bottom:34px;transform:translate(-50%,16px);z-index:2147483645;max-width:min(980px,86vw);
      padding:16px 28px;border-radius:16px;background:rgba(7,19,30,.92);color:#fff;font:600 30px/1.3 system-ui,sans-serif;
      text-align:center;opacity:0;transition:opacity 260ms ease-out,transform 260ms ease-out;pointer-events:none;
      border:1px solid rgba(244,180,0,.55)}
    #g-cap.on{opacity:1;transform:translate(-50%,0)}
    #g-title{position:fixed;inset:0;z-index:2147483644;display:grid;place-content:center;gap:14px;text-align:center;
      background:radial-gradient(circle at 50% 40%,#12304a,#07131e);color:#fff;opacity:0;pointer-events:none;
      transition:opacity 380ms ease-out;font-family:system-ui,sans-serif}
    #g-title.on{opacity:1}
    #g-title b{font:800 64px/1.1 system-ui,sans-serif;letter-spacing:-.01em}
    #g-title span{font:500 30px/1.3 system-ui,sans-serif;color:#f4b400}`;
  document.addEventListener('DOMContentLoaded', () => {
    document.head.append(style);
    document.body.insertAdjacentHTML('beforeend',
      '<svg id="g-cursor" viewBox="0 0 26 26"><path d="M3 2l17 9-7 2-3 7z" fill="#fff" stroke="#07131e" stroke-width="1.6" stroke-linejoin="round"/></svg>' +
      '<div id="g-cap" role="presentation"></div><div id="g-title"><b></b><span></span></div>');
    const cur = document.getElementById('g-cursor');
    addEventListener('mousemove', (e) => { cur.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div'); r.className = 'g-ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.body.append(r); setTimeout(() => r.remove(), 600);
    }, true);
    window.__cap = (t) => { const c = document.getElementById('g-cap'); if (!t) { c.classList.remove('on'); return; } c.textContent = t; c.classList.add('on'); };
    window.__title = (a, b) => { const t = document.getElementById('g-title'); if (!a) { t.classList.remove('on'); return; }
      t.querySelector('b').textContent = a; t.querySelector('span').textContent = b ?? ''; t.classList.add('on'); };
  });
};

export function makeKit(page, startedAt) {
  const cues = [];
  const at = () => Date.now() - startedAt;
  const cue = (sound, gain = 1) => cues.push({ t: at(), sound, gain });
  let typed = 0;
  const kit = {
    cues,
    cue,
    shots: 0,
    wait: (ms) => page.waitForTimeout(ms),
    /** A caption on the bottom of the screen for `ms`, then it fades. */
    async say(text, ms = 2600) {
      await page.evaluate((t) => window.__cap?.(t), text);
      await page.waitForTimeout(ms);
      if (process.env.UI_VIDEO_SHOTS) await page.screenshot({ path: process.env.UI_VIDEO_SHOTS + '/shot-' + String(++kit.shots).padStart(2, '0') + '.png' });
    },
    async hush(ms = 300) { await page.evaluate(() => window.__cap?.('')); await page.waitForTimeout(ms); },
    /** A full-screen title card between parts. */
    async chapter(title, sub = '', ms = 2200) {
      await page.evaluate(([a, b]) => window.__cap?.('') ?? 0, [title, sub]);
      cue('transition_up');
      await page.evaluate(([a, b]) => window.__title?.(a, b), [title, sub]);
      await page.waitForTimeout(ms);
      await page.evaluate(() => window.__title?.(''));
      await page.waitForTimeout(450);
    },
    /** Moves the cursor to the element smoothly, then presses it. */
    async press(locator, { sound = 'tap_01', after = 700 } = {}) {
      const box = await locator.boundingBox();
      if (!box) throw new Error('nothing to press');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 28 });
      await page.waitForTimeout(160);
      cue(sound);
      await locator.click();
      await page.waitForTimeout(after);
    },
    /** Moves the cursor over something without pressing, to point at it. */
    async point(locator, ms = 900) {
      const box = await locator.boundingBox();
      if (!box) return;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
      await page.waitForTimeout(ms);
    },
    /** Types into a field one key at a time, with a key sound. */
    async type(locator, text, { delay = 75 } = {}) {
      await kit.press(locator, { sound: 'select', after: 250 });
      for (const ch of text) {
        if (ch !== ' ' && typed++ % 2 === 0) cue(`type_0${1 + (typed % 5)}`, 0.7);
        await page.keyboard.type(ch, { delay });
      }
      await page.waitForTimeout(400);
    },
    success() { cue('celebration', 0.9); },
    swipe() { cue('swipe_0' + (1 + (typed++ % 5))); }
  };
  return kit;
}
