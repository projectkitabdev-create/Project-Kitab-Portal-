// Draws Kipo from kipo3d.glsl and poses.cjs. Needs a graphics card.
// node make3d.cjs <web folder> still <out.png> [width] [samples] [full|head] [pose] [t]
// node make3d.cjs <web folder> check <out.png>            every reaction at four moments, rough
// node make3d.cjs <web folder> anim <out folder> [names]  one sheet of frames per reaction (webp)
// node make3d.cjs <web folder> join <out folder> [a-b]    ten in-between frames per change of reaction
// node make3d.cjs <web folder> joincheck <out.png> [a-b]  the same, small and rough
const fs = require('fs'), path = require('path'); const [, , W, mode, out, ...a] = process.argv;
const { chromium } = require('module').createRequire(path.resolve(W, 'package.json'))('playwright'); const poses = require('./poses.cjs'), { between, pairs, FRAMES } = require('./between.cjs');
const R = [0.56, 0.5, 0.34, 0.225], bz = (p, t) => { const s = 1 - t; return p[0] * s ** 3 + 3 * p[1] * s * s * t + 3 * p[2] * s * t * t + p[3] * t ** 3; };
const turn = ([x, y, z], k) => [x * Math.cos(k) - y * Math.sin(k), x * Math.sin(k) + y * Math.cos(k), z];
function rig(p) {
  const add = (v, d) => v.map((n, i) => n + d[i]);
  const B = [[0.04, -0.2, 0.74], [-0.1, -0.8, 1.55], add([0.3, -1.5, 1.4], p.curl), add([1.14, -0.86, 1.72], p.tip)].map((v) => turn(v, -0.085)); const T = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; for (const k of [0, 1, 2]) T.push(bz(B.map((b) => b[k]), t)); T.push(bz(R, t) + (i === 12 ? 0.02 : 0)); }
  const arm = (side, sh, [ang, fwd, bend]) => { const d = (deg, f) => { const r = deg * Math.PI / 180, v = [side * Math.sin(r), -Math.cos(r), f], l = Math.hypot(...v); return v.map((n) => n / l); };
    const m = d(ang, fwd), n = d(ang + bend, fwd * 1.25 + 0.1); const c = add(sh, m.map((v) => v * 0.7)); return [...sh, ...c, ...add(c, n.map((v) => v * 0.47))]; };
  return { uT: T, uBody: p.body, uHead: p.head, uEar: p.ear, uEye: p.eye, uBrow: p.brow, uArm: [...arm(-1, [-0.44, -1.17, 0], p.armL), ...arm(1, [0.7, -1.14, 0], p.armR)] };
}
const FULL = { v: [0.08, -0.74, 5.3, 0.1], a: 1.16 }, HEAD = { v: [0, 0.13, 3.75, 0.1], a: 1 }, MOVE = { v: [0.08, -0.52, 6.05, 0.1], a: 1.05, shadow: 1 };
const draw = (p, view, w, spp) => ({ ...view, jump: p.body[0], u: rig(p), w, h: Math.round(w / view.a), spp });
const job = (name, t, view, w, spp) => draw(poses[name].at(t), view, w, spp);
const joined = ([x, y], w, spp) => { const at = between(x, y); return Array.from({ length: FRAMES }, (_, i) => draw(at((i + 1) / (FRAMES + 1)), MOVE, w, spp)); };
const wanted = (list) => (list ? list.split(',').map((n) => n.split('-')) : pairs);
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }); const p = await b.newPage(); p.on('console', (m) => /GL Driver/.test(m.text()) || console.log(m.text().slice(0, 600)));
  await p.evaluate((fsrc) => {
    const c = document.createElement('canvas'), g = c.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true }); g.getExtension('EXT_color_buffer_float'); g.getExtension('EXT_float_blend');
    const vs = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
    const prog = (f) => { const P = g.createProgram(); for (const [t, s] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, f]]) { const S = g.createShader(t); g.shaderSource(S, s); g.compileShader(S); if (!g.getShaderParameter(S, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(S)); g.attachShader(P, S); } g.linkProgram(P); if (!g.getProgramParameter(P, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(P)); return P; };
    const P = prog(fsrc), Q = prog('#version 300 es\nprecision highp float;uniform sampler2D t;uniform float n;uniform vec4 sh;uniform vec4 v;uniform vec2 r;out vec4 o;void main(){vec4 s=texelFetch(t,ivec2(gl_FragCoord.xy),0);vec3 c=s.rgb/max(s.a,1.);c*=.98;c=mix(c,1.-exp(-(c-.6)/.4)*.4,step(.6,c));c=pow(clamp(c,0.,1.),vec3(1./2.2));float k=s.a/n;vec2 q=(gl_FragCoord.xy-.5*r)/r.y*v.z+v.xy;float d=length((q-vec2(.12,-3.13))/vec2(1.45,.2)/sh.y);float g=sh.x*(1.-smoothstep(.25,1.,d));o=vec4(c*k+vec3(.02,.07,.11)*g*(1.-k),k+g*(1.-k));}');
    window.draw = async (j) => { const { w, h, spp } = j; c.width = w; c.height = h; const tex = g.createTexture(); g.bindTexture(g.TEXTURE_2D, tex); g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32F, w, h); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
      const fb = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, fb); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0); g.viewport(0, 0, w, h); g.useProgram(P);
      const U = (n) => g.getUniformLocation(P, n); g.uniform2f(U('uRes'), w, h); g.uniform4fv(U('uView'), j.v); g.uniform1i(U('uN'), 2); g.uniform4fv(U('uT'), j.u.uT); g.uniform4fv(U('uBody'), j.u.uBody); g.uniform3fv(U('uHead'), j.u.uHead); g.uniform2fv(U('uEar'), j.u.uEar); g.uniform4fv(U('uEye'), j.u.uEye); g.uniform3fv(U('uBrow'), j.u.uBrow); g.uniform3fv(U('uArm'), j.u.uArm);
      g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE); g.enable(g.SCISSOR_TEST); const Z = 175, px = new Float32Array(4);
      for (let s = 0; s < spp; s += 2) { g.uniform1f(U('uSeed'), s + 1); for (let y = 0; y < h; y += Z) for (let x = 0; x < w; x += Z) { g.scissor(x, y, Z, Z); g.drawArrays(g.TRIANGLES, 0, 3); g.readPixels(x, y, 1, 1, g.RGBA, g.FLOAT, px); } await new Promise((r) => setTimeout(r)); }
      g.disable(g.BLEND); g.disable(g.SCISSOR_TEST); g.bindFramebuffer(g.FRAMEBUFFER, null); g.useProgram(Q); const V = (n) => g.getUniformLocation(Q, n); g.uniform1f(V('n'), spp); g.uniform4fv(V('v'), j.v); g.uniform2f(V('r'), w, h); g.uniform4f(V('sh'), j.shadow ? 0.34 / (1 + 2 * j.jump) : 0, 1 - 0.3 * j.jump, 0, 0); g.drawArrays(g.TRIANGLES, 0, 3); g.deleteTexture(tex); g.deleteFramebuffer(fb); return c; };
    window.sheet = async (jobs, cols, type, q) => { const { w, h } = jobs[0], s = document.createElement('canvas'); s.width = w * cols; s.height = h * Math.ceil(jobs.length / cols); const x = s.getContext('2d'); for (let i = 0; i < jobs.length; i++) x.drawImage(await window.draw(jobs[i]), (i % cols) * w, Math.floor(i / cols) * h); return s.toDataURL(type, q); };
  }, fs.readFileSync(path.join(__dirname, 'kipo3d.glsl'), 'utf8'));
  const save = async (f, jobs, cols, type = 'image/png', q) => { const t = Date.now(); fs.writeFileSync(f, Buffer.from((await p.evaluate(([j, c, ty, k]) => window.sheet(j, c, ty, k), [jobs, cols, type, q])).split(',')[1], 'base64')); console.log(path.basename(f), Math.round((Date.now() - t) / 1000) + 's', Math.round(fs.statSync(f).size / 1024) + 'KB'); };
  if (mode === 'still') await save(out, [job(a[3] || 'rest', +(a[4] || 0), a[2] === 'head' ? HEAD : FULL, +(a[0] || 700), +(a[1] || 16))], 1);
  if (mode === 'check') await save(out, (a[0] ? a[0].split(',') : Object.keys(poses).filter((n) => n !== 'rest')).flatMap((n) => (+a[1] ? [0.3, 0.45] : [0.1, 0.35, 0.6, 0.85]).map((t) => job(n, t, MOVE, +a[1] || 230, 6))), 8 / (+a[1] ? 2 : 1));
  if (mode === 'anim') { fs.mkdirSync(out, { recursive: true }); for (const n of a[0] ? a[0].split(',') : Object.keys(poses).filter((k) => k !== 'rest')) { const N = Math.max(18, Math.round(poses[n].secs * 14 / 6) * 6); const jobs = Array.from({ length: N }, (_, i) => job(n, i / N, MOVE, 340, 20)); await save(path.join(out, n + '.webp'), jobs, 6, 'image/webp', 0.84);
    const mf = path.join(out, 'frames.json'), m = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf)) : {}; m[n] = { frames: N, secs: poses[n].secs, w: jobs[0].w, h: jobs[0].h }; fs.writeFileSync(mf, JSON.stringify(m, null, 1)); } }
  if (mode === 'joincheck') await save(out, wanted(a[0]).flatMap((q) => [job(q[0], 0, MOVE, 170, 4), ...joined(q, 170, 4), job(q[1], 0, MOVE, 170, 4)]), FRAMES + 2);
  if (mode === 'join') { fs.mkdirSync(out, { recursive: true }); for (const q of wanted(a[0])) await save(path.join(out, q.join('-') + '.webp'), joined(q, 340, 20), 5, 'image/webp', 0.78); }
  await b.close();
})().catch((e) => { console.log(String(e).slice(0, 900)); process.exit(1); });
