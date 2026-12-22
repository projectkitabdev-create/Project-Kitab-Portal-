// Lays the sound cues on a recorded guide clip and writes an mp4.
//   node scripts/guide-mix.mjs <dir> <clip-name>      (e.g. ../guides-out guide-1-member)
// Sounds come from the SND "sine" kit (GUIDE_SOUNDS overrides the folder). Needs ffmpeg-static.
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const ffmpeg = require('ffmpeg-static');
const [dir, name] = process.argv.slice(2);
if (!dir || !name) { console.error('usage: node scripts/guide-mix.mjs <dir> <clip-name>'); process.exit(1); }
const sounds = resolve(process.env.GUIDE_SOUNDS ?? '../plans/comps/sounds/sine');
const { length, cues } = JSON.parse(await readFile(join(dir, name + '.cues.json'), 'utf8'));
// The title-card whoosh is a little longer and lower than a tap.
const LEVEL = { transition_up: 0.9, celebration: 0.8, select: 0.6, tap_01: 0.55 };

const args = ['-y', '-i', join(dir, name + '.webm'), '-f', 'lavfi', '-t', String(length / 1000 + 1), '-i', 'anullsrc=r=44100:cl=stereo'];
const parts = [];
cues.forEach((c, i) => {
  args.push('-i', join(sounds, c.sound + '.wav'));
  const ms = Math.max(0, Math.round(c.t));
  parts.push(`[${i + 2}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${((LEVEL[c.sound] ?? 0.6) * c.gain).toFixed(2)},adelay=${ms}|${ms}[s${i}]`);
});
parts.push(`[1:a]${cues.map((_, i) => `[s${i}]`).join('')}amix=inputs=${cues.length + 1}:duration=first:normalize=0,alimiter=limit=0.95[a]`);
const script = join(dir, name + '.filter.txt');
await writeFile(script, parts.join(';\n'));
args.push('-filter_complex_script', script, '-map', '0:v', '-map', '[a]',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  '-c:a', 'aac', '-b:a', '128k', '-shortest', join(dir, name + '.mp4'));
const r = spawnSync(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
if (r.status !== 0) { console.error(r.stderr.split('\n').slice(-12).join('\n')); process.exit(1); }
console.log(`wrote ${join(dir, name + '.mp4')} (${cues.length} sounds)`);
