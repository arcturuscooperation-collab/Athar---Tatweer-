import { useEffect, useState } from 'react';
import {
  fetchGooglePlacesForTown,
  isGoogleLiveBackendConfigured,
  type GoogleTownBundle,
} from '../services/googlePlacesService';
import type { PlaceMetadata, Town } from '../types/athar';

/** How often open/closed status is recomputed (in UAE time) and the live refresh is retried. */
const TICK_MS = 5 * 60 * 1000;

/**
 * A counter that increases every few minutes while the app is open. Use it as a dependency to
 * recompute anything time-based, such as open/closed status from Google opening periods.
 */
export function useClockTick(intervalMs = TICK_MS): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return tick;
}

/**
 * Stale-while-revalidate for Google places: the caller shows the bundled snapshot straight away,
 * and this hook fetches fresh data in the background when a live source is configured.
 *
 * Returns the live bundle for `town` once one has arrived, otherwise null (keep showing the snapshot).
 * Re-runs on every clock tick: within the service's 30-minute cache this only re-hydrates the cached
 * records, which recomputes open/closed status in UAE time; after that it fetches again.
 */
export function useLiveGoogleTown(
  town: Town,
  placeMetadata: PlaceMetadata[],
  enabled: boolean,
  tick: number
): GoogleTownBundle | null {
  const [liveByTown, setLiveByTown] = useState<Partial<Record<Town, GoogleTownBundle>>>({});
  const active = enabled && isGoogleLiveBackendConfigured();

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const townMetadata = placeMetadata.filter((m) => m.town === town);
    fetchGooglePlacesForTown(town, townMetadata)
      .then((bundle) => {
        // A snapshot result means every live source failed: keep whatever is already on screen
        if (cancelled || bundle.totalCount === 0 || bundle.isBundledSnapshot) return;
        setLiveByTown((prev) => ({ ...prev, [town]: bundle }));
      })
      .catch(() => {
        // The service already falls back internally; a failure here just leaves the snapshot showing
      });
    return () => {
      cancelled = true;
    };
  }, [active, town, placeMetadata, tick]);

  return active ? liveByTown[town] ?? null : null;
}
