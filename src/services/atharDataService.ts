import { supabase } from '../lib/supabase';
import {
  DESERT_UTILITIES as SEED_UTILITIES,
  POIS as SEED_POIS,
  SOUQ_ITEMS as SEED_ITEMS,
  SOUQ_STORES as SEED_STORES,
  TRANSIT_ROUTES as SEED_TRANSIT,
} from '../data/dataset';
import { IMAGES, resolveImage } from '../data/images';
import type {
  CrowdStatus,
  DesertUtility,
  PlaceMetadata,
  Poi,
  SouqItem,
  SouqStore,
  Town,
  TransitRoute,
} from '../types/athar';

const LIVE_CACHE_KEY = 'athar_live_bundle_v2';
const CROWD_OVERRIDE_KEY = 'athar_crowd_overrides_v1';

export type DataSourceMode = 'supabase' | 'cache' | 'seed';

export interface AtharLiveBundle {
  pois: Poi[];
  utilities: DesertUtility[];
  stores: SouqStore[];
  items: SouqItem[];
  transit: TransitRoute[];
  placeMetadata: PlaceMetadata[];
  source: DataSourceMode;
  syncedAt: number;
}

export interface CrowdOverrides {
  pois: Record<string, CrowdStatus>;
  stores: Record<string, CrowdStatus>;
}

function isDirectImageUrl(rawUrl?: string | null): rawUrl is string {
  return Boolean(
    rawUrl &&
      (rawUrl.startsWith('data:') || rawUrl.startsWith('https://') || rawUrl.startsWith('http://'))
  );
}

function pickPoiImage(slug: string, category: string, rawUrl?: string | null): string {
  if (isDirectImageUrl(rawUrl)) return rawUrl;
  const s = (slug || '').toLowerCase();
  const c = (category || '').toLowerCase();
  if (s.includes('fort') || s.includes('qasr') || c === 'fort') return IMAGES.fort;
  if (s.includes('oasis') || s.includes('falaj') || s.includes('farm') || c === 'oasis' || c === 'farm') {
    return IMAGES.oasis;
  }
  if (s.includes('palace') || s.includes('museum') || s.includes('qattara') || c === 'museum' || c === 'heritage') {
    return IMAGES.palace;
  }
  if (s.includes('market') || s.includes('souq') || s.includes('craft') || c === 'market') return IMAGES.crafts;
  if (s.includes('date') || s.includes('coffee') || s.includes('qahwa') || c === 'cafe') return IMAGES.dates;
  if (c === 'food') return IMAGES.feast;
  if (s.includes('camp') || s.includes('stargaz') || c === 'stargazing') return IMAGES.camp;
  if (s.includes('dune') || s.includes('hafeet') || s.includes('desert') || s.includes('moreeb') || c === 'desert' || c === 'viewpoint' || c === 'nature') {
    return IMAGES.dunes;
  }
  return resolveImage(rawUrl);
}

function pickStoreImage(slug: string, category: string, rawUrl?: string | null): string {
  if (isDirectImageUrl(rawUrl)) return rawUrl;
  const s = (slug || '').toLowerCase();
  const c = (category || '').toLowerCase();
  if (s.includes('oud') || s.includes('dukhoon') || c.includes('perfume')) return IMAGES.oud;
  if (s.includes('date') || c.includes('sweet')) return IMAGES.dates;
  if (c.includes('food') || s.includes('bakery') || s.includes('treats')) return IMAGES.feast;
  return IMAGES.crafts;
}

function pickItemImage(slug: string, nameEn: string, rawUrl?: string | null): string {
  if (isDirectImageUrl(rawUrl)) return rawUrl;
  const text = `${slug || ''} ${nameEn || ''}`.toLowerCase();
  if (/oud|bakhoor|musk|perfume|amber|attar|dukhoon/.test(text)) return IMAGES.oud;
  if (/date|khalas|dabbas|ajwa|maamoul|coffee|qahwa|honey|dibs/.test(text)) return IMAGES.dates;
  if (/machboos|regag|luqaimat|chabab|spice|bezar|tea|karak|harees/.test(text)) return IMAGES.feast;
  return IMAGES.crafts;
}

