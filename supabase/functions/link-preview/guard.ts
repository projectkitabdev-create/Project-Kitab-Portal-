// What the link-preview function may fetch: public https sites by name, nothing else.
// Kept free of imports so it can be checked with: node supabase/functions/link-preview/guard.test.mjs

/** True only for an address on the public internet. Anything unclear counts as private. */
export function isPublicAddress(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b, c] = [Number(v4[1]), Number(v4[2]), Number(v4[3])];
    if (v4.slice(1).some((n) => Number(n) > 255)) return false;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;           // carrier-grade NAT
    if (a === 169 && b === 254) return false;                     // link-local, cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  // IPv6: global unicast (2000::/3) only, without the ranges that wrap or imitate other addresses.
  const v6 = ip.toLowerCase();
  if (!/^[23][0-9a-f]{3}:[0-9a-f:]+$/.test(v6)) return false;
  return !/^(2001:(0{0,4}:|0?db8:)|2002:)/.test(v6);
}

/** The address as something worth fetching, or null. */
export function safeUrl(raw: string): URL | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return null;
  // A name with a dot; no address literals (URL turns every IPv4 spelling into dotted numbers).
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host)) return null;
  if (/\.(local|localhost|internal|intranet|lan|home|arpa)$/.test(host)) return null;
  return url;
}
