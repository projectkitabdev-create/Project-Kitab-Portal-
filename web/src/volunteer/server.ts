import { rpc as real } from '../lib/data';
import type { MyVolunteer } from '../lib/volunteer';
import { practiceRpc, startPractice } from './practice';

let practising = false;
/** True while a member looks around on made-up drives: nothing may reach the server or be saved. */
export const isPractice = () => practising;
export function practise(): MyVolunteer { practising = true; return startPractice(); }
export function stopPractice(): void { practising = false; }
export const rpc = <T>(name: string, args?: Record<string, unknown>): Promise<T> => (practising ? practiceRpc<T>(name, args) : real<T>(name, args));
