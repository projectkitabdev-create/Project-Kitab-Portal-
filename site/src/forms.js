// What the same books build on the inner pages. Each shape counts out something true about its page.
// One entry per book: [x, y, z, yaw, tilt, roll, colour, size]. Colours: 0 marigold, 1 rani, 2 peacock, 3 ivory, 4 navy.
const TAU = Math.PI * 2, UP = -Math.PI / 2;
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// books stacked along a curve in the x-y plane, each lying square across it with its spine to the front
const along = (L, pts, z, col, s = 1, step = .27) => { let left = 0; for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], d = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0); for (; left < d; left += step * s) L.push([x0 + (x1 - x0) * left / d, y0 + (y1 - y0) * left / d, z, Math.PI / 2, Math.PI / 2 - a, 0, typeof col === 'function' ? col(L.length) : col, s]); left -= d; } };

/* The Kitab Cup: a trophy laid like brickwork, standing on the centre spot of a pitch. Uses every book. */
function cup(N) {
  const L = [], prof = [[0, 8.6], [2.6, 8.6], [2.7, 7], [4.6, 7], [4.7, 5], [6, 3], [9, 2], [11, 2], [11.8, 3.3], [13, 3.3], [13.8, 2.1], [15.5, 2.6], [18, 5.4], [21, 7.6], [25, 8.9], [33, 9.5], [35.6, 10.4]];
  const rad = y => { let i = 1; while (i < prof.length - 1 && prof[i][0] < y) i++; const [a, b] = prof[i - 1], [c, d] = prof[i]; return b + (d - b) * Math.min(1, (y - a) / (c - a)); };
  for (let k = 0, y = 0; y < 35.6; k++, y = k * .27) { const r = rad(y), n = Math.max(6, Math.floor(TAU * r / 1.42)), c = y < 2.6 ? 4 : y < 4.7 ? 1 : (y > 24.6 && y < 25.4) || (y > 30.6 && y < 31.4) ? 3 : y > 25.4 && y < 30.6 ? 1 : 0; for (let i = 0; i < n; i++) { const t = (i + (k % 2) / 2) / n * TAU; L.push([Math.cos(t) * r, y, Math.sin(t) * r, Math.PI - t, 0, 0, c, 1]); } }
  for (const m of [-1, 1]) { const c = []; for (let i = 0; i <= 40; i++) { const t = i / 40, a = Math.PI * (.5 - t); c.push([m * (8.6 + Math.pow(Math.cos(a), .7) * 7.4 - t * 1.6), 24.4 + Math.sin(a) * 7.4]); } for (const z of [-.75, .75]) along(L, c, z, 0, 1.12); }
  const PW = 122, PH = 78, cells = []; for (let r = 0, z = -PH / 2; z <= PH / 2; r++, z += 1.44) for (let x = -PW / 2; x <= PW / 2; x += 1.08) { const d = Math.hypot(x, z); if (d < 9.4) continue; const ax = PW / 2 - Math.abs(x), az = Math.abs(z), near = (v, w = .76) => Math.abs(v) < w;
    const line = near(d - 17, .8) || (near(x, .6)) || ax < 1.1 || PH / 2 - az < 1.1 || (near(ax - 19) && az < 22) || (near(az - 22, .8) && ax < 19) || (near(ax - 7) && az < 11) || (near(az - 11, .8) && ax < 7); cells.push([x, 0, z, 0, 0, 0, line ? 3 : 2, 1, Math.max(Math.abs(x) / PW, az / PH)]); }
  for (const c of cells) if (L.length < N) L.push(c.slice(0, 8));
  for (let i = 0; L.length < N; i++) { const c = cells[(i * 7919) % cells.length]; if (c[6] !== 3) L.push([c[0], .265, c[2], 0, 0, 0, 2, 1]); else { cells[(i * 7919) % cells.length] = cells[1]; } if (i > 9e4) break; }
  return L;
}
/* Har Haath Mein Kitab: 25 towers, thirty layers of two, for 25 organisations and 1,500 books. */
function drive() {
  const L = [], spots = [[0, 0]], tone = [[0, 3], [1, 0], [2, 3], [3, 1], [4, 0]]; for (const [n, r, o] of [[8, 10.5, 0], [16, 21, .5]]) for (let i = 0; i < n; i++) { const t = (i + o) / n * TAU; spots.push([Math.cos(t) * r, Math.sin(t) * r]); }
  spots.forEach(([x, z], q) => { const [c, e] = tone[q ? (q - 1 < 8 ? (q - 1) % 4 + 1 : (q - 9) % 4) : 0], dir = q % 2 ? 1 : -1; for (let k = 0; k < 30; k++) for (const m of [-1, 1]) { const a = q + dir * k * .045 + (k % 2) * Math.PI / 2, o = m * .52 * 2.5; L.push([x + Math.cos(a) * o + (rnd() - .5) * .14, k * .262 * 2.5, z - Math.sin(a) * o + (rnd() - .5) * .14, a + (m > 0 ? Math.PI : 0) + (rnd() - .5) * .05, 0, 0, k % 6 > 4 ? e : c, 2.5]); } });
  return L;
}
/* NSIDS: an auditorium in twenty blocks of seats, one for each school, facing the stage. */
function hall() {
  const L = [], B = 20, SPAN = Math.PI * 1.16, tone = [1, 0, 2, 3]; for (let j = 0; j < 15; j++) { const r = 17 + j * 2.35, y = j * .8; for (let b = 0; b < B; b++) { const w = SPAN / B, seats = Math.floor((r * w - 1.1) / 1.3); for (let i = 0; i < seats; i++) { const t = Math.PI / 2 - SPAN / 2 + b * w + w / 2 + (i - (seats - 1) / 2) * 1.3 / r - Math.PI, c = Math.cos(t), s = Math.sin(t), yaw = Math.PI / 2 - t, col = tone[b % 4];
    for (let k = 0; k < 3; k++) L.push([c * r, y - .53 + k * .265 + .53, s * r, yaw, 0, 0, k === 2 ? col : 4, 1.12]); L.push([c * (r + .74), y + 1.45, s * (r + .74), yaw, UP + .2, 0, col, 1.12]); } } }
  for (let r = 1; r < 9; r += 1.45) { const n = Math.floor(TAU * r / 1.12); for (let i = 0; i < n; i++) { const t = i / n * TAU; for (let k = 0; k < 3; k++) L.push([Math.cos(t) * r, k * .265, Math.sin(t) * r, Math.PI / 2 - t, 0, 0, r > 7 ? 0 : 3, 1]); } }
  for (let i = 0; i < 11; i++) for (let k = 0; k < 7; k++) L.push([(i - 5) * 1.06, .8 + k * .265, .6, 0, 0, 0, 1, 1]); for (let i = 0; i < 5; i++) L.push([(i - 2) * 2.2, 1.9, 3.2, Math.PI, UP + .16, 0, 0, 1.5]);
  return L;
}
/* Summer Program: two blooms of a hundred, for two places and two hundred children. */
function bloom() {
  const L = []; [[-12.4, 3, [0, 0, 1, 1, 1]], [12.4, -3, [3, 0, 0, 2, 2]]].forEach(([X, Z, tone], q) => { for (let i = 0; i < 100; i++) { const f = Math.sqrt((i + .6) / 100), t = i * 2.39996 * (q ? -1 : 1), r = .3 + f * 10.4, s = 1.35 + f * 1.5, lean = 1.25 - f * .95; L.push([X + Math.cos(t) * r, Math.sin(lean) * .68 * s + (1 - f) * 1.6, Z + Math.sin(t) * r, Math.PI / 2 - t, -lean, 0, tone[Math.min(4, Math.floor(f * 5))], s]); } });
  return L;
}
/* Donate: fourteen doorways, one behind another. */
export const GAP = 10, DOORS = 13;
function doors(N) {
  const L = [], curve = grow => { const a = 7.4 + grow, h = 10, e = grow ? a : a - 1.5, p = [[-e, 0], [-e, h]]; for (let i = 1; i < 72; i++) { const t = i / 72, th = Math.PI * (1 - t), cusp = grow ? 0 : (1 - Math.abs(Math.sin(t * Math.PI * 5))) * 1.5, R = a - cusp; p.push([Math.cos(th) * R, h + Math.sin(th) * R * 1.12 + Math.pow(1 - Math.abs(Math.cos(th)), 5) * 1.5]); } p.push([e, h], [e, 0]); return p; };
  const tone = [[0, 1], [1, 3], [2, 0], [3, 1], [4, 0]]; for (let i = 0; i < DOORS; i++) { const z = -i * GAP, [c, e] = tone[i % 5]; along(L, curve(0), z, e, 1.2); along(L, curve(1.6), z + .3, c, 1.2); along(L, curve(1.6), z - .9, c, 1.2); along(L, curve(3.2), z - .3, c === 0 ? 4 : 0, 1.2); }
  for (let z = 12; z > -DOORS * GAP - 14; z -= 1.44) for (let x = -5; x <= 5; x++) if (L.length < N) L.push([x * 1.08, 0, z, 0, 0, 0, Math.abs(x) === 5 ? 0 : Math.abs(x) === 4 ? 3 : 1, 1]);
  return L;
}
/* Who we are: the question it all started with, standing in a rangoli. */
function ask() {
  const L = [], c = [], R = 8.2, Y = 24.5; for (let a = 196; a >= -52; a -= 4) c.push([Math.cos(a * Math.PI / 180) * R, Y + Math.sin(a * Math.PI / 180) * R]);
  const [ex, ey] = c[c.length - 1]; for (let i = 1; i <= 24; i++) { const t = i / 24, u = 1 - t; c.push([u * u * ex + 2 * u * t * .1 + t * t * 0, u * u * ey + 2 * u * t * (ey - 3.4) + t * t * 8.6]); }
  const lane = o => c.map(([x, y], i) => { const [p, q] = [c[Math.max(0, i - 1)], c[Math.min(c.length - 1, i + 1)]], d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [x - (q[1] - p[1]) / d * o, y + (q[0] - p[0]) / d * o]; });
  for (const [o, col] of [[-1.95, 0], [0, 1], [1.95, 0]]) for (const z of [-.75, .75]) along(L, lane(o), z, col, 1.42);
  for (let k = 0; k < 17; k++) for (let q = 0; q < 2; q++) { const rr = q ? 2.5 : 1.1, n = q ? 11 : 4; for (let i = 0; i < n; i++) { const t = (i + (k % 2) / 2) / n * TAU; L.push([Math.cos(t) * rr, k * .27, Math.sin(t) * rr, Math.PI - t, 0, 0, k > 13 || k < 3 ? 0 : 1, 1]); } }
  const tone = [3, 2, 2, 4, 0, 1, 1, 3, 2, 4, 4, 0]; for (let k = 0, r0 = 5.4; r0 < 44; k++, r0 += 1.5) { const n = Math.floor(TAU * r0 / 1.12); for (let i = 0; i < n; i++) { const t = i / n * TAU; L.push([Math.cos(t) * (r0 + Math.abs(Math.cos(t * 8)) * Math.min(2, k * .16)), 0, Math.sin(t) * (r0 + Math.abs(Math.cos(t * 8)) * Math.min(2, k * .16)), Math.PI / 2 - t, 0, 0, tone[k % 12], 1]); } }
  return L;
}
/* Get involved: 1,600 books standing in a circle, for 1,600 young people, facing an open place in the middle. */
function ring() {
  const L = [], tone = [0, 1, 3, 2, 0, 1, 4, 2, 3]; for (let j = 0; L.length < 1600; j++) { const r = 8.4 + j * 2.05, n = Math.min(1600 - L.length, Math.floor(TAU * r / 1.62)); for (let i = 0; i < n; i++) { const t = (i + (j % 2) / 2) / n * TAU; L.push([Math.cos(t) * r, .72, Math.sin(t) * r, Math.PI / 2 - t, UP + .13 + (rnd() - .5) * .1, 0, tone[j % 9], 1.22]); } }
  return L;
}
/* Gallery: a round room with book walls. The photographs hang between the bands (scene.js). */
export const ROOM = { r: 17, n: 14, w: 5.7, h: 7.12, y: 8.1 };
function room() {
  const L = [], C = 54, n = Math.floor(TAU * ROOM.r / 1.42); for (let k = 0; k < C; k++) { const col = k < 3 || k > 50 ? 0 : k < 11 ? 1 : k < 13 || (k > 46 && k < 49) ? 3 : k > 48 ? 1 : 2; for (let i = 0; i < n; i++) { const t = (i + (k % 2) / 2) / n * TAU; L.push([Math.cos(t) * ROOM.r, k * .27, Math.sin(t) * ROOM.r, -t, 0, 0, col, 1]); } }
  const tone = [1, 0, 3, 2, 1, 0, 1, 3, 2, 0]; for (let k = 0, r = 1.6; r < ROOM.r - 1; k++, r += 1.46) { const m = Math.floor(TAU * r / 1.1); for (let i = 0; i < m; i++) { const t = i / m * TAU; L.push([Math.cos(t) * r, 0, Math.sin(t) * r, Math.PI / 2 - t, 0, 0, tone[k % 10], 1]); } }
  return L;
}
/* ---- Our record, on the homepage: each figure built from the number it names ---- */
// Lays a book with its cover facing n and its length along the slope of the surface. The shader turns Y, then X, then Z.
const face = (L, p, n, col, s, spin = 0) => { const q = Math.hypot(...n) || 1; n = n.map(v => v / q); let z = Math.abs(n[1]) > .98 ? [0, 0, 1] : [0, -1, 0]; const d = z[0] * n[0] + z[1] * n[1] + z[2] * n[2]; z = z.map((v, i) => v - n[i] * d); const m = Math.hypot(...z); z = z.map(v => v / m);
  let x = [n[1] * z[2] - n[2] * z[1], n[2] * z[0] - n[0] * z[2], n[0] * z[1] - n[1] * z[0]]; if (spin) { const c = Math.cos(spin), t = Math.sin(spin), a = x.map((v, i) => v * c + z[i] * t); z = z.map((v, i) => v * c - x[i] * t); x = a; }
  L.push([p[0], p[1], p[2], Math.atan2(z[0], z[2]), Math.asin(Math.max(-1, Math.min(1, -z[1]))), Math.atan2(x[1], n[1]), col, s]); };
