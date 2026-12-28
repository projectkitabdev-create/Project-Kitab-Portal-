/* Works out where every book goes, on a thread of its own, so the page never stops for it. */
import { job } from './shapes.js';
onmessage = e => { const r = job(e.data); postMessage(r, Object.values(r).filter(v => v.buffer).map(v => v.buffer)); };
