import { useEffect, useRef, useState } from 'react';
import { rpc, useAction } from '../lib/data';
import { drawPaper, kindOf, letterStart, paperSize, toPdf, type Signer } from '../lib/certificate';
import { Drawer } from './Drawer';
import { Field, Notice } from './Ui';
import '../styles/hr-tools.css';

const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00:00`));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/**
 * Fills a requested certificate or letter with the name, the exact verified hours and the date, and
 * saves it as a PDF to be signed. Saving marks the request Preparing on the server first, which also
 * refuses it while a conduct note holds the member's certificates.
 */
export function CertificateMaker({ request, who, hours, onClose, onSaved }: {
  request: { request_id: string; member_id: string; certificate_title: string; required_signatory: string };
  who: string; hours: number; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const title = request.certificate_title;
  const kind = kindOf(title);
  const h = String(Number(hours));
  const roles = request.required_signatory.split(' and ');
  const [name, setName] = useState(who);
  const [date, setDate] = useState(today);
  const [signers, setSigners] = useState<Signer[]>(() => (request.required_signatory.startsWith('The board') ? ['Executive Council'] : roles.slice(0, 2)).map((role) => ({ name: '', role })));
  const [body, setBody] = useState(() => letterStart(title, who, h));
  const [fits, setFits] = useState(true);
  const [drawError, setDrawError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const action = useAction(onSaved);
  const paper = { kind, title, name: name.trim(), hours: h, body: body.trim(), date: date ? day(date) : '', signers: signers.map((s) => ({ name: s.name.trim(), role: s.role.trim() })) };
  const draft = JSON.stringify(paper);

  useEffect(() => {
    let live = true;
    // Drawn off screen and copied over, so two quick edits can never draw into each other.
    const t = window.setTimeout(() => {
      const next = document.createElement('canvas');
      drawPaper(next, JSON.parse(draft)).then((ok) => {
        const c = canvas.current;
        if (!live || !c) return;
        c.width = next.width; c.height = next.height; c.getContext('2d')!.drawImage(next, 0, 0);
        setFits(ok); setDrawError(false);
      }, () => { if (live) setDrawError(true); });
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [draft]);

  const unfinished = kind === 'letter' && /\[[^\]]*\]/.test(body);
  const save = () => void action.run(async () => {
    const page = document.createElement('canvas');
    await drawPaper(page, paper);
    const pdf = await toPdf(page);
    await rpc('hr_update_volunteering_certificate', { p_request_id: request.request_id, p_status: 'preparing', p_signatory_name: '', p_dispatch_method: '', p_note: '' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(pdf);
    a.download = `${title} ${request.member_id}.pdf`.replace(/[^A-Za-z0-9.-]+/g, '-');
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }, 'PDF saved. Have it signed, send it, then mark it dispatched.');
  const setSigner = (i: number, patch: Partial<Signer>) => setSigners((all) => all.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const { w, h: tall } = paperSize(kind);

  return (
    <Drawer label={`Make the ${kind}`} onClose={onClose} className="cert-drawer">
      <button type="button" className="btn btn-secondary drawer-close" onClick={onClose}>Close<span className="visually-hidden"> the {kind} maker</span></button>
      <h2>{title}: {who}</h2>
      <Notice notice={action.notice} />
      {drawError && <p className="notice notice-error">The preview could not be drawn. Check your connection and open this again.</p>}
      <canvas ref={canvas} className="cert-preview" width={w} height={tall} role="img" aria-label={`Preview of the ${kind} for ${name}`} />
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="form-row">
          <Field label="Name on it"><input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></Field>
          <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        </div>
        <p className="muted">{h} verified hours, from the portal’s record.</p>
        {kind === 'letter' && (
          <Field label="The letter" hint="Replace the part in [square brackets]. If you change the name above, change it here too.">
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={10} maxLength={3000} required />
          </Field>
        )}
        {signers.map((s, i) => (
          <div className="form-row" key={i}>
            <Field label={signers.length > 1 ? `Signer ${i + 1}` : 'Who will sign it'}><input type="text" value={s.name} onChange={(e) => setSigner(i, { name: e.target.value })} maxLength={80} required /></Field>
            <Field label={signers.length > 1 ? `Signer ${i + 1}’s role` : 'Their role'}><input type="text" value={s.role} onChange={(e) => setSigner(i, { role: e.target.value })} maxLength={80} required /></Field>
          </div>
        ))}
        <p className="muted">The line above each name stays blank for them to sign.</p>
        {!fits && <p className="notice notice-error">This letter is too long for one page. Shorten it.</p>}
        {unfinished && <p className="notice notice-info">Replace the part in [square brackets] before you save it.</p>}
        <button type="submit" className="btn btn-primary" disabled={action.busy || !fits || unfinished || drawError}>Save as PDF</button>
      </form>
    </Drawer>
  );
}
