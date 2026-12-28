/* Every place a book can be: the rangoli, the map, and the shapes of the inner pages (forms.js), as plain numbers ready
   for the graphics card. Runs on its own thread (shaper.js), and gives the same answer every time. */
import { FORMS, TALE } from './forms.js';
import { N, MAP, CITY, at } from './place.js';
import INDIA from 'built:india'; // the outline as rows of [from, to], worked out by build.mjs from india.js
const INNER = 10.6, TAU = Math.PI * 2;
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ---- where every book lies in the rangoli ---- */
function rangoli() {
  const L = [], put = (r, t, y, yaw, tilt, roll, col, mot, s = 1) => { if (L.length < N) L.push([Math.cos(t) * r, y, Math.sin(t) * r, yaw, tilt, roll, col, mot, s, r]); };
  const flat = (r, n, col, mot, o = {}) => { for (let i = 0; i < n; i++) { const t = (i + (o.off || 0)) / n * TAU, rr = r + (o.wave ? Math.abs(Math.cos(t * o.wave / 2)) * o.amp : 0), c = typeof col === 'function' ? col(i, t) : col; for (let k = 0; k < (o.up || 1); k++) put(rr, t, k * .265, -t + Math.PI / 2 + (o.turn || 0) + (k ? (rnd() - .5) * .5 : 0), 0, 0, c, mot, o.s || 1); } };
  // books leaning on one another all the way round, like a hand of cards
  const fan = (r, n, col, mot, o = {}) => { for (let i = 0; i < n; i++) { const t = i / n * TAU, c = typeof col === 'function' ? col(i, t) : col; put(r + (o.wave ? Math.abs(Math.cos(t * o.wave / 2)) * o.amp : 0), t, .36, -t + Math.PI / 2, 0, .78, c, mot, o.s || 1); } };
  const n = (r, gap) => Math.floor(TAU * r / gap / 8) * 8;
  let r = INNER; fan(r, n(r, .42), 0, 0); r += 1.75; flat(r, n(r, 1.12), 2, 2); r += 1.75; flat(r, n(r, 1.5), i => i % 2 ? 1 : 3, 1, { turn: Math.PI / 2 }); r += 1.5; fan(r, n(r, .42), 1, 3); r += 1.9;
  flat(r, 48, 3, 1, { up: 5 }); flat(r, 48, 0, 0, { off: .5, up: 2 }); r += 1.9; fan(r, n(r, .44), 4, 0);
  // Outer half: broad scalloped bands, three rings to a colour, closing in the rays of the sun in the logo.
  const P = 24, RAYS = P * 171, band = [[1, 1], [2, 2], [3, 1], [1, 0], [0, 3], [4, 3], [2, 0]]; let k = 0;
  while (L.length < N - RAYS - 700) { r += 1.66; const w = { wave: P, amp: 1.2 + Math.min(2.4, k * .16) }, [col, mot] = band[(k / 3 | 0) % band.length], rr = r + w.amp * .64;
    if (k % 3 === 1) fan(r, n(rr, .56), col, mot, w); else flat(r, n(rr, 1.09), col, mot, { ...w, up: k % 3 === 2 && k % 2 ? 2 : 1 }); k++; }
  r += 5; const rays = Math.ceil((N - L.length) / P); for (let j = 0, row = 0, left = 0, wide = 0; j < rays; j++) { if (!left) { wide = left = Math.max(1, 18 - row); row++; } const o = (wide - left) - (wide - 1) / 2; left--;
    for (let i = 0; i < P; i++) { const t = (i + .5) / P * TAU, R = r + row * 1.46, x = Math.cos(t) * R - Math.sin(t) * o * 1.08, z = Math.sin(t) * R + Math.cos(t) * o * 1.08, edge = Math.abs(o) > (wide - 1) / 2 - 1.1; if (L.length < N) L.push([x, 0, z, -t + Math.PI / 2, 0, 0, edge ? 1 : i % 2 ? 3 : 0, edge ? 1 : 0, 1, R]); } }
  L.edge = Math.max(...L.map(b => b[9]));
  return L;
}

