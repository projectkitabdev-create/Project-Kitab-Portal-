/**
 * Draws certificates and letters on an A4 page and saves them as a PDF, all in the browser: nothing
 * is uploaded and no outside service is used. The signature line is always left blank. The person
 * named below it signs the page themselves; the portal never puts a signature on for them.
 */
/**
 * Off until the owner says so (1 Jan 2027): the new certificate carries Project Kitab's registration
 * number, which is still being processed. Add the number to the page before turning this on.
 */
export const CERTIFICATES_ON: boolean = false;

export type Signer = { name: string; role: string };
export type Paper = {
  kind: 'certificate' | 'letter';
  title: string; name: string; hours: string;
  /** Letters only: the paragraphs, as HR edited them. */
  body: string;
  date: string; signers: Signer[];
};

const NAVY = '#0b2234', GOLD = '#f5b800', PAPER = '#fffdf7', INK = '#1b2c3a', SOFT = '#566673';
const SANS = '"Archivo Variable", "Segoe UI", system-ui, sans-serif';
const SERIF = 'Newsreader, Georgia, serif';
/** A4 at 200 dots an inch, sharp enough to print. */
const LONG = 2339, SHORT = 1654;

export const paperSize = (kind: Paper['kind']) => (kind === 'certificate' ? { w: LONG, h: SHORT } : { w: SHORT, h: LONG });

/** Letters carry the word in their title; everything else is a certificate. */
export const kindOf = (title: string): Paper['kind'] => (/letter/i.test(title) ? 'letter' : 'certificate');

/** What a letter starts as. The part in [square brackets] is for HR to write: nothing true can be guessed. */
export function letterStart(title: string, name: string, hours: string): string {
  const opening = /recommendation/i.test(title)
    ? `It is my pleasure to recommend ${name}, who volunteers with Project Kitab.`
    : `On behalf of Project Kitab, I thank ${name} for their volunteering with us.`;
  const close = /recommendation/i.test(title) ? `I recommend ${name} with confidence and wish them well.` : `We are grateful to ${name} and proud to have them with us.`;
  return `${opening}\n\n${name} has completed ${hours} verified hours of volunteering with us.\n\n[Write two or three sentences about what they did and what they did well.]\n\n${close}`;
}

let logo: Promise<HTMLImageElement> | null = null;
function wordmark(): Promise<HTMLImageElement> {
  logo ??= new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => { logo = null; reject(new Error('CERTIFICATE_LOGO_MISSING')); };
    i.src = '/brand/wordmark.png';
  });
  return logo;
}

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && g.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

/** Shrinks a one-line text until it fits, so a long name never runs off the page. */
function fit(g: CanvasRenderingContext2D, text: string, font: (size: number) => string, size: number, width: number): void {
  let s = size;
  do { g.font = font(s); s -= 4; } while (s > 30 && g.measureText(text).width > width);
}

function signatures(g: CanvasRenderingContext2D, signers: Signer[], right: number, y: number, width: number) {
  const gap = 90;
  signers.forEach((s, i) => {
    const x = right - (signers.length - i) * width - (signers.length - 1 - i) * gap;
    g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + width, y); g.stroke();
    g.textAlign = 'left'; g.fillStyle = INK;
    fit(g, s.name, (z) => `650 ${z}px ${SANS}`, 38, width); g.fillText(s.name, x, y + 54);
    g.fillStyle = SOFT; fit(g, s.role, (z) => `400 ${z}px ${SANS}`, 32, width); g.fillText(s.role, x, y + 98);
  });
}

