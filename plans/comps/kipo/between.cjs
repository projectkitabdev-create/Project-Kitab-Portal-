// Kipo's in-between poses: from the first frame of one reaction to the first frame of another.
// The head leads, the body and arms follow, and the ears and trunk trail and settle.
const poses = require('./poses.cjs');
const ease = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * k * (k * (6 * k - 15) + 10); };
const settle = (x) => { const k = Math.min(1, Math.max(0, x)); return ease(k * 1.25) + 0.09 * Math.sin(Math.PI * Math.min(1, Math.max(0, (k - 0.62) / 0.38))); };
const mix = (a, b, k) => a.map((n, i) => n + (b[i] - n) * k);
function eyes(a, b, t) {
  if (a[0] === b[0] && a[0] !== 1) return a;
  // A blink covers the change of eye shape. He looks somewhere new while they are shut.
  const shut = a[0] === b[0] ? 0.35 : 0.04, k = t < 0.5 ? ease((t - 0.12) / 0.33) : 1 - ease((t - 0.55) / 0.33);
  const e = t < 0.5 ? a : b, look = mix(a.slice(2), b.slice(2), ease((t - 0.3) / 0.4));
  return e[0] === 1 ? [1, e[1] + (shut - e[1]) * k, ...look] : e;
}
const between = (from, to) => {
  const A = poses[from].at(0), B = poses[to].at(0);
  return (t) => {
    const lead = ease(t * 1.18), mid = ease((t - 0.05) / 0.93), late = settle((t - 0.12) / 0.88), dip = Math.sin(Math.PI * t) ** 2;
    const body = mix(A.body, B.body, mid); body[1] -= 0.022 * dip;
    return { head: mix(A.head, B.head, lead).map((n, i) => n + (i ? 0 : 0.03 * dip)), body, armL: mix(A.armL, B.armL, mid), armR: mix(A.armR, B.armR, mid),
      ear: mix(A.ear, B.ear, late), eye: eyes(A.eye, B.eye, t), brow: mix(A.brow, B.brow, lead), curl: mix(A.curl, B.curl, late), tip: mix(A.tip, B.tip, late) };
  };
};
// Every reaction joins to waiting. The changes that happen most in a chat also have a way of their own.
const names = Object.keys(poses).filter((n) => n !== 'rest' && n !== 'idle');
const pairs = [...names.map((n) => ['idle', n]), ['listening', 'thinking'], ['listening', 'serious'],
  ...['answering', 'unsure', 'private', 'sorry', 'thanks', 'hello'].map((n) => ['thinking', n]), ['answering', 'happy'], ['answering', 'sorry'], ['unsure', 'thanks']];
module.exports = { between, pairs, FRAMES: 10 };
