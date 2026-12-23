import { useEffect, useState } from 'react';

/**
 * Text that survives a dropped connection or a closed tab: kept on this device under the form's key
 * until the form is sent. Include the member ID in the key, so accounts sharing a device stay apart.
 */
export function useDraft(key: string, start: string): [string, (v: string) => void, () => void] {
  const full = `kitab.draft.${key}`;
  const read = () => { try { return localStorage.getItem(full) ?? start; } catch { return start; } };
  const [value, setValue] = useState(read);
  useEffect(() => {
    try { if (value === start) localStorage.removeItem(full); else localStorage.setItem(full, value); } catch { /* storage off: the form still works */ }
  }, [full, value, start]);
  const clear = () => { try { localStorage.removeItem(full); } catch { /* nothing kept */ } };
  return [value, setValue, clear];
}
