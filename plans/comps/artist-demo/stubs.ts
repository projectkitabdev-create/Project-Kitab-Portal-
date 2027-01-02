/* Stand-ins for the parts of the site the demo must not use: accounts, the database client and phone notifications. */
export const supabase = new Proxy({}, { get() { throw new Error('The demo has no database.'); } });
export const demo = { signIn: () => undefined as void };
export const useSession = () => ({ state: { status: 'signed-out' }, signIn: async () => demo.signIn(), signOut: async () => undefined });
export type PushSupport = string;
let on = false;
export const pushSupport = () => 'unsupported';
export const currentSubscription = async () => (on ? {} : null);
export const turnOnPush = async () => { on = true; };
export const turnOffPush = async () => { on = false; };
export const resyncPush = async () => undefined;
export const pushForVolunteers = () => undefined;
