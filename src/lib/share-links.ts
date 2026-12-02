/**
 * One-tap share buttons for a trip's public link: each network's own "share
 * this link" address, opened in the browser or its app. No accounts, keys or
 * sign-in on our side; the person posts it themselves.
 *
 * Instagram and TikTok have no such address: they're reached through the
 * phone's share sheet with the card image.
 */

export type ShareNetwork = 'whatsapp' | 'x' | 'facebook' | 'threads' | 'linkedin' | 'telegram' | 'email';

/** Under "Share link", in this order (Instagram has its own button first). */
export const SHARE_NETWORKS: { key: ShareNetwork; label: string }[] = [
  { key: 'facebook', label: 'Facebook' },
  { key: 'threads', label: 'Threads' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'x', label: 'X' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'email', label: 'Email' },
];

/** Where "Share to Instagram" sends a computer, after the picture downloads. */
export const INSTAGRAM_URL = 'https://www.instagram.com/';

const q = encodeURIComponent;

/** The address that opens `network` with the link (and text, where it takes one) filled in. */
export function intentUrl(network: ShareNetwork, url: string, text: string): string {
  switch (network) {
    case 'whatsapp':
      return `https://wa.me/?text=${q(`${text} ${url}`)}`;
    case 'x':
      return `https://x.com/intent/post?text=${q(text)}&url=${q(url)}`;
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${q(url)}`;
    case 'threads':
      return `https://www.threads.com/intent/post?text=${q(text)}&url=${q(url)}`;
    case 'linkedin':
      return `https://www.linkedin.com/sharing/share-offsite/?url=${q(url)}`;
    case 'telegram':
      return `https://t.me/share/url?url=${q(url)}&text=${q(text)}`;
    case 'email':
      return `mailto:?subject=${q(text)}&body=${q(`${text}\n\n${url}`)}`;
  }
}

/** The line that goes with the link: "Our trip: Lisbon with friends (Lisbon, Portugal)". */
export function shareText(name: string, destination: string | null, past: boolean): string {
  const where = destination && !name.toLowerCase().includes(destination.split(',')[0].trim().toLowerCase()) ? ` (${destination.split(',')[0].trim()})` : '';
  return `${past ? 'Our trip' : 'Our next trip'}: ${name}${where}`;
}

/** A public link's state on the share screen. */
export type ShareLinkState = { kind: 'off' } | { kind: 'expired' } | { kind: 'live'; expiresAt: string | null };

export function shareLinkState(link: { revoked_at: string | null; expires_at?: string | null }, now: Date = new Date()): ShareLinkState {
  if (link.revoked_at) return { kind: 'off' };
  const ends = link.expires_at ? new Date(link.expires_at) : null;
  if (ends && !Number.isNaN(ends.getTime()) && ends <= now) return { kind: 'expired' };
  return { kind: 'live', expiresAt: ends && !Number.isNaN(ends.getTime()) ? link.expires_at! : null };
}