/* 1,600 young people: 1,600 books on their feet, facing you, in the spiral a sunflower uses. */
function crowd() { const L = [], tone = [0, 1, 3, 2, 0, 4, 3, 1]; for (let i = 0; i < 1600; i++) { const r = 1.06 * Math.sqrt(i + .5), t = i * 2.39996; L.push([Math.cos(t) * r, .72, Math.sin(t) * r * .92, Math.PI + (rnd() - .5) * .3, UP + .13 + (rnd() - .5) * .1, 0, tone[i % 8], 1.22]); } return L; }
/* 50 schools: fifty small schoolhouses, ten by five. */
function schools() {
  const L = [], w = 1.45, look = [[3, 1], [0, 4], [2, 1], [3, 0], [1, 4]]; for (let q = 0; q < 50; q++) { const X = (q % 10 - 4.5) * 7.3 + (q / 10 | 0) % 2 * 1.6 - .8, Z = ((q / 10 | 0) - 2) * 10.4, [c, e] = look[(q * 3 + (q / 10 | 0)) % 5];
    for (let k = 0; k < 11; k++) for (let i = -1; i <= 1; i++) for (const m of [-1, 1]) { const door = m > 0 && !i && k < 7; L.push([X + i * 1.09 * w, k * .27 * w, Z + m * .7 * w - (door ? .5 : 0), m > 0 ? 0 : Math.PI, 0, 0, door ? 4 : c, w]); }
    const y = 11 * .27 * w, a = .66; for (const m of [-1, 1]) for (const i of [-1, 1]) L.push([X + i * 1.3, y + .8, Z + m * 1.22, 0, m * a, 0, e, 2.58]); } return L;
}
/* 5,000 pieces of stationery: a pencil and the line it is drawing. */
function pencil() {
  const L = [], line = 520, tip = [-19, .5, 9], ax = [.6, .72, -.35], q = Math.hypot(...ax), A = ax.map(v => v / q), sx = [A[1], -A[0], 0], sq = Math.hypot(...sx), Sx = sx.map(v => v / sq), Sy = [A[1] * Sx[2] - A[2] * Sx[1], A[2] * Sx[0] - A[0] * Sx[2], A[0] * Sx[1] - A[1] * Sx[0]], R = 5.1;
  // the line: loops of a hand learning to write, ending under the point
  for (let i = 0; i < line; i++) { const t = i / line, k = t * TAU * 5.5, x = 34 - t * 53 + Math.sin(k) * 3.6, z = 20 - t * 11 - Math.cos(k) * 4.2 * (1 - t * .55) + 1.9 * t, dx = -53 + Math.cos(k) * 3.6 * 5.5 * TAU, dz = -9 + Math.sin(k) * 4.2 * 5.5 * TAU; L.push([x, (i % 2) * .02, z, Math.atan2(dx, dz), 0, 0, 3, .95]); }
  const ring = (u, r, col) => { const n = Math.max(3, Math.round(TAU * r / 1.4)); for (let i = 0; i < n && L.length < 5000; i++) { const t = (i + (Math.round(u / .27) % 2) / 2) / n * TAU, c = Math.cos(t), d = Math.sin(t), out = Sx.map((v, j) => v * c + Sy[j] * d), p = tip.map((v, j) => v + A[j] * u + out[j] * r);
    // brick laid round the barrel: up is the pencil's own axis
    const Y = A, X = out.map(v => -v), Zz = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]]; L.push([p[0], p[1], p[2], Math.atan2(Zz[0], Zz[2]), Math.asin(Math.max(-1, Math.min(1, -Zz[1]))), Math.atan2(X[1], Y[1]), typeof col === 'function' ? col(i, n) : col, 1]); } };
  const cone = 14, rows = []; for (let u = .3; rows.length < 400; u += .27) rows.push(u); let left = 5000 - line; const cnt = r => Math.max(3, Math.round(TAU * r / 1.4)); let end = 0; for (const u of rows) { const r = u < cone ? .5 + (R - .5) * u / cone : R; left -= cnt(r); if (left < 0) break; end = u; }
  for (const u of rows) { if (u > end + .3) break; const r = u < cone ? .5 + (R - .5) * u / cone : R; ring(u, r, u < 4.4 ? 4 : u < cone ? 3 : u > end - 6 ? 1 : u > end - 9.4 ? (Math.round((end - u) / .27) % 5 < 2 ? 4 : 2) : (i, n) => i % 8 < 1 ? 1 : 0); }
  while (L.length < 5000) { const p = L[L.length - 24]; L.push([...p]); } return L;
}
/* ₹15 lakh: fifteen equal stacks of coins, one for each lakh. */
function coins() {
  const L = [], G = 8.6; let q = 0; for (let row = 0; row < 5; row++) for (let i = 0; i <= row; i++, q++) { const X = (i - row / 2) * G, Z = (2.67 - row) * -G * .87, H = 44; for (let k = 0; k < H; k++) { const coin = k / 4 | 0, a0 = coin * 1.7 + q, ox = Math.sin(coin * 2.3 + q) * .22, oz = Math.cos(coin * 1.9 + q) * .22, rim = k % 4 === 3; for (let j = 0; j < 12; j++) { const t = a0 + j / 12 * TAU; L.push([X + ox + Math.cos(t) * 2.5, k * .268, Z + oz + Math.sin(t) * 2.5, Math.PI - t, 0, 0, rim && k < H - 1 ? 3 : 0, 1.06]); } if (k > H - 5) for (let j = 0; j < 4; j++) { const t = a0 + j / 4 * TAU; L.push([X + ox + Math.cos(t) * .95, k * .268, Z + oz + Math.sin(t) * .95, Math.PI / 2 - t, 0, 0, 1, 1.06]); } } } return L;
}
/* 45,000 lives: a tree with every one of the 15,000 books in it, three lives to a book. */
function tree(N) {
  const L = [], blobs = [[0, 45, 0, 13.5], [-15, 38, 3, 11.5], [15.5, 39, 1, 11.5], [-7, 38, 11, 10.5], [8.5, 37, 11, 10.5], [-26, 30.5, -1, 8.6], [27, 31.5, 0, 8.8], [-16, 29, 10, 7.6], [18, 28.5, 10, 7.8], [0, 40, -12, 11], [-14, 35, -10, 9.5], [14, 35, -10, 9.5]];
  for (let k = 0, y = 0; y < 31; k++, y = k * .3) { const r = 2.5 + 5.2 * Math.exp(-y / 3.2) + Math.max(0, y - 22) * .12, n = Math.round(TAU * r / 1.45); for (let i = 0; i < n; i++) { const t = (i + (k % 2) / 2) / n * TAU, rr = r + Math.sin(t * 5 + y * .1) * Math.exp(-y / 5) * 1.3; L.push([Math.cos(t) * rr + Math.sin(y * .12) * .8, y, Math.sin(t) * rr, Math.PI - t, 0, 0, k % 14 === 13 ? 0 : 4, 1.1]); } }
  for (const [x, y, z, r] of blobs.slice(1)) for (let q = 0; q < 44; q++) { const t = q / 44, u = 1 - t, px = 2 * u * t * x * .35 + t * t * x, py = u * u * 17 + 2 * u * t * 27 + t * t * (y - r * .4), pz = 2 * u * t * z * .35 + t * t * z; for (const m of [-1, 1]) L.push([px + m * .3, py, pz, Math.PI - Math.atan2(z, x) + m * .9, 0, 0, 4, 1.5 - t * .5]); }
  const tones = [[0, 0, 3], [1, 0, 1], [2, 3, 2], [0, 1, 0], [2, 2, 0], [1, 1, 0], [0, 0, 1], [2, 0, 2], [1, 3, 1], [2, 2, 3], [0, 0, 0], [1, 1, 1]], fallen = 260, leaves = N - L.length - fallen, area = blobs.reduce((s, b) => s + b[3] * b[3], 0);
  const cand = []; blobs.forEach(([x, y, z, r], b) => { const n = Math.round(leaves * 2.1 * r * r / area); for (let i = 0; i < n; i++) { const h = 1 - 2 * (i + .5) / n, a = i * 2.39996, w = Math.sqrt(1 - h * h), v = [Math.cos(a) * w, h, Math.sin(a) * w], R = r * (.93 + rnd() * .12), p = [x + v[0] * R, y + v[1] * R * .82, z + v[2] * R]; if (blobs.some((o, k) => k !== b && Math.hypot(p[0] - o[0], (p[1] - o[1]) / .82, p[2] - o[2]) < o[3] * .9)) continue; const band = Math.floor(Math.acos(Math.max(-1, Math.min(1, v[1] * .8 + v[2] * .6))) * 2.6); cand.push([p, v, tones[b][band % 3]]); } });
  // thin evenly to the exact count, so no part of the canopy is left bare
  const take = Math.min(leaves, cand.length); for (let i = 0; i < take; i++) { const [p, v, c] = cand[Math.floor(i * cand.length / take)]; face(L, p, [v[0] + (rnd() - .5) * .7, v[1] + .35 + (rnd() - .5) * .5, v[2] + (rnd() - .5) * .7], c, 1.42, (rnd() - .5) * 1.4); }
  while (L.length < N) { const t = rnd() * TAU, r = 9 + Math.pow(rnd(), .8) * 21; L.push([Math.cos(t) * r, 0, Math.sin(t) * r, rnd() * TAU, 0, 0, [0, 1, 2, 3][L.length % 4], 1.42]); } return L;
}
/* Blog: a great open book with one page turning. Every line of its writing is a row of books. */
function book(N) {
  const L = [], s = .84, W = 27, D = 17, high = u => 2.2 + 8.2 * Math.pow(u, .42) * Math.pow(1 - u * .93, .72), col = (j, i, n, side) => {
    const edge = i < 3 || i > n - 4 || j < 3 || j > 25; if (edge) return 3; if (side > 0 && j < 13) { const x = (i - n / 2) * .9, z = (j - 8) * 1.24; return x * x + z * z < 23 ? 0 : 2; }
    if (side < 0 && j < 6) return j === 5 || i > n * .72 ? 3 : 1; if (j % 3 !== 1) return 3; const last = j > 23 || (side < 0 && j === 13); return i > n * (last ? .5 : .93 - (j * 7 % 5) * .03) ? 3 : 4; };
  // a page is a curve seen from the front, laid with books from the spine to its outer edge
  const sheet = (at, side, len) => { const step = 1.05 * s, pts = [], M = 700; let left = step / 2, p = at(0); for (let k = 1; k <= M; k++) { const q = at(k / M), d = Math.hypot(q[0] - p[0], q[1] - p[1]); if ((left -= d) <= 0) { pts.push([q[0], q[1], Math.atan2(q[1] - p[1], q[0] - p[0])]); left += step; } p = q; }
    const n = pts.length; pts.forEach(([x, y, a], i) => { const k = side < 0 ? n - 1 - i : i; for (let j = 0; j < 29; j++) L.push([x, y, (j - 14) * 1.44 * s, 0, 0, side < 0 ? a + Math.PI : a, col(j, k, n, side), s]); }); };
  sheet(u => [.6 + u * W, high(u)], 1); sheet(u => [-.6 - u * W, high(u)], -1);
  sheet(u => { const t = u * 1.02; return [.2 + 15.5 * Math.pow(t, 1.5) - 3.4 * Math.sin(t * Math.PI), 4 + 24.5 * Math.sin(t * 1.36)]; }, 1);
  // the thickness of the pages, along the front, the back and both outer edges
  for (const m of [-1, 1]) { for (let x = 1.4; x < W + .6; x += 1.44) for (let y = .4; y < high((x - .6) / W) - .3; y += .27) { const c = Math.round(y / .27) % 9 === 4 ? 0 : 3; L.push([m * x, y, D + .1, 0, 0, 0, c, 1]); if (y < 4) L.push([m * x, y, -D - .1, Math.PI, 0, 0, c, 1]); } for (let z = -D + .7; z < D; z += 1.06) for (let y = .4; y < high(1) - .2; y += .27) L.push([m * (W + .2), y, z, 0, 0, 0, 3, 1]); }
  for (let x = -W - 2.6; x <= W + 2.6; x += 1.06) for (let z = -D - 2.2; z <= D + 2.3; z += 1.44) L.push([x, 0, z, 0, 0, 0, 1, 1]);
  const tone = [0, 3, 2, 2, 4, 0, 1, 3, 2, 4, 4, 0]; for (let k = 0, r = 4; r < 90 && L.length < N; k++, r += 1.5) { const n = Math.floor(TAU * r / 1.12); for (let i = 0; i < n && L.length < N; i++) { const t = i / n * TAU, x = Math.cos(t) * r * 1.16, z = Math.sin(t) * r; if (Math.abs(x) < W + 4.4 && Math.abs(z) < D + 4.2) continue; L.push([x, 0, z, Math.PI / 2 - t, 0, 0, tone[k % 12], 1]); } }
  return L;
}
/* The team: a tall bookcase, spines out, with a few books turned to show their covers. */
function shelf() {
  const L = [], S = 2.15, T = .26 * S, W = 41, high = 4.15, upright = (x, y, z, c, s, lean = 0) => L.push([x, y - .13 + .68 * s, z, 0, UP, Math.PI / 2 + lean, c, s]), tone = [0, 0, 2, 3, 1, 4, 2, 0, 3, 1, 1, 2, 4, 3];
  for (let r = 0; r <= 6; r++) for (let i = 0; i <= 18; i++) for (const z of [-1.1, 1.1]) L.push([(i / 18 - .5) * W, r * high, z, Math.PI / 2, 0, 0, 4, 1.72]); // boards
  for (let y = 0; y < 6 * high; y += .27 * 1.72) for (const m of [-1, 1]) for (const z of [-1.1, 1.1]) L.push([m * (W / 2 + .9), y, z, Math.PI / 2, 0, 0, 4, 1.72]); // sides
  for (let r = 0; r < 6; r++) { const y = r * high + .46; let x = -W / 2 + .6, run = 0, c = tone[(r * 5) % 14], left = 3 + (r * 3) % 5; const shown = [(r * 7 + 5) % 26 + 4, (r * 11 + 19) % 30 + 14];
    for (let i = 0; x < W / 2 - 1; i++) { if (shown.includes(i)) { x += 1.5; face(L, [x, y + 1.5, .9], [0, .16, 1], tone[(r + i) % 14], 2.1); x += 1.7; continue; } if (!left--) { c = tone[(r * 5 + ++run * 3) % 14]; left = 2 + Math.floor(rnd() * 6); if (rnd() < .2) x += .9; }
      upright(x, y, .35 + rnd() * .25, c, S * (.93 + rnd() * .14)); x += T + .03; } }
  for (let k = 0, r = 27; r < 58; k++, r += 1.62) { const n = Math.floor(TAU * r / 1.5); for (let i = 0; i < n && L.length < 1990; i++) { if (k % 4 === 3) break; const t = i / n * TAU; L.push([Math.cos(t) * r, 0, Math.sin(t) * r, Math.PI / 2 - t, 0, 0, tone[(k * 3) % 14], 1.3]); } }
  return L;
}
export const TALE = ['crowd', 'schools', 'pencil', 'coins', 'tree'];
export const FORMS = { crowd, schools, pencil, coins, tree, cup, drive, hall, bloom, doors, ask, ring, room, book, shelf };
