import { useEffect, useRef, useState } from 'react';
import { rpc, type useAction } from '../lib/data';
import { coverUrl, loadCovers, removeCover, saveCover } from '../lib/driveCover';

/** Loads the drives' photos, and whether this member may change them. */
export function useDriveCovers(paths: (string | null | undefined)[]): boolean {
  const [canSet, setCanSet] = useState(false);
  const [, redraw] = useState(0);
  const key = paths.filter(Boolean).join('|');
  useEffect(() => {
    let live = true;
    rpc<boolean>('can_set_drive_cover').then((yes) => { if (live) setCanSet(yes === true); }, () => undefined);
    return () => { live = false; };
  }, []);
  useEffect(() => {
    let live = true;
    loadCovers(key.split('|')).then((fresh) => { if (live && fresh) redraw((n) => n + 1); }, () => undefined);
    return () => { live = false; };
  }, [key]);
  return canSet;
}

export function DriveCover({ path }: { path: string | null | undefined }) {
  const url = coverUrl(path);
  return url ? <img className="dcover" src={url} alt="" width={1200} height={800} loading="lazy" /> : null;
}

export function DriveCoverTools({ id, title, path, action }: { id: string; title: string; path: string | null | undefined; action: ReturnType<typeof useAction> }) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setWorking(true);
    await action.run(() => saveCover(id, file), 'Photo saved.');
    setWorking(false);
  };
  const of = <span className="visually-hidden"> for {title}</span>;
  return (
    <div className="dcover-tools">
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label={`Photo for ${title}`}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void pick(file); }} />
      <button type="button" className="btn btn-text" disabled={action.busy || working} onClick={() => input.current?.click()}>
        {working ? 'Saving the photo' : path ? 'Change photo' : 'Add a photo'}{of}</button>
      {path && <button type="button" className="btn btn-text" disabled={action.busy || working} onClick={() => void action.run(() => removeCover(id), 'Photo removed.')}>Remove photo{of}</button>}
      {!path && <p className="field-hint">Volunteers see it before they have a place, so avoid a school’s name or a child’s face.</p>}
    </div>
  );
}
