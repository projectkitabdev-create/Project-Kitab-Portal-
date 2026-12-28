// The rangoli: 15,000 lit, shadowed 3D books, one for each book given. All layout changes happen on the graphics
// card (each book carries its place in the rangoli and its place on the map), so the page's own thread stays free.
import * as THREE from 'three';
import { FORMS, TALE, GAP, DOORS, ROOM } from './forms.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const N = 15000, INNER = 10.6, TAU = Math.PI * 2;
const COLS = ['#f5b000', '#e04a2c', '#58bcd1', '#f6f3ea', '#0b2234'], FOIL = ['#0b2234', '#fff0c2', '#0b2234', '#0a6b80', '#8ed5e3'];
const LETTERS = ['अ', 'क', 'ज्ञ', 'म'];
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ---- covers: cloth with foil stamping. Colour in one sheet, foil mask in another ---- */
function covers() {
  const W = 410, H = 512, mk = () => { const c = document.createElement('canvas'); c.width = W * 5; c.height = H * 4; return c; }, A = mk(), B = mk(), a = A.getContext('2d'), b = B.getContext('2d');
  b.fillStyle = '#000'; b.fillRect(0, 0, B.width, B.height);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
    a.save(); b.save(); a.translate(c * W, r * H); b.translate(c * W, r * H); a.fillStyle = COLS[c]; a.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) { a.fillStyle = `rgba(${rnd() > .5 ? '255,255,255' : '0,0,0'},${rnd() * .07})`; const v = rnd() > .5; a.fillRect(rnd() * W, rnd() * H, v ? 1.5 : 16, v ? 16 : 1.5); }
    for (const [x, col] of [[a, FOIL[c]], [b, '#fff']]) {
      x.strokeStyle = x.fillStyle = col; x.lineWidth = 7; x.strokeRect(30, 30, W - 60, H - 60); x.lineWidth = 2.5; x.strokeRect(43, 43, W - 86, H - 86); x.save(); x.translate(W / 2, H / 2);
      const n = [16, 12, 20, 8][r], R = [118, 122, 112, 126][r]; // a small rangoli of its own on every cover
      for (let k = 0; k < n; k++) { x.save(); x.rotate(k / n * TAU); x.beginPath(); if (r === 1) { x.moveTo(0, -R + 40); x.quadraticCurveTo(26, -R + 8, 0, -R - 16); x.quadraticCurveTo(-26, -R + 8, 0, -R + 40); x.fill(); } else if (r === 3) { x.ellipse(0, -R + 10, 21, 36, 0, 0, TAU); x.lineWidth = 6; x.stroke(); } else { x.moveTo(-9, -R + 34); x.lineTo(0, -R - 12); x.lineTo(9, -R + 34); x.fill(); } x.beginPath(); x.arc(0, -R - 30, 4.5, 0, TAU); x.fill(); x.restore(); }
      x.lineWidth = 5; x.beginPath(); x.arc(0, 0, R - 44, 0, TAU); x.stroke(); x.font = `${r === 2 ? 84 : 98}px Tiro, serif`; x.textAlign = 'center'; x.fillText(LETTERS[r], 0, 32); x.restore();
      for (const sy of [-1, 1]) { x.beginPath(); x.moveTo(W / 2 - 46, H / 2 + sy * 205); x.lineTo(W / 2, H / 2 + sy * 191); x.lineTo(W / 2 + 46, H / 2 + sy * 205); x.lineTo(W / 2, H / 2 + sy * 219); x.fill(); }
    }
    a.restore(); b.restore();
  }
  const t = [A, B].map((c, i) => { const x = new THREE.CanvasTexture(c); x.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace; x.anisotropy = 8; x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; return x; }); return t;
}

