import { useEffect, useState } from 'react';
import { driveForecast, inForecast, WEATHER_DAYS, type DriveForecast } from '../lib/driveWeather';
import '../styles/drive-weather.css';

type D = { lat?: number | null; lng?: number | null; starts_at: string; ends_at: string; status: string };

const Credit = () => <a className="wx-credit" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a>;
const rainText = (f: DriveForecast) => (f.rainMm >= 0.1 ? `${f.rainChance}% chance of rain, about ${f.rainMm} mm` : f.rainChance >= 20 ? `${f.rainChance}% chance of rain` : 'dry');
const summary = (f: DriveForecast) => `${f.low === f.high ? f.high : `${f.low} to ${f.high}`}°C${f.feels > f.high ? `, feels like ${f.feels}°C` : ''}, ${rainText(f)}`;

/** The weather while a drive runs, with a warning for rain, storms or heat. `desk` adds what to do about
    it, and says why when there is no forecast; a card stays quiet instead. */
export function DriveWeather({ d, desk = false }: { d: D; desk?: boolean }) {
  const pinned = d.lat != null && d.lng != null;
  const soon = inForecast(d);
  const ask = d.status === 'open' && pinned && soon;
  const [forecast, setForecast] = useState<DriveForecast | null | undefined>(undefined);
  useEffect(() => {
    let here = true;
    setForecast(undefined);
    if (ask) void driveForecast(d).then((f) => { if (here) setForecast(f); });
    return () => { here = false; };
  }, [ask, d.lat, d.lng, d.starts_at, d.ends_at]);

  if (d.status !== 'open' || new Date(d.ends_at).getTime() <= Date.now()) return null;
  if (!forecast) {
    if (!desk || (ask && forecast === undefined)) return null;
    return <p className="subtle">{!pinned ? 'Add a map pin to see rain and heat warnings here.'
      : !soon ? `Rain and heat warnings appear here ${WEATHER_DAYS} days before the drive.`
      : 'The forecast didn’t load. Open this page again later.'}</p>;
  }
  const warned = forecast.warnings.length > 0;
  return (
    <div className={`wx${warned ? ' is-warning' : ''}`} role="group" aria-label="Weather during the drive">
      {desk ? forecast.warnings.map((w) => <p key={w.kind}><strong>{w.title}.</strong> {w.advice}</p>)
        : warned && <p><strong>{forecast.warnings.map((w) => w.title).join(' · ')}</strong></p>}
      <p className="wx-line">{summary(forecast)}. <Credit /></p>
      {desk && warned && <p className="wx-line">A forecast can change. Check again the evening before.</p>}
    </div>
  );
}
