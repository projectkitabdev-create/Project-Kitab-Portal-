import { rpc } from './data';
import { downloadImage } from './messageFiles';

/**
 * The yearly chat log (migration 8640): every conversation in one HTML file that opens in any
 * browser. Pictures that are about to be deleted are put inside the file.
 */
type Row = {
  messageId: string; parentId: string | null; channel: string; authorId: string; author: string; at: string;
  title: string | null; text: string; hiddenReason: string | null; images: string[]; toDelete: boolean;
  edits: { text: string; replacedAt: string }[];
};
export type ExportResult = { exportId: string; messages: number; missingImages: number };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso));

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export async function downloadChatLog(progress: (done: number, total: number) => void): Promise<ExportResult> {
  const begun = await rpc<{ exportId: string; total: number }>('begin_chat_export');
  const parts: BlobPart[] = [
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Project Kitab chat log</title>' +
    '<style>body{font:15px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem}article{border-top:1px solid #ddd;padding:.6rem 0}' +
    'article.reply{margin-left:2rem}small{color:#555}img{max-width:100%;height:auto}.hidden{color:#8a1c1c}p{white-space:pre-wrap;margin:.2rem 0}</style>' +
    `<h1>Project Kitab chat log</h1><p>Made ${esc(when(new Date().toISOString()))}. Confidential: it holds every conversation, hidden messages included.</p>`
  ];
  let after: string | null = null, channel = '', done = 0, missing = 0;
  do {
    const page: { rows: Row[]; next: string | null } = await rpc('chat_export_page', { p_export: begun.exportId, p_after: after });
    for (const r of page.rows) {
      let html = '';
      if (r.channel !== channel) { channel = r.channel; html += `<h2>${esc(channel)}</h2>`; }
      html += `<article${r.parentId ? ' class="reply"' : ''}><small>${esc(r.author)} (${esc(r.authorId)}) · ${esc(when(r.at))}${r.parentId ? ' · reply' : ''}</small>`;
      if (r.title) html += `<p><b>Announcement: ${esc(r.title)}</b></p>`;
      html += `<p>${esc(r.text)}</p>`;
      if (r.hiddenReason) html += `<p class="hidden">Hidden by a moderator: ${esc(r.hiddenReason)}</p>`;
      for (const e of r.edits) html += `<p><small>Before the edit of ${esc(when(e.replacedAt))}: ${esc(e.text)}</small></p>`;
      for (const path of r.images ?? []) {
        if (r.toDelete) {
          const blob = await downloadImage(path);
          if (blob) html += `<img alt="Picture" src="${await dataUrl(blob)}">`;
          else { missing += 1; html += '<p><small>A picture could not be read.</small></p>'; }
        } else html += '<p><small>Picture: kept in the portal.</small></p>';
      }
      parts.push(html + '</article>');
    }
    done += page.rows.length;
    progress(done, begun.total);
    after = page.next;
  } while (after);
  const url = URL.createObjectURL(new Blob(parts, { type: 'text/html' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `kitab-chat-log-${new Date().toISOString().slice(0, 10)}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { exportId: begun.exportId, messages: done, missingImages: missing };
}