/* ---- one book: two boards, a rounded spine and a block of pages. kind 0 cover, 1 pages, 2 plain cloth ---- */
function bookGeometry(fine) {
  const P = [], Q = [], U = [], K = [], I = [], w = 1, l = 1.36, h = .26, bd = .03;
  const face = (o, u, v, n, k, flip) => { const i = P.length / 3; for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { P.push(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b); Q.push(...n); U.push(flip ? 1 - a : a, b); K.push(k); } I.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const box = (x0, y0, z0, x1, y1, z1, k, skip = '') => { const X = x1 - x0, Y = y1 - y0, Z = z1 - z0;
    face([x0, y1, z1], [X, 0, 0], [0, 0, -Z], [0, 1, 0], k.t ?? k.s); if (!skip.includes('b')) face([x0, y0, z0], [X, 0, 0], [0, 0, Z], [0, -1, 0], k.b ?? k.s);
    face([x0, y0, z1], [X, 0, 0], [0, Y, 0], [0, 0, 1], k.s); face([x1, y0, z0], [-X, 0, 0], [0, Y, 0], [0, 0, -1], k.s); face([x1, y0, z1], [0, 0, -Z], [0, Y, 0], [1, 0, 0], k.s); face([x0, y0, z0], [0, 0, Z], [0, Y, 0], [-1, 0, 0], k.x ?? k.s); };
  if (fine) { box(-w / 2, h - bd, -l / 2, w / 2, h, l / 2, { t: 0, s: 2 }); box(-w / 2, 0, -l / 2, w / 2, bd, l / 2, { t: 2, b: 0, s: 2 }); box(-w / 2 + .03, bd, -l / 2 + .045, w / 2 - .05, h - bd, l / 2 - .045, { s: 1 }); box(-w / 2 - .012, .008, -l / 2, -w / 2 + .03, h - .008, l / 2, { s: 2 }); }
  else box(-w / 2, 0, -l / 2, w / 2, h, l / 2, { t: 0, b: 0, s: 1, x: 2 });
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('kind', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I); return g;
}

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
const MAP = .285, CITY = [[178.6, 178], [99, 368.4], [185.8, 490.6]], at = (x, y) => [(x - 262) * MAP, (y - 318) * MAP];
function india(path) {
  // The outline is drawn once and read as pixels: testing every book against the path took seconds.
  const w = 1200, cn = document.createElement('canvas'); cn.width = cn.height = w; const c = cn.getContext('2d', { willReadFrequently: true }); c.scale(1.5, 1.5); c.translate(100, 60); c.fill(new Path2D(path));
  const px = c.getImageData(0, 0, w, w).data, L = [], C = CITY.map(q => at(...q)), inside = (X, Z) => { const i = Math.floor((X / MAP + 362) * 1.5), j = Math.floor((Z / MAP + 378) * 1.5); return i >= 0 && j >= 0 && i < w && j < w && px[(j * w + i) * 4 + 3] > 127; };
  C.forEach(([X, Z]) => { for (let k = 0; k < 160; k++) { const a = k * .52, y = Math.floor(k / 4) * .42; L.push([X + Math.cos(a) * 1.5, y, Z + Math.sin(a) * 1.5, -a + Math.PI / 2, 0, 0, 0, 1.55]); } });
  const tone = [3, 1, 1, 0, 2, 2, 3, 4, 4, 0, 1, 2]; let lay = 0;
  while (L.length < N && lay < 9) { C.forEach(([X, Z], q) => { for (let i = 2; i < 110; i++) { if (lay && (i % 3 !== 1) && lay < 3) continue; const r = 1.2 + i * 1.62, m = Math.floor(TAU * r / 1.12); for (let k = 0; k < m; k++) { const t = k / m * TAU, x = X + Math.cos(t) * r, z = Z + Math.sin(t) * r; if (L.length >= N) return; if (!inside(x, z)) continue; if (C.some(([a, b], w) => w !== q && Math.hypot(a - x, b - z) < r)) continue; L.push([x, lay * .265, z, -t + Math.PI / 2 + (rnd() - .5) * .07, 0, 0, tone[i % 12], 1]); } } }); lay++; }
  while (L.length < N) { const s = L[480 + Math.floor(rnd() * 6000)]; L.push([s[0], s[1] + .8, s[2], rnd() * 6, 0, 0, 0, 1]); }
  return L;
}

const VERT = `attribute vec4 a0,a1,aT,aM;attribute float kind,aZ;uniform float uP,uIn,uSpin,uPress,uE;uniform vec3 uM;varying float vK,vCell,vR;varying vec2 vU;
mat3 rY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);}mat3 rX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}mat3 rZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);}
void place(out mat3 R,out vec3 P){float p=clamp(uP*1.7-aM.w*.7,0.,1.);p=p*p*(3.-2.*p);float hop=sin(p*3.14159);
 mat3 S=rY(uSpin);vec3 A=S*a0.xyz;P=mix(A,a1.xyz,p);P.y+=hop*(9.+aM.z*20.);
 float r=length(a0.xz),e=clamp(uIn*2.6-r*uE-aM.z*.35,0.,1.);e=1.-pow(1.-e,3.);P.xz*=1.+(1.-e)*(1.1+aM.z*.9);P.y+=(1.-e)*(2.+aM.z*5.);
 float d=distance(P.xz,uM.xz),n=exp(-d*d*.09)*uPress*(1.-hop);P.y+=n*1.5;
 R=rY(mix(a0.w+uSpin,a1.w,p)+hop*3.*(aM.z-.5)+n*.5)*rX(mix(aT.x,aT.z,p)+hop*5.*aM.z+(1.-e)*3.*(aM.z-.5)-n*.35)*rZ(mix(aT.y,aT.w,p)*1.+hop*2.);}`;
const patch = (m, u, tex) => { m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{mat3 R;vec3 P;place(R,P);objectNormal=R*objectNormal;}')
    .replace('#include <begin_vertex>', 'vec3 transformed;{mat3 R;vec3 P;place(R,P);transformed=R*((position-vec3(0.,.13,0.))*mix(aZ,aM.y,clamp(uP*1.7-aM.w*.7,0.,1.)))+P+vec3(0.,.13,0.);}vK=kind;vCell=clamp(uP*1.7-aM.w*.7,0.,1.)<.5?mod(aM.x,20.):floor(aM.x/20.);vR=aM.z;vU=uv;');
  if (tex) { s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uC,uF;uniform float uLine;varying float vK,vCell,vR;varying vec2 vU;float foil;')
    .replace('#include <map_fragment>', `vec2 cell=vec2(mod(vCell,5.),3.-floor(vCell/5.));vec2 q=(cell+clamp(vU,.004,.996))/vec2(5.,4.);foil=0.;vec3 col;
     if(vK<.5){col=texture2D(uC,q).rgb;foil=texture2D(uF,q).r;}else if(vK<1.5){float l=.86+.14*sin(vU.y*70.);col=vec3(.9,.88,.82)*l;}else{col=texture2D(uC,(cell+vec2(.03))/vec2(5.,4.)).rgb*.82;}
     diffuseColor.rgb=col*(.9+.2*vR);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.82,.34,foil);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=foil*.92;'); } }; return m; };

/* ---- the painted look: brush marks and flat steps of light laid on the 3D forms, then one pass of paint over the picture ---- */
// One small repeating sheet of brush marks. Red: long strokes. Green: soft blots. Blue: paper tooth.
function brush() {
  const n = 256, D = new Uint8Array(n * n * 4), lat = (w, h) => { const v = Array.from({ length: w * h }, rnd), e = x => x * x * (3 - 2 * x); return (x, y) => { x = x / n * w; y = y / n * h; const i = Math.floor(x), j = Math.floor(y), a = e(x - i), b = e(y - j), g = (p, q) => v[((q % h) + h) % h * w + ((p % w) + w) % w]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; }; };
  const s1 = lat(5, 34), s2 = lat(9, 90), s3 = lat(3, 14), b1 = lat(5, 5), b2 = lat(13, 13), g1 = lat(128, 128), wb = lat(4, 4), c = x => Math.max(0, Math.min(255, x * 255));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = (y * n + x) * 4, w = y + wb(x, y) * 14; D[o] = c((s1(x, w) * .5 + s2(x, w) * .28 + s3(x, w) * .22 - .5) * 1.7 + .5); D[o + 1] = c((b1(x, y) * .65 + b2(x, y) * .35 - .5) * 1.6 + .5); D[o + 2] = c(g1(x, y)); D[o + 3] = 255; }
  const t = new THREE.DataTexture(D, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// Light falls in three flat steps with brushed edges: cool shade, the colour itself, warm light. where = how the strokes lie on this surface.
let keys = 0;
const painted = (m, uB, where, o = {}) => { const id = 'p' + keys++; m.customProgramCacheKey = () => id; const before = m.onBeforeCompile; m.onBeforeCompile = (s, R) => { before && before.call(m, s, R); s.uniforms.uB = uB;
  if (!o.own) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPt=position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uB;' + (o.own ? '' : 'varying vec3 vPt;')).replace('#include <opaque_fragment>', `{const vec3 lw=vec3(.2126,.7152,.0722);vec2 bq=${where};vec3 b1=texture2D(uB,bq).rgb,b2=texture2D(uB,bq.yx*2.3+.37).rgb;float bs=b1.r*.62+b2.r*.38;
   vec3 al=max(diffuseColor.rgb,vec3(.012));float li=dot(outgoingLight,lw)/dot(al,lw),tt=li+(bs-.5)*.42;
   vec3 pt=al*(.84+.32*bs);pt=mix(pt,pt*vec3(1.09,.98,.86),b1.g*.55);
   vec3 sh=pt*vec3(.27,.4,.54)+vec3(0.,.006,.014),hf=pt*vec3(.76,.76,.8),lt=pt*vec3(1.24,1.17,1.03);
   vec3 ca=mix(mix(sh,hf,smoothstep(.5,.6,tt)),lt,smoothstep(.93,1.02,tt));${o.edge || ''}
   outgoingLight=mix(ca,outgoingLight,${o.keep || '.12'});}\n#include <opaque_fragment>`); }; return m; };
// The drawn edge: a dark, uneven line round every board, with a dry stroke of light just inside it.
const EDGE = `vec2 fw=max(fwidth(vU),vec2(1e-5)),ee=min(vU,1.-vU)/fw;float ed=min(ee.x,ee.y),big=1.-smoothstep(.07,.24,max(fw.x,fw.y)),wd=uLine*(.55+1.1*b2.r);
   float rim=smoothstep(wd*3.6,wd*2.1,ed)*smoothstep(.42,.55,b1.r)*step(vK,.5)*smoothstep(.6,.95,li);ca=mix(ca,min(al*1.5+.1,vec3(1.1)),rim*.6*big);
   ca=mix(ca,al*vec3(.1,.13,.2)+vec3(.002,.008,.016),(1.-smoothstep(wd*.7,wd*1.5,ed))*.88*big);`;
const PASS = `uniform sampler2D t,b;uniform vec2 px;uniform float s,boil;varying vec2 v;
float dev(vec3 q,vec3 m){return dot(q-m*m,vec3(1.));}
void main(){vec2 p=gl_FragCoord.xy/s,j=vec2(boil*.381,boil*.617);vec4 raw=texture2D(t,v);
 vec3 w=texture2D(b,p/1500.).rgb;float k=smoothstep(.42,.58,w.g);
 vec2 d1=vec2(.86,.51),d2=vec2(.62,-.785);float s1=texture2D(b,vec2(dot(p,d1),dot(p,vec2(-d1.y,d1.x)))/330.).r,s2=texture2D(b,vec2(dot(p,d2),dot(p,vec2(-d2.y,d2.x)))/330.).r,st=mix(s1,s2,k);vec2 d=normalize(mix(d1,d2,k)),e=vec2(-d.y,d.x);
 // Edges wander a little along the stroke, then each point takes the calmest of the four patches around it: flat dabs with crisp borders.
 vec2 wa=texture2D(b,p/210.+j).rg-.5,c=v+(d*wa.x*2.6+e*wa.y*2.2)*px*s,X=d*px*s*1.7,Y=e*px*s*.95;vec3 best=vec3(0.);float low=1e9;
 for(int i=0;i<4;i++){vec2 g=vec2(i<2?1.:-1.,(i==0||i==2)?1.:-1.);vec3 m=vec3(0.),q=vec3(0.);
  for(int n=0;n<4;n++){vec2 o=vec2(n<2?.35:1.45,(n==0||n==2)?.35:1.45)*g;vec3 z=min(texture2D(t,c+X*o.x+Y*o.y).rgb,vec3(4.));m+=z;q+=z*z;}
  m*=.25;q*=.25;float f=dev(q,m);if(f<low){low=f;best=m;}}
 vec3 mid=min(texture2D(t,c).rgb,vec3(4.));best=mix(best,mid,.3);best=min(best,mix(best,mid,.85)); // drawn lines stay drawn
 float lum=dot(best,vec3(.2126,.7152,.0722));best=mix(vec3(lum),best,1.1);
 best*=1.+(st-.5)*.24+(texture2D(b,p/170.).b-.5)*.07;best=mix(best,best*vec3(.86,1.,1.1),(1.-w.r)*.3);
 // Photographs and the visitor's name are left as they are (low alpha).
 float a=smoothstep(.05,.95,raw.a);gl_FragColor=vec4(mix(raw.rgb,best,a),1.);
 vec3 flatC=gl_FragColor.rgb;
 #include <tonemapping_fragment>
 gl_FragColor.rgb=mix(flatC,gl_FragColor.rgb,a);
 #include <colorspace_fragment>
}`;
const leave = (m, a) => { const id = 'l' + a + (m.isMeshBasicMaterial ? 'b' : 's'); m.customProgramCacheKey = () => id; const before = m.onBeforeCompile; m.onBeforeCompile = (s, R) => { before && before.call(m, s, R); s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a=' + a + ';'); }; return m; };

export function rangoliScene(canvas, path, opt = {}) {
  const phone = opt.phone, R = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.NeutralToneMapping; R.toneMappingExposure = 1.02; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap;
  let ratio = Math.min(devicePixelRatio || 1, phone ? 1.6 : 1.75); R.setPixelRatio(ratio);
  const uB = { value: brush() }, uLine = { value: 1 }, rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: phone ? 2 : 4 }), pu = { t: { value: rt.texture }, b: uB, px: { value: new THREE.Vector2() }, s: { value: 1 }, boil: { value: 0 } };
  const pass = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: pu, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: PASS, depthTest: false, depthWrite: false })), pS = new THREE.Scene(), pC = new THREE.Camera(); pass.frustumCulled = false; pS.add(pass); let tris = 0;
  const S = new THREE.Scene(), BG = new THREE.Color('#065264'); S.background = BG; S.fog = new THREE.Fog(BG, 60, 170); const C = new THREE.PerspectiveCamera(34, 1, 1, 700);
  const pm = new THREE.PMREMGenerator(R); S.environment = pm.fromScene(new RoomEnvironment(), .04).texture; S.environmentIntensity = .26;
  const sun = new THREE.DirectionalLight('#ffe6c8', 3.5); sun.castShadow = true; sun.shadow.mapSize.setScalar(phone ? 1536 : 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05; S.add(sun, sun.target); S.add(new THREE.HemisphereLight('#c9e6ea', '#6b5a30', .5));

  const u = { uP: { value: 0 }, uIn: { value: 0 }, uSpin: { value: 0 }, uPress: { value: 0 }, uM: { value: new THREE.Vector3(999, 0, 999) } }, [uC, uF] = covers(); const A = rangoli(), B = india(path); u.uE = { value: 1.2 / A.edge };
  // The outermost books travel furthest, so each keeps to its own part of the sky on the way to the map.
  const ord = B.map((b, i) => [i, Math.atan2(b[2], b[0])]).sort((p, q) => p[1] - q[1]).map(p => p[0]), ang = A.map((a, i) => [i, Math.atan2(a[2], a[0])]).sort((p, q) => p[1] - q[1]).map(p => p[0]), to = []; ang.forEach((i, k) => to[i] = B[ord[k]]);
  const a0 = new Float32Array(N * 4), a1 = a0.slice(), aT = a0.slice(), aM = a0.slice();
  A.forEach((a, i) => { const b = to[i], z = rnd(); a0.set([a[0], a[1], a[2], a[3]], i * 4); a1.set([b[0], b[1], b[2], b[3]], i * 4); aT.set([a[4], a[5], b[4], b[5]], i * 4); aM.set([a[7] * 5 + a[6] + 20 * ((i % 4) * 5 + b[6]), b[7], z, Math.min(1, a[9] / A.edge * .7 + z * .3)], i * 4); });
  const home = [a1.slice(), aT.slice(), aM.slice()];
  const a00 = a0.slice(), aZ = new Float32Array(N).fill(1); const near = bookGeometry(true), g = bookGeometry(false); for (const G of [near, g]) [['a0', a0], ['a1', a1], ['aT', aT], ['aM', aM]].forEach(([k, v]) => G.setAttribute(k, new THREE.InstancedBufferAttribute(v, 4))); for (const G of [near, g]) G.setAttribute('aZ', new THREE.InstancedBufferAttribute(aZ, 1)); g.instanceCount = N; const NEAR = A.findIndex(a => a[9] > 40); near.instanceCount = NEAR;
  const m = patch(new THREE.MeshStandardMaterial(), { ...u, uC: { value: uC }, uF: { value: uF }, uLine }, true), books = new THREE.Mesh(g, m); painted(m, uB, 'vU*vec2(.62,.8)+vec2(vR*7.3,vR*3.1)', { own: true, edge: EDGE, keep: 'mix(.1,.75,foil)' }); books.frustumCulled = false; books.castShadow = books.receiveShadow = true;
  books.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), u); S.add(books);

  /* Swap the second place each book knows: the map, or one of the inner pages' shapes (forms.js). */
  const made = {}; let shape = 'map', few = 0, pair = -1, sA = 0;
  const build = k => made[k] ||= (() => { const L = FORMS[k](N).slice(0, N), M = L.length, byAngle = v => v.map((q, i) => [i, Math.atan2(q[2], q[0])]).sort((p, q) => p[1] - q[1]).map(p => p[0]), to = [], small = M < 2000 || TALE.includes(k) && M < N, n = small ? M : N; while (L.length < N) { const q = L[Math.floor(rnd() * M)]; L.push([q[0], q[1], q[2], 0, 0, 0, 0, 0]); } const x = byAngle(A.slice(0, n)), y = byAngle(L.slice(0, n)); x.forEach((i, j) => to[i] = L[y[j]]); for (let i = n; i < N; i++) to[i] = L[i]; return [to, small ? M : 0, Math.max(...L.map(q => q[1])), M]; })();
  // Our record: the books go straight from one figure to the next, so both ends of the journey are filled in for each step.
  function load(i) { if (i === pair) return; pair = i; const [F] = made[TALE[i]], [Q, , top] = made[TALE[i + 1]];
    for (let n = 0; n < N; n++) { const f = F[n], q = Q[n], j = n * 4, z = home[2][j + 2], v = (n % 4) * 5; a0[j] = f[0]; a0[j + 1] = f[1]; a0[j + 2] = f[2]; a0[j + 3] = f[3]; a1[j] = q[0]; a1[j + 1] = q[1]; a1[j + 2] = q[2]; a1[j + 3] = q[3]; aT[j] = f[4]; aT[j + 1] = f[5]; aT[j + 2] = q[4]; aT[j + 3] = q[5]; aM[j] = v + f[6] + 20 * (v + q[6]); aM[j + 1] = q[7]; aM[j + 3] = Math.min(1, q[1] / top * .7 + z * .3); aZ[n] = f[7]; }
    for (const G of [near, g]) for (const q of ['a0', 'a1', 'aT', 'aM', 'aZ']) G.attributes[q].needsUpdate = true; }
  const reset = () => { a0.set(a00); aZ.fill(1); aT.set(home[1]); aM.set(home[2]); for (const G of [near, g]) for (const q of ['a0', 'aZ']) G.attributes[q].needsUpdate = true; };
  function form(k) {
    if (k === shape) return; if (shape === 'tale') reset(); shape = k; few = 0; u.uP.value = 0;
    if (k === 'map') { a1.set(home[0]); aT.set(home[1]); aM.set(home[2]); }
    else if (k === 'tale') { TALE.forEach(build); pair = -1; sA = st.s; u.uSpin.value = 0; load(Math.min(TALE.length - 2, Math.floor(sA))); return; }
    else { build(k);
      const [to, small, top] = made[k]; few = small; for (let i = 0; i < N; i++) { const b = to[i], j = i * 4, z = home[2][j + 2]; a1.set([b[0], b[1], b[2], b[3]], j); aT[j + 2] = b[4]; aT[j + 3] = b[5]; aM[j] = home[2][j] % 20 + 20 * ((i % 4) * 5 + b[6]); aM[j + 1] = b[7]; aM[j + 3] = Math.min(1, b[1] / top * .7 + z * .3); } }
    for (const G of [near, g]) for (const q of ['a1', 'aT', 'aM']) G.attributes[q].needsUpdate = true;
    if (k === 'doors' || k === 'ring') { mine.visible = true; R.setRenderTarget(rt); R.compile(S, C); R.setRenderTarget(null); R.initTexture(ct); R.initTexture(ft); mine.visible = false; } // ready before it is needed, so the walk never stops for it
  }

  // The floor: dark plaster, with powder colour sifted between the rings the way a rangoli is really drawn.
  const fm = new THREE.MeshStandardMaterial({ roughness: .96, color: '#0a6478' }); const uG = { value: 0 }, fu = { uP: uG, uSpin: u.uSpin, uIn: u.uIn };
  fm.onBeforeCompile = s => { Object.assign(s.uniforms, fu); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW;uniform float uP,uSpin,uIn;float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}`)
    .replace('#include <map_fragment>', `float r=length(vW.xz),t=atan(vW.z,vW.x)+uSpin,gr=vn(vW.xz*9.)*.5+vn(vW.xz*23.)*.5,glow=0.;for(int i=0;i<12;i++){float q=(float(i)+.5)/12.*6.28318-uSpin;glow+=exp(-pow(distance(vW.xz,vec2(cos(q),sin(q))*8.95),2.)*.55);}vec3 ink=diffuseColor.rgb*(.93+.12*vn(vW.xz*.6));
      vec3 pw=ink;
      float o=step(10.,r)*smoothstep(.2,.9,vn(vW.xz*3.)*.6+gr*.6);pw=mix(pw,vec3(.5,.27,.02),o*.5*smoothstep(88.,60.,r));diffuseColor.rgb=mix(ink,pw,(1.-smoothstep(0.,.35,uP))*smoothstep(.1,.6,uIn));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.95,.6,.08),min(.62,glow*.42)*(1.-smoothstep(0.,.3,uP))*uIn);`); };
  painted(fm, uB, 'vW.xz*.035', { own: true, keep: '.3' });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), fm); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; S.add(floor);

  const gar = new THREE.Group(); S.add(gar);
  const bloom = new THREE.IcosahedronGeometry(1, phone ? 4 : 6); { const p = bloom.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const la = Math.acos(v.y), lo = Math.atan2(v.z, v.x), ring = la * 7.2, pe = Math.abs(Math.sin(lo * (4 + Math.floor(ring) * 1.5) + Math.floor(ring) * 1.7)), ru = .8 + .2 * pe * (.45 + .55 * (ring % 1)); p.setXYZ(i, v.x * ru, v.y * ru * .72, v.z * ru); } bloom.computeVertexNormals(); }
  const inst = (geo, mat, list) => { const q = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D(); if (mat.isMeshStandardMaterial) painted(mat, uB, 'vPt.xz*.9+vPt.y*vec2(.7,1.3)'); list.forEach(([x, y, z, s, a, b, col], i) => { o.position.set(x, y, z); o.rotation.set(a || 0, b || 0, a ? a * .7 : 0); o.scale.setScalar(s); o.updateMatrix(); q.setMatrixAt(i, o.matrix); if (col) q.setColorAt(i, new THREE.Color(col)); }); q.castShadow = q.receiveShadow = true; gar.add(q); return q; };
  const fl = [], F = 108; for (let i = 0; i < F; i++) { if (i % 9 === 4) continue; const t = i / F * TAU, r = 8.95 + (i % 2 ? .13 : -.13); fl.push([Math.cos(t) * r, .2, Math.sin(t) * r, .33 + rnd() * .05, (rnd() - .5) * .7, rnd() * TAU, i % 3 ? (i % 3 === 1 ? '#f5a800' : '#ffcf3a') : '#e5573b']); }
  inst(bloom, new THREE.MeshStandardMaterial({ roughness: .78 }), fl);
  const pg = new THREE.PlaneGeometry(.2, .3, 3, 4); { const p = pg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), w = Math.sqrt(Math.max(.02, 1 - (y / .16) ** 2)); p.setXYZ(i, x * w, y, x * x * 5 + y * y * 1.6); } pg.rotateX(-Math.PI / 2); pg.computeVertexNormals(); }
  const pt2 = []; for (let i = 0; i < 260; i++) { const t = rnd() * TAU, r = 8.5 - Math.pow(rnd(), 1.7) * 1.5; pt2.push([Math.cos(t) * r, .035, Math.sin(t) * r, .7 + rnd() * .7, (rnd() - .5) * .5, rnd() * TAU, ['#f5b000', '#ffd865', '#e5573b', '#fff3c9'][i % 4]]); } inst(pg, new THREE.MeshStandardMaterial({ roughness: .7, side: THREE.DoubleSide }), pt2);
  const dl = [...Array(12)].map((_, i) => { const t = (i * 9 + 4) / F * TAU; return [Math.cos(t) * 8.95, 0, Math.sin(t) * 8.95, 1, 0, -t]; });
  inst(new THREE.LatheGeometry([[0, .02], [.2, .02], [.34, .12], [.44, .3], [.4, .31], [.3, .17], [0, .13]].map(q => new THREE.Vector2(...q)), 28), new THREE.MeshStandardMaterial({ color: '#9a3d1c', roughness: .85, side: THREE.DoubleSide }), dl);
  inst(new THREE.CylinderGeometry(.35, .35, .02, 24), new THREE.MeshStandardMaterial({ color: '#c98a1e', roughness: .15, metalness: .3 }), dl.map(q => [q[0], .23, q[2], 1])); const flame = inst(new THREE.LatheGeometry([[0, 0], [.055, .05], [.075, .12], [.045, .24], [0, .38]].map(q => new THREE.Vector2(...q)), 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.7, .5), toneMapped: false }), dl.map(q => [q[0], .27, q[2], 1])); flame.castShadow = false;

  /* the visitor's own book: full detail, their name in foil */
  const cv = document.createElement('canvas'); cv.width = 740; cv.height = 1006; const fc = document.createElement('canvas'); fc.width = 740; fc.height = 1006; const ct = new THREE.CanvasTexture(cv), ft = new THREE.CanvasTexture(fc); ct.colorSpace = THREE.SRGBColorSpace; ct.anisotropy = ft.anisotropy = 8;
  function name(s) { const X = [cv.getContext('2d'), fc.getContext('2d')]; X[0].fillStyle = '#d8442a'; X[1].fillStyle = '#000'; X.forEach(x => x.fillRect(0, 0, 740, 1006)); for (let i = 0; i < 5000; i++) { X[0].fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},.05)`; X[0].fillRect(rnd() * 740, rnd() * 1006, i % 3 ? 2 : 22, i % 3 ? 22 : 2); }
    X.forEach((x, i) => { x.fillStyle = x.strokeStyle = i ? '#fff' : '#ffedb5'; x.lineWidth = 10; x.strokeRect(44, 44, 652, 918); x.lineWidth = 3; x.strokeRect(64, 64, 612, 878); x.textAlign = 'center'; x.font = '92px Tiro, serif'; x.fillText('हर हाथ', 370, 640); x.fillText('में किताब', 370, 752);
      x.save(); x.translate(370, 320); for (let k = 0; k < 24; k++) { x.save(); x.rotate(k / 24 * TAU); x.beginPath(); x.moveTo(-9, -104); x.lineTo(0, -176); x.lineTo(9, -104); x.fill(); x.restore(); } x.lineWidth = 7; x.beginPath(); x.arc(0, 0, 84, 0, TAU); x.stroke(); x.beginPath(); x.arc(0, 0, 60, 0, TAU); x.stroke(); x.restore();
      let f = 54; do { x.font = `${f}px Hand, cursive`; f -= 2; } while (x.measureText(s || 'Your name').width > 560 && f > 22); x.fillText(s || 'Your name', 370, 878); }); ct.needsUpdate = ft.needsUpdate = true; }
  name(opt.name || ''); const cloth = new THREE.MeshStandardMaterial({ color: '#b3361f', roughness: .8 }), page = new THREE.MeshStandardMaterial({ color: '#f3efe4', roughness: .9 }), cover = new THREE.MeshStandardMaterial({ map: ct, metalnessMap: ft, metalness: .92, roughness: .5 });
  cover.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <metalnessmap_fragment>', 'float metalnessFactor=texture2D(metalnessMap,vMetalnessMapUv).r*.92;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.82,.32,texture2D(metalnessMap,vMetalnessMapUv).r);'); };
  const mine = new THREE.Group(), bx = (w, h, d, x, y, z, mt) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mt); q.position.set(x, y, z); q.castShadow = q.receiveShadow = true; mine.add(q); }; for (const q of [cloth, page]) painted(q, uB, 'vPt.xz*.16+vPt.y*vec2(.1,.9)'); leave(cover, '.3');
  bx(3.7, .1, 5.03, 0, .95, 0, [cloth, cloth, cover, cloth, cloth, cloth]); bx(3.7, .1, 5.03, 0, .05, 0, cloth); bx(3.5, .82, 4.8, .02, .5, 0, page); bx(.12, .98, 5.03, -1.86, .5, 0, cloth); mine.visible = false; S.add(mine);

  /* ---- camera: a few named views, blended by scroll ---- */
  let W = 1, H = 1; const eye = new THREE.Vector3(), look = new THREE.Vector3(), e2 = new THREE.Vector3(), l2 = new THREE.Vector3();
  const views = { hero: k => { const d = Math.max(36, 28.2 / k); return [[0, d * .93, d * .4], [0, 0, 0]]; }, all: k => { const e = A.edge, d = Math.max(e * 3.25, e * 3.1 / k); return k < 1 ? [[0, d * .92, d * .4 + e * .5], [0, 0, e * .62]] : [[-e * .62, d * .9, d * .43], [-e * .62, 0, 3]]; }, map: k => { const d = Math.max(292, (k < 1 ? 268 : k < 1.5 ? 500 : 455) / k), sx = 66 * Math.min(1, k / 1.55); return k < 1 ? [[14, d * .88, d * .47 + 74], [14, 0, 74]] : [[sx, d * .84, d * .54 + 8], [sx, 0, 8]]; }, end: k => { const d = Math.max(37, 32 / k); return [[0, d * .9, d * .44 + (k < 1 ? 9 : 0)], [0, 0, k < 1 ? 9 : 0]]; } };
  CITY.forEach(([x, y], i) => { const [X, Z] = at(x, y); views['city' + i] = k => k < 1 ? [[X + 4, 62, Z + 62], [X + 4, 0, Z + 20]] : [[X + 15, 46, Z + 52], [X + 15, 2, Z + 1]]; });
  // Inner pages: each shape has a view to arrive at and one to move on to. Text sits left on wide screens, below on tall ones.
  const orbit = (x, y, z, d, up, turn, side, drop, tall = 1.5, low = 0) => k => { const D = d * (k < 1 ? tall * Math.max(.8, .46 / k) : Math.max(1, 1.5 / k)), c = Math.cos(turn), s = Math.sin(turn), o = k < 1 ? 0 : side * D, h = (k < 1 ? drop : low) * D; const L = [x - c * o, y - h, z + s * o]; return [[L[0] + s * Math.cos(up) * D, L[1] + Math.sin(up) * D, L[2] + c * Math.cos(up) * D], L]; };
  Object.assign(views, { cup: orbit(0, 17, 0, 80, .2, .3, .2, .16, 1.42), cup2: orbit(0, 6, 0, 158, .62, -.35, .19, .14, 1.35), drive: orbit(0, 8, 0, 94, .4, .25, .2, .16, 1.5), drive2: orbit(0, 9, 0, 78, .85, -.5, .2, .15, 1.6), hall: orbit(0, 2, -14, 128, .52, 0, 0, .16, 1.5, .1), hall2: orbit(0, 2, -10, 100, .62, -.35, .05, .16, 1.35, .13), bloom: orbit(0, 1, 0, 88, 1.02, .2, .21, .16, 1.75), bloom2: orbit(-12.4, 2, 3, 52, .8, -.5, .2, .16, 1.5),
    book: orbit(1, 9, 0, 136, .5, .26, .2, .15, 1.42), book2: orbit(1, 9, 0, 118, .74, -.1, .2, .15, 1.42),
    ask: orbit(0, 17, 0, 92, .13, .3, .2, .15, 1.3), ask2: orbit(0, 13, 0, 108, .6, -.3, .2, .16, 1.3), ring: orbit(0, 0, 0, 98, .62, .3, .21, .15, 1.5), ring2: orbit(0, 2.4, 0, 46, .5, -.12, .19, .22, 1.2),
    crowd: orbit(0, 0, 0, 160, .5, .16, .2, .17, 1.42), schools: orbit(0, 2, 0, 150, .55, .24, .185, .17, 1.5), pencil: orbit(3, 19, 4, 128, .3, .12, .19, .16, 1.36), coins: orbit(0, 5, 0, 104, .46, .3, .195, .17, 1.5), tree: orbit(0, 25, 0, 148, .13, .1, .19, .15, 1.42),
    room: orbit(0, 4, 0, 76, .86, 0, .21, .16, 1.35), room2: k => { const x = Math.sin(st.yaw), z = Math.cos(st.yaw), b = k < 1 ? 9 : 6; return [[-x * b, 8.4, z * b], [x * 16, k < 1 ? 7 : 7.7, -z * 16]]; },
    doors: k => k < 1 ? [[0, 9, 58], [0, 1.5, 18]] : [[-15 * Math.min(1, k / 1.6), 9, 50], [-15 * Math.min(1, k / 1.6), 8.6, 10]], doorsIn: k => [[0, 7.4, 22], [0, k < 1 ? 7.6 : 8.4, -18]], doors2: k => { const z = -(DOORS - 1) * GAP + (k < 1 ? 33 : 25), x = k < 1 ? 0 : -4.4; return [[x, 7, z], [x, k < 1 ? 3.4 : 7.4, z - 40]]; } });
  // The gallery's photographs: framed panels hung round the inside of the wall.
  const hang = new THREE.Group(), pics = []; hang.visible = false; S.add(hang);
  function photos(list) { if (pics.length) return; const gold = new THREE.MeshStandardMaterial({ color: '#e3a500', roughness: .55, metalness: .25 }), box = new THREE.BoxGeometry(ROOM.w + .5, ROOM.h + .5, .3), pane = new THREE.PlaneGeometry(ROOM.w, ROOM.h), L = new THREE.TextureLoader();
    list.slice(0, ROOM.n).forEach((src, i) => { const a = i / ROOM.n * TAU, G = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: '#0a2c44', toneMapped: false }), q = new THREE.Mesh(pane, leave(m, '0.')), f = new THREE.Mesh(box, gold); q.position.z = .17; f.castShadow = true; G.add(f, q); G.position.set(Math.sin(a) * (ROOM.r - 1.15), ROOM.y, -Math.cos(a) * (ROOM.r - 1.15)); G.rotation.y = -a; hang.add(G); q.userData.i = i; pics.push(q);
      L.load(src, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const k = t.image.width / t.image.height / (ROOM.w / ROOM.h); if (k > 1) { t.repeat.x = 1 / k; t.offset.x = (1 - 1 / k) / 2; } else { t.repeat.y = k; t.offset.y = (1 - k) * .6; } m.map = t; m.color.set('#fff'); m.needsUpdate = true; R.initTexture(t); }); }); }
  const pick = (x, y) => { if (!hang.visible) return -1; ray.setFromCamera(new THREE.Vector2(x, y), C); const h = ray.intersectObjects(pics)[0]; return h ? h.object.userData.i : -1; };
  const lamp = new THREE.PointLight('#ffd58a', 0, 0, 1.4), halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: { o: { value: 1 } }, vertexShader: 'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float o;varying vec2 v;void main(){float r=length(v),a=smoothstep(1.,.7,r);vec3 c=mix(vec3(.555,.835,.89),vec3(.725,.9,.933),smoothstep(.44,.41,r));c=mix(c,vec3(1.,.847,.396),smoothstep(.29,.275,r));gl_FragColor=vec4(c,a*o);}' })); lamp.position.set(0, 9, -DOORS * GAP + 2); halo.position.set(0, 9, -DOORS * GAP - 12); halo.scale.setScalar(120); halo.visible = false; S.add(lamp, halo);
  const st = { s: 0, yaw: 0, rate: 7, a: 'hero', b: 'hero', t: 0, p: 0, spin: 1, mine: 0 }; let cam = 0;
  function resize() { W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; R.setSize(W, H, false); { const w = Math.round(W * ratio), h = Math.round(H * ratio); rt.setSize(w, h); pu.px.value.set(1 / w, 1 / h); pu.s.value = ratio; uLine.value = 1.45 * Math.max(.9, ratio); } C.aspect = W / H; C.fov = W < H ? 40 : 34; C.updateProjectionMatrix(); }
  const ease = x => x * x * (3 - 2 * x), ray = new THREE.Raycaster(), pt = new THREE.Vector2(9, 9), pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(); let press = 0, lean = [0, 0], T = 0, drop = 0, tick = 0;
  const sE = new THREE.Vector3(), sL = new THREE.Vector3();
  function frame(dt, jump) {
    T += dt; const told = shape === 'tale'; let going = false;
    if (told) { const e = jump || opt.calm ? 1 : 1 - Math.exp(-dt * 5); sA += (st.s - sA) * e; if (Math.abs(st.s - sA) < .0008) sA = st.s; going = sA !== st.s; const i = Math.min(TALE.length - 2, Math.floor(sA)); load(i); u.uP.value = st.p = sA - i; st.a = TALE[i]; st.b = TALE[i + 1]; st.t = sA - i; st.mine = 0; }
    const k = W / H, [ea, la] = views[st.a](k), [eb, lb] = views[st.b](k), t = ease(st.t); eye.fromArray(ea).lerp(e2.fromArray(eb), t); look.fromArray(la).lerp(l2.fromArray(lb), t);
    const f = jump ? 1 : 1 - Math.exp(-dt * 5.5); sE.lerp(eye, f); sL.lerp(look, f); lean[0] += ((pt.x < 2 ? pt.x : 0) - lean[0]) * f * .5; lean[1] += ((pt.x < 2 ? pt.y : 0) - lean[1]) * f * .5;
    const d = sE.distanceTo(sL); C.position.set(sE.x + lean[0] * d * .035, sE.y, sE.z - lean[1] * d * .035); const inner = shape !== 'map'; if (inner && shape !== 'doors' && shape !== 'room' && !opt.calm) { const a = Math.sin(T * .16) * .1, X = C.position.x - sL.x, Z = C.position.z - sL.z; C.position.x = sL.x + X * Math.cos(a) + Z * Math.sin(a); C.position.z = sL.z - X * Math.sin(a) + Z * Math.cos(a); } C.lookAt(sL); halo.visible = shape === 'doors'; halo.material.uniforms.o.value = st.b === 'doors2' ? Math.min(1, Math.max(0, st.t - .5) * 3) : 0; if (shape === 'doors') { lamp.position.set(0, 9, -DOORS * GAP + 2); lamp.intensity = 260; } else if (shape === 'ring') { lamp.position.set(0, 9, 2); lamp.intensity = 10; } else if (shape === 'room') { lamp.position.set(0, 13, 0); lamp.intensity = 120; } else lamp.intensity = 0; hang.visible = shape === 'room' && u.uP.value > .8; if (hang.visible) { const q = Math.min(1, (u.uP.value - .8) * 5); hang.position.y = (1 - q) * 9; } C.near = d * .1; C.far = d * 3 + 200; C.updateProjectionMatrix(); S.fog.near = d * 1.15; S.fog.far = d * 2.5;
    if (!told) u.uSpin.value += dt * .018 * st.spin * (1 - Math.min(1, st.p * 3)); if (!told) u.uP.value += (Math.min(1, st.p * 1.01) - u.uP.value) * (jump && shape === 'map' || opt.calm ? 1 : shape === 'map' ? 1 - Math.exp(-dt * 7) : Math.min(1, dt * .9 * (1.15 - u.uP.value) / Math.max(.001, 1 - u.uP.value))); u.uIn.value = Math.min(1, u.uIn.value + dt / (opt.calm ? .01 : 2.8));
    uG.value = told ? 1 : u.uP.value; { const z = Math.max(0, 1 - uG.value * 6); gar.visible = z > .01; gar.scale.setScalar(Math.max(.001, z)); gar.position.y = -(1 - z) * 2; gar.rotation.y = u.uSpin.value; gar.children.forEach((q, i) => { q.visible = i < 1 || d < 90; }); flame.scale.set(1, 1 + Math.sin(T * 9) * .03, 1); }
    let on = 0; if (pt.x < 2 && !phone && shape !== 'doors' && shape !== 'room') { ray.setFromCamera(pt, C); if (ray.ray.intersectPlane(pl, hit) && d < 90) { on = 1; if (press < .02) u.uM.value.copy(hit); u.uM.value.lerp(hit, 1 - Math.exp(-dt * 9)); } } press += (on - press) * (1 - Math.exp(-dt * 4)); u.uPress.value = press;
    drop += (st.mine - drop) * (jump ? 1 : 1 - Math.exp(-dt * 3.4)); mine.visible = drop > .01; if (mine.visible) { const q = 1 - drop; mine.position.set(k < 1 ? 0 : 4.6, q * 26 + Math.sin(T * .9) * .12 + .9, k < 1 ? 0 : .2); { mine.rotation.order = 'YXZ'; if (shape === 'ring') { mine.scale.setScalar(k < 1 ? 1.15 : 1.3); mine.position.set(0, 3.5 + Math.sin(T * .9) * .14 + q * 22, 0); mine.rotation.set(1.2, -.12 + q * 5, 0); } else if (shape === 'doors') { mine.scale.setScalar(1.02); mine.position.set(k < 1 ? 0 : .3, (k < 1 ? 8.2 : 6.6) + Math.sin(T * .9) * .16 - q * 3, -(DOORS - 1) * GAP + 5 - q * 16); mine.rotation.set(1.42, 0, .1 + Math.sin(T * .5) * .05 + q * 2); } else { mine.rotation.order = 'XYZ'; mine.scale.setScalar(1); mine.rotation.set(.42 + q * 2.2, -.24 + q * 3 + Math.sin(T * .5) * .05, .05 + q); } } }
    const s = Math.min(d * .82, 135); if (inner) sun.position.set(sL.x - s * .72, sL.y + s * 1.05, sL.z + s * .8); else sun.position.set(sL.x - s * .9, s * 1.02, sL.z - s * .62); sun.target.position.copy(sL); const cs = sun.shadow.camera; cs.left = cs.bottom = -s; cs.right = cs.top = s; cs.near = .1; cs.far = s * 3.4; cs.updateProjectionMatrix(); sun.shadow.normalBias = .02 + d * .0006;
    // The sun barely moves when nothing else does, so its shadows are redrawn every third frame at rest.
    const busy = going || u.uIn.value < 1 || Math.abs(st.p - u.uP.value) > .001 || sE.distanceTo(eye) > d * .004 || drop > .01 && drop < .995 || press > .02; if (jump || busy || !(tick++ % 3)) R.shadowMap.needsUpdate = true;
    const still = few && u.uP.value > .9995, close = !told && d < 62 && u.uP.value < .002, stop = told && (sA % 1 < .002 || sA % 1 > .998) ? made[TALE[Math.round(sA)]][3] : N, rest = stop <= 5000; near.instanceCount = rest ? stop : still ? few : NEAR; books.geometry = close || still || rest ? near : g;
    // While things move the edges are drawn afresh eight times a second, as if repainted by hand; at rest the paint is dry.
    if (!opt.calm && (going || u.uIn.value < 1 || Math.abs(st.p - u.uP.value) > .001 || sE.distanceTo(eye) > d * .004 || drop > .01 && drop < .995)) pu.boil.value = Math.floor(T * 8) % 64;
    R.setRenderTarget(rt); R.render(S, C); tris = R.info.render.triangles; R.setRenderTarget(null); R.shadowMap.needsUpdate = false; R.render(pS, pC);
  }
  resize(); { const [e, l] = views.hero(W / H); sE.fromArray(e); sL.fromArray(l); }
  R.shadowMap.autoUpdate = false;
  // Shaders are prepared in the background, so the page never freezes while they are.
  R.debug.checkShaderErrors = !!opt.debug; const warm = () => Promise.race([(() => { R.setRenderTarget(rt); const q = R.compileAsync(S, C); R.setRenderTarget(null); return Promise.all([q, R.compileAsync(pS, pC)]).catch(() => { }); })(), new Promise(r => setTimeout(r, 6000))]);
  return { warm, st, frame, resize, name, form, photos, pick, step: TAU / ROOM.n, count: k => made[k]?.[3], prep: () => { const k = TALE.find(k => !made[k]); if (k) build(k); return !!k; }, pointer: (x, y) => pt.set(x, y), away: () => pt.set(9, 9), settle: () => { u.uIn.value = 1; }, lighter() { ratio = Math.max(.8, ratio * .8); R.setPixelRatio(ratio); if (sun.shadow.mapSize.x > 1024) { sun.shadow.mapSize.setScalar(1024); sun.shadow.map?.dispose(); sun.shadow.map = null; } resize(); return ratio; }, cover: cv, info: () => ({ books: N, tris, ratio, gpu: (() => { const x = R.getContext(), e = x.getExtension('WEBGL_debug_renderer_info'); return e ? x.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; })() }) };
}
