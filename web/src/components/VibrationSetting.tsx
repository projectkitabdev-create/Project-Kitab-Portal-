import { useEffect, useState } from 'react';
import { hapticSupport, onVibrationChange, setVibrationOn, vibrationOn } from '../lib/feedback';

/**
 * Profile → Vibration: a light buzz when something saves, a stronger one when it fails, and a tap
 * when the member card turns over. Off unless turned on; stored on this device only. Shown only
 * on devices that can vibrate (Android) or tap (iPhone, iOS 18 and later).
 */
export function VibrationSetting() {
  const [support] = useState(hapticSupport);
  const [on, setOn] = useState(vibrationOn);
  useEffect(() => onVibrationChange(setOn), []);
  if (support === 'none') return null;
  return (
    <section className="card vibration-card" aria-labelledby="vibration-heading">
      <h2 id="vibration-heading">Vibration</h2>
      <label className="vibration-toggle">
        <input type="checkbox" checked={on} onChange={(e) => setVibrationOn(e.target.checked)} />
        <span>Vibrate on this phone when something saves or fails</span>
      </label>
      {support === 'ios' && <p className="field-hint">On iPhone this is a light tap and needs iOS 18 or later.</p>}
    </section>
  );
}
