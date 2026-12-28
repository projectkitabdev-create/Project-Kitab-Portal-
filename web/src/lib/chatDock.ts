/**
 * Opens a chat without leaving the page (docs/MESSAGING-3.md). A laptop shows it beside the page;
 * a phone, or the Messages page itself, goes to the conversation. AppShell listens.
 */
export const OPEN_CHAT = 'pk-open-chat';
export type OpenChat = { channelId: string | null; draft?: string };
export function openChat(detail: OpenChat): void {
  window.dispatchEvent(new CustomEvent<OpenChat>(OPEN_CHAT, { detail }));
}

/** Unsent text stays on this device, per member and conversation. The composer reads the same key. */
export const draftKey = (memberId: string, channelId: string) => `kitab:draft:${memberId}:${channelId}`;
export function putDraft(memberId: string, channelId: string, text: string): void {
  try { if (!localStorage.getItem(draftKey(memberId, channelId))) localStorage.setItem(draftKey(memberId, channelId), text); } catch { /* storage is off */ }
}

/** The chat open beside the page, so a new message in it raises no pop-up. */
let docked: string | null = null;
export const dockedChat = () => docked;
export function setDockedChat(id: string | null): void { docked = id; }