/** Draws the page. Returns false when a letter is too long for one page. */
export async function drawPaper(canvas: HTMLCanvasElement, p: Paper): Promise<boolean> {
  const { w, h } = paperSize(p.kind);
  const [mark] = await Promise.all([wordmark(), document.fonts.load(`600 40px ${SERIF}`, p.name || 'A'), document.fonts.load(`400 40px ${SANS}`)]);
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
  const band = p.kind === 'certificate' ? 290 : 250;
  g.fillStyle = NAVY; g.fillRect(0, 0, w, band);
  g.fillStyle = GOLD; g.fillRect(0, band, w, 14);
  const m = p.kind === 'certificate' ? 170 : 150;
  const mh = band - 90;
  g.drawImage(mark, m, 45, (mh * mark.width) / mark.height, mh);
  g.textBaseline = 'alphabetic'; g.textAlign = 'right'; g.fillStyle = '#ffffff';
  g.font = `600 ${p.kind === 'certificate' ? 50 : 40}px ${SERIF}`;
  g.fillText('har haath mein kitab', w - m, band / 2 + 16);
  g.textAlign = 'left';

  if (p.kind === 'certificate') {
    g.fillStyle = NAVY; fit(g, p.title, (z) => `600 ${z}px ${SERIF}`, 108, w - 2 * m); g.fillText(p.title, m, 560);
    g.fillStyle = SOFT; g.font = `400 44px ${SANS}`; g.fillText('This is given to', m, 710);
    g.fillStyle = NAVY; fit(g, p.name, (z) => `600 ${z}px ${SERIF}`, 140, w - 2 * m); g.fillText(p.name, m, 880);
    g.fillStyle = GOLD; g.fillRect(m, 925, 260, 10);
    g.fillStyle = INK; g.font = `400 46px ${SANS}`;
    wrap(g, `for ${p.hours} verified hours of volunteering with Project Kitab.`, w - 2 * m).forEach((l, i) => g.fillText(l, m, 1050 + i * 66));
    g.fillStyle = INK; g.font = `400 40px ${SANS}`; g.fillText(p.date, m, h - 200);
    g.fillStyle = SOFT; g.font = `400 32px ${SANS}`; g.fillText('Date', m, h - 152);
    signatures(g, p.signers, w - m, h - 250, 560);
    return true;
  }

  g.fillStyle = SOFT; g.font = `400 34px ${SANS}`; g.fillText(p.date, m, 380);
  g.fillStyle = NAVY; fit(g, p.title, (z) => `600 ${z}px ${SERIF}`, 76, w - 2 * m); g.fillText(p.title, m, 500);
  const top = 620, bottom = h - 430;
  let size = 38, lines: string[] = [];
  for (; size >= 28; size -= 2) {
    g.font = `400 ${size}px ${SANS}`; lines = wrap(g, p.body, w - 2 * m);
    if (top + lines.length * size * 1.55 <= bottom) break;
  }
  const fits = size >= 28;
  if (!fits) { size = 28; g.font = `400 28px ${SANS}`; }
  g.fillStyle = INK;
  lines.forEach((l, i) => { const y = top + i * size * 1.55; if (y <= bottom) g.fillText(l, m, y); });
  signatures(g, p.signers, m + p.signers.length * 560 + (p.signers.length - 1) * 90, h - 230, 560);
  return fits;
}

/** A one-page A4 PDF holding the drawn page. */
export async function toPdf(canvas: HTMLCanvasElement): Promise<Blob> {
  const image = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('CERTIFICATE_NOT_MADE'))), 'image/jpeg', 0.93));
  const jpeg = new Uint8Array(await image.arrayBuffer());
  const wide = canvas.width > canvas.height;
  const [pw, ph] = wide ? [841.89, 595.28] : [595.28, 841.89];
  const draw = `q ${pw} 0 0 ${ph} 0 0 cm /P Do Q`;
  const enc = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = []; const at: number[] = []; let size = 0;
  const add = (x: string | Uint8Array<ArrayBuffer>) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const object = (body: string) => { at.push(size); add(`${at.length} 0 obj\n${body}`); };
  add('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /P 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
  object(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
  add(jpeg); add('\nendstream\nendobj\n');
  object(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
  const xref = size;
  add(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
