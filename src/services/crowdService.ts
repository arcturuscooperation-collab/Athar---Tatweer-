import { supabase } from '../lib/supabase';
import type { CrowdStatus, Town } from '../types/athar';

export type CrowdLevel = Exclude<CrowdStatus, 'Unknown'>;

export interface CrowdReport {
  status: CrowdLevel;
  /** When the report was made, in ms since epoch */
  at: number;
}

export interface LocalCrowdReports {
  pois: Record<string, CrowdReport>;
  stores: Record<string, CrowdReport>;
}

// A crowd report describes the moment it was made; after a few hours it no longer says anything useful
export const CROWD_REPORT_TTL_MS = 3 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;
const LOCAL_KEY = 'athar_crowd_reports_v2';
// v1 stored a bare status with no time, so it can't be expired; it is dropped
const LEGACY_LOCAL_KEY = 'athar_crowd_overrides_v1';
const LEVELS = new Set<string>(['Quiet', 'Moderate', 'Busy']);

function isFresh(report: CrowdReport | undefined, now: number): report is CrowdReport {
  return Boolean(report && now - report.at < CROWD_REPORT_TTL_MS);
}

/** The more recent of two reports, ignoring expired ones */
export function newestReport(
  a: CrowdReport | undefined,
  b: CrowdReport | undefined,
  now = Date.now()
): CrowdReport | undefined {
  const fa = isFresh(a, now) ? a : undefined;
  const fb = isFresh(b, now) ? b : undefined;
  if (fa && fb) return fa.at >= fb.at ? fa : fb;
  return fa || fb;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Everyone's reports for a town from the last few hours, newest per place. Empty when offline or unavailable. */
export async function fetchRecentCrowdReports(town: Town, signal?: AbortSignal): Promise<Record<string, CrowdReport>> {
  if (!supabase || isOffline()) return {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener('abort', onOuterAbort);
  try {
    const since = new Date(Date.now() - CROWD_REPORT_TTL_MS).toISOString();
    const { data, error } = await supabase
      .from('crowd_pings')
      .select('place_slug, crowd_status, created_at')
      .eq('town', town)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500)
      .abortSignal(controller.signal);
    if (error || !Array.isArray(data)) return {};
    const out: Record<string, CrowdReport> = {};
    for (const row of data as { place_slug?: unknown; crowd_status?: unknown; created_at?: unknown }[]) {
      if (typeof row.place_slug !== 'string' || out[row.place_slug]) continue;
      if (typeof row.crowd_status !== 'string' || !LEVELS.has(row.crowd_status)) continue;
      const at = typeof row.created_at === 'string' ? Date.parse(row.created_at) : NaN;
      if (!Number.isFinite(at)) continue;
      out[row.place_slug] = { status: row.crowd_status as CrowdLevel, at };
    }
    return out;
  } catch {
    // Network failure or timeout: shared reports are a bonus, the app keeps this device's own reports
    return {};
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** Shares a report with other visitors. Resolves false when it couldn't be sent; the report still counts on this device. */
export async function submitCrowdReport(slug: string, town: Town, status: CrowdLevel): Promise<boolean> {
  if (!supabase || isOffline()) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const { error } = await supabase
      .from('crowd_pings')
      .insert({ place_slug: slug, town, crowd_status: status })
      .abortSignal(controller.signal);
    return !error;
  } catch {
    // Offline or blocked: the local report is kept and shown on this device
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function loadLocalCrowdReports(): LocalCrowdReports {
  const empty: LocalCrowdReports = { pois: {}, stores: {} };
  try {
    localStorage.removeItem(LEGACY_LOCAL_KEY);
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<LocalCrowdReports> | null;
    const now = Date.now();
    const keepFresh = (rec: Record<string, CrowdReport> | undefined) =>
      Object.fromEntries(
        Object.entries(rec || {}).filter(
          ([, r]) => r && LEVELS.has(r.status) && typeof r.at === 'number' && isFresh(r, now)
        )
      );
    return { pois: keepFresh(parsed?.pois), stores: keepFresh(parsed?.stores) };
  } catch {
    return empty;
  }
}

export function saveLocalCrowdReport(kind: 'pois' | 'stores', slug: string, status: CrowdLevel): LocalCrowdReports {
  const current = loadLocalCrowdReports();
  const next: LocalCrowdReports = { pois: { ...current.pois }, stores: { ...current.stores } };
  next[kind][slug] = { status, at: Date.now() };
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
  } catch {
    // Private mode or full storage: the report still applies for this session
  }
  return next;
}
