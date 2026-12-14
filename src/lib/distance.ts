import type { Language } from '../types/athar';

/** Real distance for display: metres under 1 km, one decimal under 10 km, whole km beyond. */
export function formatDistance(km: number, lang: Language): string {
  if (!Number.isFinite(km)) return '';
  if (km < 1) {
    const m = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return lang === 'ar' ? `${m} م` : `${m} m`;
  }
  const value = km < 10 ? km.toFixed(1) : Math.round(km).toString();
  return lang === 'ar' ? `${value} كم` : `${value} km`;
}
