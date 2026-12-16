import { type ReactNode } from 'react';

/**
 * Message formatting (docs/MESSAGING-2.md): *bold*, _italic_, `code`, lines starting "- " or
 * "1. " as lists. Builds React nodes only; no HTML from the message is ever interpreted.
 */

/** Highlights @names; "@all" counts only as a word of its own. */
function mentions(text: string, names: string[], key: string): ReactNode {
  if (names.length === 0 || !text.includes('@')) return text;
  const esc = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
  const parts = text.split(new RegExp(`(@(?:${esc.join('|')}))`, 'g'));
  return parts.map((p, i) => (i % 2 === 1 && !(p === '@all' && /^\w/.test(parts[i + 1] ?? '')) ? <span key={`${key}-${i}`} className="msg-at">{p}</span> : p));
}

// Code first, so marks inside it stay literal. Bold and italic need a non-space inside their marks
// and no letter or digit hugging the outside, so snake_case and 2*3*4 are left alone.
const INLINE = /(`[^`\n]+`)|(?<![\p{L}\p{N}])(\*(?=\S)[^*\n]*?(?<=\S)\*|_(?=\S)[^_\n]*?(?<=\S)_)(?![\p{L}\p{N}])/u;

function inline(text: string, names: string[], key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text, i = 0;
  for (let m = INLINE.exec(rest); m; m = INLINE.exec(rest)) {
    if (m.index > 0) out.push(<span key={`${key}-t${i}`}>{mentions(rest.slice(0, m.index), names, `${key}-${i}`)}</span>);
    const hit = m[0], body = hit.slice(1, -1);
    out.push(hit[0] === '`' ? <code key={`${key}-c${i}`}>{body}</code>
      : hit[0] === '*' ? <strong key={`${key}-b${i}`}>{inline(body, names, `${key}-b${i}`)}</strong>
      : <em key={`${key}-e${i}`}>{inline(body, names, `${key}-e${i}`)}</em>);
    rest = rest.slice(m.index + hit.length); i++;
  }
  if (rest) out.push(<span key={`${key}-end`}>{mentions(rest, names, `${key}-end`)}</span>);
  return out;
}

const BULLET = /^\s*[-•]\s+/, NUMBER = /^\s*\d{1,2}[.)]\s+/;

export function formatMessage(text: string, names: string[]): ReactNode {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const mark = BULLET.test(lines[i]) ? BULLET : NUMBER.test(lines[i]) ? NUMBER : null;
    if (mark) {
      const items: string[] = [];
      while (i < lines.length && mark.test(lines[i])) items.push(lines[i++].replace(mark, ''));
      const List = mark === BULLET ? 'ul' : 'ol';
      out.push(<List key={i} className="msg-md-list">{items.map((t, n) => <li key={n}>{inline(t, names, `${i}-${n}`)}</li>)}</List>);
      continue;
    }
    const plain: string[] = [];
    while (i < lines.length && !BULLET.test(lines[i]) && !NUMBER.test(lines[i])) plain.push(lines[i++]);
    out.push(<span key={i}>{inline(plain.join('\n'), names, String(i))}</span>);
  }
  return out;
}
