import { setThemePref, useTheme, type ThemePref } from '../lib/theme';

const ICON: Record<ThemePref, string> = {
  auto: 'M12 3a9 9 0 1 0 0 18V3z',   // half filled: follows the day
  light: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  dark: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'
};
const LABEL: Record<ThemePref, string> = { auto: 'Auto', light: 'Light', dark: 'Dark' };

/** Appearance: Auto (light by day, dark by night, India time) or pinned Light or Dark on this device. */
export function ThemePicker() {
  const { pref, theme } = useTheme();
  return (
    <div className="theme-pick">
      <p className="theme-pick-label" id="theme-pick-label">Appearance</p>
      <div className="theme-pick-row" role="group" aria-labelledby="theme-pick-label">
        {(['auto', 'light', 'dark'] as ThemePref[]).map((v) => (
          <button key={v} type="button" aria-pressed={pref === v} onClick={() => setThemePref(v)}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d={ICON[v]} fill={v === 'light' ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={v === 'light' ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {LABEL[v]}
          </button>
        ))}
      </div>
      <p className="theme-pick-hint">
        {pref === 'auto' ? `Light from 6 am, dark from 6:30 pm, India time. Now ${theme}.` : 'Saved on this device only.'}
      </p>
    </div>
  );
}
