// ─── Who is connecting, for the limits only ────────────────────────────────

/** Set by the Worker on its way to the lobby (any value from outside is replaced). */
export const VISITOR_HEADER = 'X-Visitor';

/**
 * One key per visitor's network. An IPv6 household owns a whole /64 and its
 * devices change addresses at will, so only the first half counts.
 */
export function visitorKey(ip: string | null): string {
  if (!ip) return 'unknown';
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(':') : [];
    while (groups.length + rest.length < 8) groups.push('0');
    groups.push(...rest);
  }
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':');
}
