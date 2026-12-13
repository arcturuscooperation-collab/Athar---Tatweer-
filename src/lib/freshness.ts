import type { Language } from '../types/athar';

/** Data fetched within this window may be labelled "Live"; anything older is a saved copy. */
const LIVE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** True only when a real fetch timestamp exists and is recent. Missing timestamps are never "live". */
export function isFreshFetch(fetchedAt: string | number | null | undefined, now = Date.now()): boolean {
  if (fetchedAt == null) return false;
  const t = typeof fetchedAt === 'number' ? fetchedAt : Date.parse(fetchedAt);
  return Number.isFinite(t) && now - t >= 0 && now - t < LIVE_WINDOW_MS;
}

/** Short date for "Saved · 13 Dec" labels, in UAE time. */
export function savedDateLabel(fetchedAt: string | number | null | undefined, lang: Language): string | null {
  if (fetchedAt == null) return null;
  const t = typeof fetchedAt === 'number' ? fetchedAt : Date.parse(fetchedAt);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString(lang === 'ar' ? 'ar-AE' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dubai',
  });
}

/** Newest valid timestamp from a list of ISO strings, or null. */
export function newestTimestamp(values: (string | null | undefined)[]): string | null {
  let best: number | null = null;
  for (const v of values) {
    if (!v) continue;
    const t = Date.parse(v);
    if (Number.isFinite(t) && (best === null || t > best)) best = t;
  }
  return best === null ? null : new Date(best).toISOString();
}