/* ---- and where it lies on the map: heaped across the country, with a tower at each city ---- */
function india() {
  const L = [], C = CITY.map(q => at(...q)), inside = (X, Z) => { const x = X / MAP + 262, row = INDIA[Math.floor(Z / MAP + 318)]; if (!row) return false; for (let i = 0; i < row.length; i += 2) if (x >= row[i] && x < row[i + 1]) return true; return false; };
  C.forEach(([X, Z]) => { for (let k = 0; k < 160; k++) { const a = k * .52, y = Math.floor(k / 4) * .42; L.push([X + Math.cos(a) * 1.5, y, Z + Math.sin(a) * 1.5, -a + Math.PI / 2, 0, 0, 0, 1.55]); } });
  const tone = [3, 1, 1, 0, 2, 2, 3, 4, 4, 0, 1, 2]; let lay = 0;
  while (L.length < N && lay < 9) { C.forEach(([X, Z], q) => { for (let i = 2; i < 110; i++) { if (lay && (i % 3 !== 1) && lay < 3) continue; const r = 1.2 + i * 1.62, m = Math.floor(TAU * r / 1.12); for (let k = 0; k < m; k++) { const t = k / m * TAU, x = X + Math.cos(t) * r, z = Z + Math.sin(t) * r; if (L.length >= N) return; if (!inside(x, z)) continue; if (C.some(([a, b], w) => w !== q && Math.hypot(a - x, b - z) < r)) continue; L.push([x, lay * .265, z, -t + Math.PI / 2 + (rnd() - .5) * .07, 0, 0, tone[i % 12], 1]); } } }); lay++; }
  while (L.length < N) { const s = L[480 + Math.floor(rnd() * 6000)]; L.push([s[0], s[1] + .8, s[2], rnd() * 6, 0, 0, 0, 1]); }
  return L;
}


const A = rangoli(), byAngle = v => v.map((q, i) => [i, Math.atan2(q[2], q[0])]).sort((p, q) => p[1] - q[1]).map(p => p[0]);
/* The outermost books travel furthest, so each keeps to its own part of the sky on the way to the map. */
function base() {
  const B = india(), ord = byAngle(B), to = []; byAngle(A).forEach((i, k) => to[i] = B[ord[k]]);
  const a0 = new Float32Array(N * 4), a1 = a0.slice(), aT = a0.slice(), aM = a0.slice();
  A.forEach((a, i) => { const b = to[i], z = rnd(); a0.set([a[0], a[1], a[2], a[3]], i * 4); a1.set([b[0], b[1], b[2], b[3]], i * 4); aT.set([a[4], a[5], b[4], b[5]], i * 4); aM.set([a[7] * 5 + a[6] + 20 * ((i % 4) * 5 + b[6]), b[7], z, Math.min(1, a[9] / A.edge * .7 + z * .3)], i * 4); });
  return { a0, a1, aT, aM, edge: A.edge, near: A.findIndex(a => a[9] > 40) };
}
/* One shape: eight numbers a book. small = how many books it uses when it is not all of them, top = its height. */
function shape(k) {
  const L = FORMS[k](N).slice(0, N), M = L.length, small = M < 2000 || TALE.includes(k) && M < N, n = small ? M : N, to = new Float32Array(N * 8); while (L.length < N) { const q = L[Math.floor(rnd() * M)]; L.push([q[0], q[1], q[2], 0, 0, 0, 0, 0]); }
  const x = byAngle(A.slice(0, n)), y = byAngle(L.slice(0, n)); x.forEach((i, j) => to.set(L[y[j]], i * 8)); for (let i = n; i < N; i++) to.set(L[i], i * 8);
  let top = 0; for (const q of L) top = Math.max(top, q[1]); return { to, small: small ? M : 0, top, count: M };
}
export const job = k => k ? shape(k) : base();
