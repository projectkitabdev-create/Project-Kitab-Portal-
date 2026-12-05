import type { CardStyle } from './card';

/**
 * The member card's front as a full-screen story image (1080 x 1920, the size Instagram Stories
 * use), drawn with Canvas 2D so it needs no library and no server.
 *
 * Privacy: it never carries the member ID or the verification code. The photo is only included
 * when the member asks for it.
 *
 * Instagram keeps roughly the top 250px and the bottom 340px for its own controls, so the card
 * and the caption sit between those bands.
 */
export type StoryCard = {
  style: CardStyle;
  name: string;
  roleLine: string;
  departments: { name: string; colour: string }[];
  memberSince: string | null;
  photoUrl: string | null;
};

const W = 1080;
const H = 1920;
const SANS = '"Atkinson Hyperlegible Next Variable", "Segoe UI", system-ui, sans-serif';
const DISPLAY = '"Newsreader Variable", Georgia, serif';
const SCRIPT = '"Homemade Apple", cursive';
const INK = '#0b2234';
const TEAL_INK = '#0f5a6b';
const SOFT = '#4f6470';

function loadImage(src: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (cors && !src.startsWith('blob:') && !src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Breaks text into at most `max` lines that fit `width`; the last line is cut with an ellipsis. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else { out.push(line); line = w; }
  }
  if (line) out.push(line);
  if (out.length > max) {
    const kept = out.slice(0, max);
    let last = kept[max - 1];
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    kept[max - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return out;
}

function initialsOf(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('') || 'PK';
}

function monthYear(v: string | null) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' }).format(d);
}

/** The wordmark is dark ink on transparent; this tints it to any colour. */
function tinted(img: HTMLImageElement, colour: string, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  x.drawImage(img, 0, 0, w, h);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = colour;
  x.fillRect(0, 0, w, h);
  return c;
}

/** The photo (cover-cropped) or the member's initials, clipped to the current path. */
function drawPortrait(ctx: CanvasRenderingContext2D, photo: HTMLImageElement | null, name: string,
  x: number, y: number, size: number, bg: string, initialsColour: string) {
  ctx.save();
  ctx.clip();
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, size, size);
  if (photo) {
    const s = Math.max(size / photo.naturalWidth, size / photo.naturalHeight);
    const w = photo.naturalWidth * s, h = photo.naturalHeight * s;
    ctx.drawImage(photo, x + (size - w) / 2, y + (size - h) / 2, w, h);
  } else {
    ctx.fillStyle = initialsColour;
    ctx.font = `600 ${Math.round(size * 0.36)}px ${DISPLAY}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(initialsOf(name), x + size / 2, y + size / 2 + size * 0.02);
  }
  ctx.restore();
}

/** Name, role, department swatches, member-since and the tagline, centred under `top`. */
function drawDetails(ctx: CanvasRenderingContext2D, d: StoryCard, cx: number, top: number, width: number, bottom: number) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.font = `600 76px ${DISPLAY}`;
  const nameLines = lines(ctx, d.name, width, 2);
  let y = top + 70;
  for (const l of nameLines) { ctx.fillText(l, cx, y); y += 78; }
  ctx.fillStyle = TEAL_INK;
  ctx.font = `700 34px ${SANS}`;
  ctx.fillText(lines(ctx, d.roleLine, width, 1)[0] ?? '', cx, y + 4);
  y += 62;

  // Department swatches: small squares only, never a fill.
  ctx.font = `400 30px ${SANS}`;
  const items = d.departments.slice(0, 3).map((x) => ({ ...x, w: 26 + 12 + Math.min(ctx.measureText(x.name).width, width / 2) }));
  const gap = 36;
  let row: typeof items = [];
  const rows: (typeof items)[] = [];
  for (const it of items) {
    const rowW = row.reduce((a, r) => a + r.w, 0) + gap * row.length + it.w;
    if (row.length && rowW > width) { rows.push(row); row = []; }
    row.push(it);
  }
  if (row.length) rows.push(row);
  for (const r of rows.slice(0, 2)) {
    let x = cx - (r.reduce((a, it) => a + it.w, 0) + gap * (r.length - 1)) / 2;
    for (const it of r) {
      ctx.fillStyle = it.colour;
      roundRect(ctx, x, y - 22, 22, 22, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#33434d'; ctx.textAlign = 'left';
      ctx.fillText(lines(ctx, it.name, it.w - 38, 1)[0] ?? '', x + 34, y);
      x += it.w + gap;
    }
    ctx.textAlign = 'center';
    y += 46;
  }

  // Foot: a rule, member since, the tagline.
  const since = monthYear(d.memberSince);
  const footTop = Math.max(y + 10, bottom - 150);
  ctx.strokeStyle = 'rgba(11,34,52,0.16)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(cx - width / 2, footTop); ctx.lineTo(cx + width / 2, footTop); ctx.stroke();
  if (since) { ctx.fillStyle = SOFT; ctx.font = `400 30px ${SANS}`; ctx.fillText(`Member since ${since}`, cx, footTop + 52); }
  ctx.fillStyle = TEAL_INK; ctx.font = `400 34px ${SCRIPT}`;
  ctx.fillText('har haath mein kitab', cx, footTop + 120);
}

/** The Sun halo card: a teal sky with the gold-foil rays around the portrait, paper below. */
function drawSun(ctx: CanvasRenderingContext2D, d: StoryCard, photo: HTMLImageElement | null, wordmark: HTMLImageElement | null,
  x: number, y: number, w: number, h: number) {
  const r = 48;
  const skyH = Math.round(h * 0.52);
  ctx.save();
  roundRect(ctx, x, y, w, h, r); ctx.clip();
  ctx.fillStyle = '#f7f3e8'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#0e4b5b'; ctx.fillRect(x, y, w, skyH);

  // Jaali lattice, faint, kept inside the sky.
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, skyH); ctx.clip();
  ctx.strokeStyle = 'rgba(153,211,222,0.2)'; ctx.lineWidth = 1.5;
  const step = 40;
  for (let gx = x; gx < x + w + step; gx += step) {
    for (let gy = y; gy < y + skyH + step; gy += step) {
      ctx.beginPath();
      ctx.moveTo(gx + step / 2, gy); ctx.lineTo(gx + step, gy + step / 2); ctx.lineTo(gx + step / 2, gy + step); ctx.lineTo(gx, gy + step / 2);
      ctx.closePath(); ctx.stroke();
    }
  }
  ctx.restore();
  const cx = x + w / 2;
  const sunR = w * 0.29;
  const sunY = y + skyH * 0.58;
  const glow = ctx.createRadialGradient(cx, sunY, sunR * 0.5, cx, sunY, sunR * 1.5);
  glow.addColorStop(0, '#0e4b5b'); glow.addColorStop(1, 'rgba(14,75,91,0)');
  ctx.fillStyle = glow; ctx.fillRect(x, y, w, skyH);

  if (wordmark) ctx.drawImage(tinted(wordmark, '#ffffff', 240, 68), cx - 120, y + 40, 240, 68);

  // Sun rays in hot-foil gold: 24 wedges of 5 degrees in the ring between 80% and 100% of the radius.
  const foil = ctx.createLinearGradient(cx - sunR, sunY - sunR, cx + sunR, sunY + sunR);
  [['#8d6214', 0], ['#e9c25a', 0.18], ['#fff3c2', 0.26], ['#d8a838', 0.36], ['#7e560f', 0.5], ['#e7bd52', 0.66], ['#fff0b8', 0.74], ['#b98a2a', 0.86], ['#8d6214', 1]]
    .forEach(([c, s]) => foil.addColorStop(s as number, c as string));
  ctx.fillStyle = foil;
  for (let i = 0; i < 24; i++) {
    const a0 = (i * 15 - 90) * Math.PI / 180, a1 = a0 + 5 * Math.PI / 180;
    ctx.beginPath();
    ctx.arc(cx, sunY, sunR, a0, a1);
    ctx.arc(cx, sunY, sunR * 0.8, a1, a0, true);
    ctx.closePath(); ctx.fill();
  }
  const pr = w * 0.23;
  ctx.beginPath(); ctx.arc(cx, sunY, pr, 0, Math.PI * 2);
  drawPortrait(ctx, photo, d.name, cx - pr, sunY - pr, pr * 2, '#135d6f', 'rgba(255,255,255,0.6)');
  ctx.beginPath(); ctx.arc(cx, sunY, pr - 4.5, 0, Math.PI * 2);
  ctx.strokeStyle = '#d4a33a'; ctx.lineWidth = 9; ctx.stroke();

  drawDetails(ctx, d, cx, y + skyH, w - 120, y + h - 30);
  ctx.restore();
}

/** The Torn sheet card: a teal frame holding a sheet of paper with a square portrait. */
function drawTorn(ctx: CanvasRenderingContext2D, d: StoryCard, photo: HTMLImageElement | null, wordmark: HTMLImageElement | null,
  x: number, y: number, w: number, h: number) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 48); ctx.clip();
  ctx.fillStyle = '#0c4352'; ctx.fillRect(x, y, w, h);
  const m = 44;
  const sx = x + m, sy = y + 96, sw = w - m * 2, sh = h - 96 - m;
  // A slightly uneven edge, so the paper reads as torn rather than cut.
  ctx.beginPath();
  const jag = (i: number) => Math.sin(i * 1.7) * 3 + Math.sin(i * 4.3) * 2;
  ctx.moveTo(sx, sy);
  for (let i = 0; i <= 60; i++) ctx.lineTo(sx + (sw * i) / 60, sy + jag(i));
  for (let i = 0; i <= 90; i++) ctx.lineTo(sx + sw + jag(i + 7), sy + (sh * i) / 90);
  for (let i = 60; i >= 0; i--) ctx.lineTo(sx + (sw * i) / 60, sy + sh + jag(i + 3));
  for (let i = 90; i >= 0; i--) ctx.lineTo(sx + jag(i + 11), sy + (sh * i) / 90);
  ctx.closePath();
  ctx.fillStyle = '#f3ecdc'; ctx.fill();

  const cx = x + w / 2;
  if (wordmark) ctx.drawImage(tinted(wordmark, INK, 220, 62), cx - 110, sy + 44, 220, 62);
  const ps = w * 0.5;
  const py = sy + 140;
  roundRect(ctx, cx - ps / 2, py, ps, ps, 14);
  drawPortrait(ctx, photo, d.name, cx - ps / 2, py, ps, '#e2dccb', 'rgba(11,34,52,0.45)');
  drawDetails(ctx, d, cx, py + ps, sw - 100, sy + sh - 20);
  ctx.restore();
}

/** Draws the story image and returns it as a PNG. Falls back to initials if the photo cannot be drawn. */
export async function renderStoryImage(d: StoryCard, includePhoto: boolean): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`600 76px ${DISPLAY}`), document.fonts.load(`700 34px ${SANS}`),
    document.fonts.load(`400 34px ${SCRIPT}`), document.fonts.load(`600 52px ${DISPLAY}`), document.fonts.load(`400 36px ${SANS}`)
  ]).catch(() => undefined);
  const [photo, wordmark] = await Promise.all([
    includePhoto && d.photoUrl ? loadImage(d.photoUrl, true) : Promise.resolve(null),
    loadImage('/brand/wordmark.png', false)
  ]);

  const draw = (portrait: HTMLImageElement | null) => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    // Night sky over the city, the portal's own colours.
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#05131c'); sky.addColorStop(0.55, '#0b3343'); sky.addColorStop(1, '#0e4b5b');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.15 + rand() * 0.45})`;
      ctx.beginPath(); ctx.arc(rand() * W, rand() * H * 0.6, 1 + rand() * 2, 0, Math.PI * 2); ctx.fill();
    }

    const cw = 780, ch = 1170, cx = (W - cw) / 2, cy = 300;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24;
    roundRect(ctx, cx, cy, cw, ch, 48); ctx.fillStyle = '#0e4b5b'; ctx.fill();
    ctx.restore();
    if (d.style === 'torn_sheet') drawTorn(ctx, d, portrait, wordmark, cx, cy, cw, ch);
    else drawSun(ctx, d, portrait, wordmark, cx, cy, cw, ch);

    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff'; ctx.font = `600 52px ${DISPLAY}`;
    ctx.fillText('Proud member of Project Kitab', W / 2, cy + ch + 110);
    ctx.fillStyle = '#9fd3de'; ctx.font = `400 36px ${SANS}`;
    ctx.fillText('Har Haath Mein Kitab', W / 2, cy + ch + 170);
    return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
  };

  try {
    return await draw(photo);
  } catch {
    // A photo served without permission to reuse it "taints" the canvas; draw initials instead.
    return draw(null);
  }
}