function pickTransitImage(slug: string, routeType: string, rawUrl?: string | null): string {
  if (isDirectImageUrl(rawUrl)) return rawUrl;
  const rt = (routeType || '').toLowerCase();
  const s = (slug || '').toLowerCase();
  if (rt.includes('rail')) return IMAGES.rail;
  if (rt.includes('stay')) {
    if (s.includes('camp')) return IMAGES.camp;
    if (s.includes('sarab') || s.includes('rotana') || s.includes('hotel') || s.includes('resort') || s.includes('mercure')) {
      return IMAGES.resort;
    }
    return IMAGES.palace;
  }
  if (rt.includes('taxi')) return IMAGES.dunes;
  return IMAGES.bus;
}

export function loadCrowdOverrides(): CrowdOverrides {
  try {
    const raw = localStorage.getItem(CROWD_OVERRIDE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        pois: parsed?.pois || {},
        stores: parsed?.stores || {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return { pois: {}, stores: {} };
}

export function saveCrowdOverride(
  kind: 'pois' | 'stores',
  slug: string,
  status: CrowdStatus
): CrowdOverrides {
  const current = loadCrowdOverrides();
  const next: CrowdOverrides = {
    pois: { ...current.pois },
    stores: { ...current.stores },
  };
  next[kind][slug] = status;
  try {
    localStorage.setItem(CROWD_OVERRIDE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function applyOverrides(bundle: AtharLiveBundle, overrides: CrowdOverrides): AtharLiveBundle {
  return {
    ...bundle,
    pois: bundle.pois.map((p) => ({
      ...p,
      crowd_status: overrides.pois[p.slug] || p.crowd_status,
      image_url: pickPoiImage(p.slug, p.category, p.image_url),
    })),
    stores: bundle.stores.map((s) => ({
      ...s,
      crowd_status: overrides.stores[s.slug] || s.crowd_status,
      image_url: pickStoreImage(s.slug, s.category, s.image_url),
    })),
    items: bundle.items.map((i) => ({
      ...i,
      image_url: pickItemImage(i.slug, i.name_en, i.image_url),
    })),
    transit: bundle.transit.map((r) => ({
      ...r,
      image_url: pickTransitImage(r.slug, r.route_type, r.image_url),
    })),
  };
}

function poisToMetadata(pois: Poi[]): PlaceMetadata[] {
  return pois.map((p) => ({
    osm_id: p.osm_id || null,
    place_slug: p.slug,
    name_en: p.name_en,
    name_ar: p.name_ar,
    town: p.town,
    town_ar: p.town_ar,
    category: p.category,
    provenance_badge: p.provenance_badge,
    provenance_note_en: p.provenance_note_en,
    provenance_note_ar: p.provenance_note_ar,
    vehicle_tier: p.vehicle_tier,
    crowd_status: p.crowd_status,
    step_free: p.step_free,
    ramp_slope: p.ramp_slope,
    ramp_slope_ar: p.ramp_slope_ar,
    terrain_type: p.terrain_type,
    terrain_type_ar: p.terrain_type_ar,
    shaded_retreat: p.shaded_retreat,
    accessibility_notes_en: p.accessibility_notes_en,
    accessibility_notes_ar: p.accessibility_notes_ar,
    lat: p.lat,
    lng: p.lng,
  }));
}

function mergeTransitWithRealUae(remote: TransitRoute[]): TransitRoute[] {
  const seen = new Set(remote.map((r) => r.slug));
  const extra = SEED_TRANSIT.filter((r) => !seen.has(r.slug));
  return [...remote, ...extra];
}

export function getSeedBundle(): AtharLiveBundle {
  const overrides = loadCrowdOverrides();
  return applyOverrides(
    {
      pois: SEED_POIS,
      utilities: SEED_UTILITIES,
      stores: SEED_STORES,
      items: SEED_ITEMS,
      transit: SEED_TRANSIT,
      placeMetadata: poisToMetadata(SEED_POIS),
      source: 'seed',
      syncedAt: Date.now(),
    },
    overrides
  );
}

export function getCachedBundle(): AtharLiveBundle | null {
  try {
    const raw = localStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AtharLiveBundle;
    if (Array.isArray(parsed.pois) && parsed.pois.length > 0) {
      return applyOverrides(
        {
          ...parsed,
          transit: mergeTransitWithRealUae(parsed.transit || []),
          placeMetadata:
            Array.isArray(parsed.placeMetadata) && parsed.placeMetadata.length > 0
              ? parsed.placeMetadata
              : poisToMetadata(parsed.pois),
          source: 'cache',
        },
        loadCrowdOverrides()
      );
    }
  } catch {
    // ignore
  }
  return null;
}

export async function fetchAtharLiveData(): Promise<AtharLiveBundle> {
  const overrides = loadCrowdOverrides();

  if (!supabase || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return getCachedBundle() || getSeedBundle();
  }

  try {
    const [poisRes, utilRes, storesRes, itemsRes, transitRes] = await Promise.all([
      supabase.from('pois').select('*').order('town', { ascending: false }).order('name_en'),
      supabase.from('desert_utilities').select('*').order('town', { ascending: false }),
      supabase.from('souq_stores').select('*').order('town', { ascending: false }).order('rating', { ascending: false }),
      supabase.from('souq_items').select('*').order('is_featured', { ascending: false }),
      supabase.from('transit_routes').select('*').order('town', { ascending: false }).order('price_aed'),
    ]);

    if (poisRes.error || utilRes.error || storesRes.error || itemsRes.error || transitRes.error) {
      throw new Error(
        poisRes.error?.message ||
          utilRes.error?.message ||
          storesRes.error?.message ||
          itemsRes.error?.message ||
          transitRes.error?.message ||
          'Supabase query failed'
      );
    }

    const rawPois = (poisRes.data || []) as Poi[];
    const rawUtils = (utilRes.data || []) as DesertUtility[];
    const rawStores = (storesRes.data || []) as (SouqStore & { id?: string })[];
    const rawItems = (itemsRes.data || []) as (SouqItem & { store_id?: string })[];
    const rawTransit = (transitRes.data || []) as TransitRoute[];

    if (rawPois.length === 0) {
      return getCachedBundle() || getSeedBundle();
    }

    // Map UUID store_id -> store_slug for seamless UI lookup
    const storeIdToSlug = new Map<string, string>();
    rawStores.forEach((s) => {
      if (s.id) storeIdToSlug.set(s.id, s.slug);
    });

    const normalizedItems: SouqItem[] = rawItems.map((item) => ({
      ...item,
      price_aed: Number(item.price_aed),
      store_slug: item.store_slug || (item.store_id ? storeIdToSlug.get(item.store_id) || '' : ''),
      image_url: pickItemImage(item.slug, item.name_en, item.image_url),
    }));

    const normalizedPois: Poi[] = rawPois.map((p) => ({
      ...p,
      data_source: 'supabase',
      entry_fee_aed: Number(p.entry_fee_aed ?? 0),
      rating: p.rating != null ? Number(p.rating) : null,
      lat: Number(p.lat),
      lng: Number(p.lng),
      tags: Array.isArray(p.tags) ? p.tags : [],
      image_url: pickPoiImage(p.slug, p.category, p.image_url),
    }));

    const normalizedStores: SouqStore[] = rawStores.map((s) => ({
      ...s,
      rating: Number(s.rating ?? 4.7),
      lat: Number(s.lat),
      lng: Number(s.lng),
      image_url: pickStoreImage(s.slug, s.category, s.image_url),
    }));

    const normalizedTransit: TransitRoute[] = mergeTransitWithRealUae(
      rawTransit.map((r) => ({
        ...r,
        price_aed: Number(r.price_aed ?? 0),
        rating: r.rating != null ? Number(r.rating) : null,
        lat: r.lat != null ? Number(r.lat) : null,
        lng: r.lng != null ? Number(r.lng) : null,
        image_url: pickTransitImage(r.slug, r.route_type, r.image_url),
      }))
    );

    const normalizedUtils: DesertUtility[] = rawUtils.map((u) => ({
      ...u,
      lat: Number(u.lat),
      lng: Number(u.lng),
    }));

    const bundle: AtharLiveBundle = {
      pois: normalizedPois,
      utilities: normalizedUtils,
      stores: normalizedStores,
      items: normalizedItems,
      transit: normalizedTransit,
      placeMetadata: poisToMetadata(normalizedPois),
      source: 'supabase',
      syncedAt: Date.now(),
    };

    try {
      // Cache lightweight JSON (without data-uri images) so localStorage stays compact
      const slim = {
        ...bundle,
        pois: bundle.pois.map((p) => ({ ...p, image_url: '' })),
        stores: bundle.stores.map((s) => ({ ...s, image_url: '' })),
        items: bundle.items.map((i) => ({ ...i, image_url: '' })),
        transit: bundle.transit.map((r) => ({ ...r, image_url: '' })),
      };
      localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(slim));
    } catch {
      // ignore quota errors
    }

    return applyOverrides(bundle, overrides);
  } catch {
    return getCachedBundle() || getSeedBundle();
  }
}

export async function syncCrowdStatusToSupabase(
  table: 'pois' | 'souq_stores',
  slug: string,
  status: CrowdStatus
): Promise<boolean> {
  if (!supabase || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return false;
  }
  try {
    const { error } = await supabase
      .from(table)
      .update({ crowd_status: status, crowd_updated_at: new Date().toISOString() })
      .eq('slug', slug);
    return !error;
  } catch {
    return false;
  }
}

export interface GroundedGuideQueryResult {
  pois: Poi[];
  transit: TransitRoute[];
  stores: SouqStore[];
  items: SouqItem[];
  source: DataSourceMode;
}

/**
 * Grounded Guide AI live Supabase query helper:
 * Directly queries Supabase `pois` and `transit_routes` (plus Souq menus for food/price queries)
 * filtered by town and constraints, falling back gracefully to cached/seed records when offline.
 */
export async function queryGroundedGuideData(
  town: Town,
  fallback: AtharLiveBundle,
  options?: { familyOnly?: boolean; sedanOnly?: boolean; podOnly?: boolean }
): Promise<GroundedGuideQueryResult> {
  if (!supabase || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return {
      pois: fallback.pois.filter(
        (p) =>
          p.town === town &&
          (!options?.familyOnly || p.family_friendly) &&
          (!options?.sedanOnly || p.vehicle_tier === 1) &&
          (!options?.podOnly || p.step_free)
      ),
      transit: fallback.transit.filter((r) => r.town === town),
      stores: fallback.stores.filter((s) => s.town === town),
      items: fallback.items,
      source: fallback.source,
    };
  }

  try {
    let poisQuery = supabase.from('pois').select('*').eq('town', town);
    if (options?.familyOnly) poisQuery = poisQuery.eq('family_friendly', true);
    if (options?.sedanOnly) poisQuery = poisQuery.eq('vehicle_tier', 1);
    if (options?.podOnly) poisQuery = poisQuery.eq('step_free', true);

    const [poisRes, transitRes] = await Promise.all([
      poisQuery.order('rating', { ascending: false }),
      supabase.from('transit_routes').select('*').eq('town', town).order('price_aed'),
    ]);

    if (poisRes.error || transitRes.error || !poisRes.data?.length) {
      throw new Error('Guide live query fallback');
    }

    const supaPois = (poisRes.data as Poi[]).map((p) => ({
      ...p,
      data_source: 'supabase' as const,
      entry_fee_aed: Number(p.entry_fee_aed ?? 0),
      rating: p.rating != null ? Number(p.rating) : null,
      lat: Number(p.lat),
      lng: Number(p.lng),
      image_url: pickPoiImage(p.slug, p.category, p.image_url),
    }));

    const seenPoiSlugs = new Set(supaPois.map((p) => p.slug));
    const mergedPois = [
      ...supaPois,
      ...fallback.pois.filter(
        (p) =>
          p.town === town &&
          !seenPoiSlugs.has(p.slug) &&
          (!options?.familyOnly || p.family_friendly) &&
          (!options?.sedanOnly || p.vehicle_tier === 1) &&
          (!options?.podOnly || p.step_free)
      ),
    ];

    const supaTransit = (transitRes.data as TransitRoute[]).map((r) => ({
      ...r,
      price_aed: Number(r.price_aed ?? 0),
      rating: r.rating != null ? Number(r.rating) : null,
      image_url: pickTransitImage(r.slug, r.route_type, r.image_url),
    }));

    const seenTransitSlugs = new Set(supaTransit.map((r) => r.slug));
    const mergedTransit = [
      ...supaTransit,
      ...fallback.transit.filter((r) => r.town === town && !seenTransitSlugs.has(r.slug)),
    ];

    return {
      pois: mergedPois,
      transit: mergedTransit,
      stores: fallback.stores.filter((s) => s.town === town),
      items: fallback.items,
      source: supaPois.length > 0 ? 'supabase' : fallback.source,
    };
  } catch {
    return {
      pois: fallback.pois.filter(
        (p) =>
          p.town === town &&
          (!options?.familyOnly || p.family_friendly) &&
          (!options?.sedanOnly || p.vehicle_tier === 1) &&
          (!options?.podOnly || p.step_free)
      ),
      transit: fallback.transit.filter((r) => r.town === town),
      stores: fallback.stores.filter((s) => s.town === town),
      items: fallback.items,
      source: fallback.source,
    };
  }
}
