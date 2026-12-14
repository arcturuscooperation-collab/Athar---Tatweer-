import { haversineKm, TOWN_COORDS } from '../data/dataset';
import staticGoogleSnapshotJson from '../data/googlePlacesSnapshot.json';
import { newestTimestamp } from '../lib/freshness';
import { curateRecord, looksLikeEmergencyHospital } from './placeCuration';
import { whatsappNumberFor } from '../lib/whatsapp';
import { IMAGES } from '../data/images';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '../lib/supabase';
import type {
  DesertUtility,
  PlaceMetadata,
  PlacePhoto,
  PlaceReview,
  Poi,
  SouqStore,
  Town,
  TransitRoute,
  VehicleTier,
} from '../types/athar';

const GOOGLE_TOWN_CACHE_PREFIX = 'athar_gplaces_town_v5_';
const GOOGLE_DETAIL_CACHE_PREFIX = 'athar_gplaces_detail_v5_';
const GOOGLE_TOWN_TTL_MS = 30 * 60 * 1000; // 30 mins
const GOOGLE_DETAIL_TTL_MS = 20 * 60 * 1000; // 20 mins

export type GoogleBackendMode =
  | 'edge_function'
  | 'supabase_cache'
  | 'direct_api'
  | 'google_snapshot'
  | 'unconfigured';

export interface OpeningPeriodPoint {
  day: number; // 0 = Sunday .. 6 = Saturday
  hour: number;
  minute: number;
}

export interface OpeningPeriod {
  open: OpeningPeriodPoint | null;
  close: OpeningPeriodPoint | null;
}

export interface GoogleTownBundle {
  pois: Poi[];
  stores: SouqStore[];
  stays: TransitRoute[];
  utilities: DesertUtility[];
  totalCount: number;
  provider: 'google_places_api' | 'serpapi_google_maps' | 'hybrid_google' | null;
  fetchedAt: number;
  /** Newest `fetched_at` among the records: when Google was actually queried (not when the app loaded it). */
  dataFetchedAt?: string | null;
  /** True when every record came from the snapshot built into the app. */
  isBundledSnapshot?: boolean;
}

export interface GooglePlaceLiveDetails {
  placeId: string | null;
  dataId: string | null;
  name_ar: string | null;
  phone_number: string | null;
  website_url: string | null;
  google_maps_url: string | null;
  menu_url: string | null;
  open_now: boolean | null;
  weekday_descriptions: string[];
  rating: number | null;
  review_count: number;
  editorial_summary: string | null;
  wheelchair_accessible: boolean | null;
  photos: PlacePhoto[];
  menu_photos: PlacePhoto[];
  reviews: PlaceReview[];
  fetchedAt: string;
}

interface RawCachedGoogleRecord {
  google_place_id: string;
  serpapi_data_id?: string | null;
  town: Town;
  town_ar: string;
  entity_kind: 'poi' | 'store' | 'stay' | 'utility';
  category: string;
  category_ar: string;
  name_en: string;
  name_ar: string;
  formatted_address?: string | null;
  formatted_address_ar?: string | null;
  lat: number;
  lng: number;
  phone_number?: string | null;
  website_url?: string | null;
  google_maps_url?: string | null;
  menu_url?: string | null;
  rating?: number | null;
  review_count?: number;
  price_level?: string | null;
  open_now?: boolean | null;
  opening_hours_text?: string | null;
  weekday_descriptions_json?: string[];
  opening_periods_json?: OpeningPeriod[];
  photos_json?: PlacePhoto[];
  menu_photos_json?: PlacePhoto[];
  reviews_json?: PlaceReview[];
  editorial_summary?: string | null;
  wheelchair_accessible?: boolean | null;
  provider?: 'google_places_api' | 'serpapi_google_maps' | 'hybrid_google';
  fetched_at?: string;
  /** True for records read from the snapshot built into the app: never labelled "Live", however recent. */
  bundled_snapshot?: boolean;
}

interface StaticSnapshotPayload {
  version?: number;
  generated_at?: string;
  providers?: string[];
  towns?: Partial<Record<Town, RawCachedGoogleRecord[]>>;
}

interface GooglePlaceV1 {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  regularOpeningHours?: {
    weekdayDescriptions?: string[];
    openNow?: boolean;
    periods?: OpeningPeriod[];
  };
  currentOpeningHours?: {
    weekdayDescriptions?: string[];
    openNow?: boolean;
    periods?: OpeningPeriod[];
  };
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  types?: string[];
  editorialSummary?: { text?: string };
  photos?: { name?: string; authorAttributions?: { displayName?: string }[] }[];
  reviews?: {
    rating?: number;
    relativePublishTimeDescription?: string;
    text?: { text?: string };
    authorAttribution?: { displayName?: string };
  }[];
  accessibilityOptions?: { wheelchairAccessibleEntrance?: boolean };
}

function getDirectGoogleApiKey(): string | null {
  const key = (import.meta.env.VITE_GOOGLE_PLACES_API_KEY as string | undefined)?.trim();
  return key ? key : null;
}

function isEdgeFunctionEnabled(): boolean {
  const flag = (import.meta.env.VITE_GOOGLE_PLACES_USE_EDGE_FUNCTION as string | undefined)?.trim();
  return flag === 'true' && Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

/**
 * Live records can arrive without photos (the Edge Function's paid photo lookups are off by default).
 * Keep the bundled snapshot's photos for those places instead of showing them photo-less.
 */
function fillMissingPhotosFromSnapshot(records: RawCachedGoogleRecord[], town: Town): RawCachedGoogleRecord[] {
  const needsFill = records.some(
    (r) => !r.bundled_snapshot && (!r.photos_json?.length || !r.menu_photos_json?.length)
  );
  if (!needsFill) return records;
  const saved = new Map(readFromStaticGoogleSnapshotSync(town).map((r) => [r.google_place_id, r]));
  return records.map((r) => {
    if (r.bundled_snapshot) return r;
    const snap = saved.get(r.google_place_id);
    if (!snap) return r;
    return {
      ...r,
      photos_json: r.photos_json?.length ? r.photos_json : snap.photos_json,
      menu_photos_json: r.menu_photos_json?.length ? r.menu_photos_json : snap.menu_photos_json,
    };
  });
}

/**
 * Live searches return at most ~40 places per town and can miss many the snapshot has (Liwa's live
 * search found far fewer local places). Live data updates the places it covers; saved places it doesn't
 * cover stay listed, still marked as bundled so they keep their "Saved" label.
 */
function mergeLiveWithSnapshot(records: RawCachedGoogleRecord[], town: Town): RawCachedGoogleRecord[] {
  if (records.length === 0 || records.every((r) => r.bundled_snapshot)) return records;
  const liveIds = new Set(records.map((r) => r.google_place_id));
  const savedOnly = readFromStaticGoogleSnapshotSync(town).filter((r) => !liveIds.has(r.google_place_id));
  return [...records, ...savedOnly];
}

/** True when a live Google source (Edge Function, direct key or Supabase cache) is configured. */
export function isGoogleLiveBackendConfigured(): boolean {
  return getGooglePlacesMode() !== 'google_snapshot';
}

function isSupabaseCacheExplicitlyEnabled(): boolean {
  const flag = (import.meta.env.VITE_GOOGLE_PLACES_USE_SUPABASE_CACHE as string | undefined)?.trim();
  return flag === 'true' && Boolean(supabase);
}

export function getGooglePlacesMode(): GoogleBackendMode {
  if (isEdgeFunctionEnabled()) return 'edge_function';
  if (getDirectGoogleApiKey()) return 'direct_api';
  if (isSupabaseCacheExplicitlyEnabled()) return 'supabase_cache';
  return 'google_snapshot';
}

export function isGooglePlacesLiveConfigured(): boolean {
  return isEdgeFunctionEnabled() || Boolean(getDirectGoogleApiKey());
}

const UAE_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MINUTES_PER_WEEK = 7 * 24 * 60;

/** Current wall clock in UAE Gulf Standard Time (UTC+4, no DST). */
function getNowInUae(): { day: number; minutesOfWeek: number; weekdayName: string } {
  const uaeDate = new Date(Date.now() + 4 * 60 * 60 * 1000);
  const day = uaeDate.getUTCDay();
  const hour = uaeDate.getUTCHours();
  const minute = uaeDate.getUTCMinutes();
  return {
    day,
    minutesOfWeek: day * 1440 + hour * 60 + minute,
    weekdayName: UAE_WEEKDAYS[day] || 'Monday',
  };
}

/**
 * Compute LIVE real-time Open/Closed status in UAE local time (UTC+4) from Google
 * `regularOpeningHours.periods`, avoiding stale cached `open_now` booleans.
 */
export function computeLiveOpenNowFromPeriods(
  periods?: OpeningPeriod[],
  fallbackOpenNow?: boolean | null
): boolean | null {
  if (!Array.isArray(periods) || periods.length === 0) {
    return typeof fallbackOpenNow === 'boolean' ? fallbackOpenNow : null;
  }

  // Google encodes 24/7 venues as a single period with open day=0 00:00 and no close
  if (
    periods.length === 1 &&
    periods[0]?.open &&
    periods[0].open.day === 0 &&
    periods[0].open.hour === 0 &&
    periods[0].open.minute === 0 &&
    !periods[0].close
  ) {
    return true;
  }

  const { minutesOfWeek } = getNowInUae();

  for (const period of periods) {
    if (!period?.open) continue;
    const start = period.open.day * 1440 + period.open.hour * 60 + period.open.minute;
    if (!period.close) return true;
    const end = period.close.day * 1440 + period.close.hour * 60 + period.close.minute;

    if (end > start) {
      if (minutesOfWeek >= start && minutesOfWeek < end) return true;
    } else if (end < start) {
      // Wraps across Saturday 23:59 -> Sunday 00:00
      if (minutesOfWeek >= start || minutesOfWeek < end) return true;
    } else {
      return true;
    }
  }

  return minutesOfWeek < MINUTES_PER_WEEK ? false : null;
}

/** Pick today's hours string (in UAE time) from Google's weekdayDescriptions list. */
export function pickTodayHours(weekdays: string[]): string | null {
  if (!Array.isArray(weekdays) || weekdays.length === 0) return null;
  const { weekdayName } = getNowInUae();
  const todayLine =
    weekdays.find((line) => line.toLowerCase().startsWith(`${weekdayName.toLowerCase()}:`)) ||
    weekdays[0];
  return todayLine ? todayLine.replace(/^[A-Za-z]+:\s*/, '').trim() : null;
}

export function googleMapsPlaceSearchUrl(
  name: string,
  town: string,
  lat?: number,
  lng?: number
): string {
  const q = lat != null && lng != null ? `${name}, ${town}, UAE` : `${name} ${town} UAE`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function googleMapsMenuSearchUrl(name: string, town: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${town} UAE menu`)}`;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
}

function normalizeName(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function mapPriceLevel(level?: string): string | null {
  switch (level) {
    case 'PRICE_LEVEL_FREE':
      return 'Free';
    case 'PRICE_LEVEL_INEXPENSIVE':
      return 'AED 20–55';
    case 'PRICE_LEVEL_MODERATE':
      return 'AED 55–125';
    case 'PRICE_LEVEL_EXPENSIVE':
      return 'AED 130–260';
    case 'PRICE_LEVEL_VERY_EXPENSIVE':
      return 'AED 260+';
    default:
      return null;
  }
}

// Prefix a description with the real emirate when a place sits outside its town's emirate
function withArea(area: string | undefined, text: string): string {
  return area ? `${area} · ${text}` : text;
}

function tierLabel(tier: VehicleTier): { en: string; ar: string } {
  switch (tier) {
    case 0:
      return { en: 'Road access not yet surveyed', ar: 'لم يتم مسح الطريق بعد' };
    case 1:
      return { en: 'Tier 1: Normal Sedan', ar: 'المستوى 1: سيارة صالون عادية' };
    case 2:
      return { en: 'Tier 2: Crossover / Graded Track', ar: 'المستوى 2: كروس أوفر / مسار ممهد' };
    case 3:
      return { en: 'Tier 3: Standard 4×4', ar: 'المستوى 3: دفع رباعي قياسي' };
    case 4:
      return { en: 'Tier 4: Convoy 4×4 / Deep Sand', ar: 'المستوى 4: قافلة دفع رباعي / رمال عميقة' };
  }
}

function fallbackImageForCategory(category: string, entityKind: string): string {
  const c = category.toLowerCase();
  if (entityKind === 'store') {
    if (c.includes('perfume')) return IMAGES.oud;
    if (c.includes('date') || c.includes('sweet')) return IMAGES.dates;
    if (c.includes('food')) return IMAGES.feast;
    return IMAGES.crafts;
  }
  if (entityKind === 'stay') {
    if (c.includes('camp')) return IMAGES.camp;
    if (c.includes('resort')) return IMAGES.resort;
    return IMAGES.palace;
  }
  if (c === 'cafe') return IMAGES.qahwa;
  if (c === 'food') return IMAGES.courtyard;
  if (c === 'fort') return IMAGES.fort;
  if (c === 'museum') return IMAGES.palace;
  if (c === 'oasis') return IMAGES.oasis;
  if (c === 'viewpoint' || c === 'desert') return IMAGES.dunes;
  return IMAGES.fort;
}

function matchMetadata(
  nameEn: string,
  lat: number,
  lng: number,
  metaList: PlaceMetadata[]
): PlaceMetadata | undefined {
  const norm = normalizeName(nameEn);
  return metaList.find((m) => {
    if (norm && normalizeName(m.name_en) === norm) return true;
    if (m.lat != null && m.lng != null && haversineKm(lat, lng, m.lat, m.lng) < 0.16) return true;
    return false;
  });
}

function buildDirectPhotoUrl(photoName: string, apiKey: string, maxWidthPx = 800): string {
  return `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${maxWidthPx}&key=${encodeURIComponent(
    apiKey
  )}`;
}

/**
 * Convert normalized Google backend records (from Supabase cache, Edge Function,
 * or Direct Google Places API) into typed Athar entities layered with Supabase place_metadata.
 */
function hydrateGoogleRecords(
  records: RawCachedGoogleRecord[],
  town: Town,
  placeMetadata: PlaceMetadata[]
): GoogleTownBundle {
  const townMeta = TOWN_COORDS[town];
  const pois: Poi[] = [];
  const stores: SouqStore[] = [];
  const stays: TransitRoute[] = [];
  const utilities: DesertUtility[] = [];

  let bundleProvider: GoogleTownBundle['provider'] = null;

  for (const rawRec of records) {
    if (!rawRec.name_en || !Number.isFinite(rawRec.lat) || !Number.isFinite(rawRec.lng)) continue;
    const curated = curateRecord(rawRec, town);
    if (!curated) continue;
    const rec = curated.record;
    const area = curated.areaLabel;

    if (rec.provider === 'hybrid_google') {
      bundleProvider = 'hybrid_google';
    } else if (!bundleProvider && rec.provider) {
      bundleProvider = rec.provider;
    }

    const meta = matchMetadata(rec.name_en, rec.lat, rec.lng, placeMetadata);
    const photos = Array.isArray(rec.photos_json) ? rec.photos_json.filter((p) => Boolean(p?.url)) : [];
    const menuPhotos = Array.isArray(rec.menu_photos_json)
      ? rec.menu_photos_json.filter((p) => Boolean(p?.url))
      : [];
    const reviews = Array.isArray(rec.reviews_json) ? rec.reviews_json.filter((r) => Boolean(r?.text)) : [];
    const weekdays = Array.isArray(rec.weekday_descriptions_json) ? rec.weekday_descriptions_json : [];
    const heroPhoto = photos[0]?.url || fallbackImageForCategory(rec.category, rec.entity_kind);
    const dataSource = rec.provider === 'serpapi_google_maps' ? 'serpapi_google_maps' : 'google_places';
    const canonicalMapsUrl = rec.google_place_id
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${rec.name_en}, ${town}, UAE`
        )}&query_place_id=${encodeURIComponent(rec.google_place_id)}`
      : googleMapsPlaceSearchUrl(rec.name_en, town, rec.lat, rec.lng);
    const mapsUrl =
      rec.google_maps_url && !/^https?:\/\/maps\.google\.com\/\?cid=/i.test(rec.google_maps_url)
        ? rec.google_maps_url
        : canonicalMapsUrl;
    const liveOpenNow = computeLiveOpenNowFromPeriods(rec.opening_periods_json, rec.open_now);
    const hoursLabel =
      pickTodayHours(weekdays) ||
      rec.opening_hours_text ||
      'See Google Maps hours';
    const addrEn = rec.formatted_address || `${town}, ${townMeta.emirate_en}`;
    const addrAr = rec.formatted_address_ar || rec.formatted_address || `${townMeta.label_ar}، ${townMeta.emirate_ar}`;

    // 1. UTILITIES (ADNOC / SEHA Hospital / Police / Civil Defence)
    if (rec.entity_kind === 'utility') {
      const uType: DesertUtility['utility_type'] =
        rec.category === 'SEHA Hospital' ||
        rec.category === 'Police Station' ||
        rec.category === 'Civil Defence' ||
        rec.category === 'Tyre Inflation Bay'
          ? rec.category
          : 'ADNOC Fuel';

      utilities.push({
        slug: `gp-util-${slugify(town)}-${slugify(rec.name_en)}`,
        data_source: dataSource,
        google_place_id: rec.google_place_id,
        google_maps_url: mapsUrl,
        open_now: liveOpenNow,
        name_en: rec.name_en,
        name_ar: rec.name_ar || rec.name_en,
        town,
        town_ar: townMeta.label_ar,
        utility_type: uType,
        utility_type_ar: rec.category_ar,
        address_en: addrEn,
        address_ar: addrAr,
        lat: rec.lat,
        lng: rec.lng,
        phone_number:
          rec.phone_number ||
          (uType === 'SEHA Hospital' ? '998' : uType === 'Police Station' ? '999' : '+971800300'),
        emergency_number:
          uType === 'SEHA Hospital'
            ? '998'
            : uType === 'Police Station'
              ? '999'
              : uType === 'Civil Defence'
                ? '997'
                : null,
        open_24h:
          /24 hours/i.test(hoursLabel) ||
          (uType === 'SEHA Hospital' && looksLikeEmergencyHospital(`${rec.name_en} ${rec.name_ar || ''}`)),
        hours_en: hoursLabel,
        hours_ar: /24 hours/i.test(hoursLabel) ? 'مفتوح 24 ساعة' : hoursLabel,
        has_tyre_air: uType === 'ADNOC Fuel' || uType === 'Tyre Inflation Bay',
        has_ev_charger: /adnoc/i.test(rec.name_en),
        has_trauma_er: uType === 'SEHA Hospital' && looksLikeEmergencyHospital(`${rec.name_en} ${rec.name_ar || ''}`),
        notes_en: 'Utility listing from Google Maps.',
        notes_ar: 'بيانات المرفق من خرائط Google.',
        vehicle_tier: meta?.vehicle_tier ?? 0,
      });
      continue;
    }

    // 2. STAYS (Hotels / Resorts / Desert Camps)
    if (rec.entity_kind === 'stay') {
      const distKm = Math.max(0.4, haversineKm(townMeta.lat, townMeta.lng, rec.lat, rec.lng));
      const isCamp = /camp/i.test(`${rec.category} ${rec.name_en}`);
      stays.push({
        slug: `gp-stay-${slugify(town)}-${slugify(rec.name_en)}`,
        data_source: dataSource,
        google_place_id: rec.google_place_id,
        google_maps_url: mapsUrl,
        website_url: rec.website_url || null,
        photos,
        town,
        town_ar: townMeta.label_ar,
        route_type: 'Stay',
        route_type_ar: 'إقامة',
        route_code: null,
        title_en: rec.name_en,
        title_ar: rec.name_ar || rec.name_en,
        operator_en: addrEn,
        operator_ar: addrAr,
        origin_en: null,
        origin_ar: null,
        destination_en: town,
        destination_ar: townMeta.label_ar,
        departure_time: null,
        arrival_time: null,
        duration_en: null,
        duration_ar: null,
        frequency_en: null,
        frequency_ar: null,
        connections_en: null,
        connections_ar: null,
        price_aed: 0,
        price_unit_en: 'Check live rate',
        price_unit_ar: 'تحقق من السعر المباشر',
        wheelchair_accessible: Boolean(rec.wheelchair_accessible ?? !isCamp),
        no_4x4_required: !isCamp,
        stay_category_en: area ? `${rec.category} · ${area.en}` : rec.category,
        stay_category_ar: area ? `${rec.category_ar} · ${area.ar}` : rec.category_ar,
        rating: rec.rating != null ? Number(rec.rating) : null,
        review_count: rec.review_count || 0,
        family_friendly: true,
        distance_to_landmark_en: `${distKm.toFixed(1)} km from center`,
        distance_to_landmark_ar: `${distKm.toFixed(1)} كم من المركز`,
        lat: rec.lat,
        lng: rec.lng,
        // Only UAE mobiles can receive WhatsApp; landlines get a Call button instead
        whatsapp_number: whatsappNumberFor({ phone_number: rec.phone_number }),
        booking_notes_en:
          rec.editorial_summary ||
          `Google Maps listing${rec.phone_number ? ` · ${rec.phone_number}` : ''}.`,
        booking_notes_ar:
          rec.editorial_summary ||
          `سجل من خرائط Google${rec.phone_number ? ` · ${rec.phone_number}` : ''}.`,
        image_url: heroPhoto,
      });
      continue;
    }

    // 3. SOUQ STORES (Local shops, markets, oud perfumeries, date stores)
    if (rec.entity_kind === 'store') {
      const storeCat: SouqStore['category'] =
        rec.category === 'Perfume' ||
        rec.category === 'Dates and Sweets' ||
        rec.category === 'Clothing' ||
        rec.category === 'Food'
          ? rec.category
          : 'Crafts';
      stores.push({
        slug: `gp-store-${slugify(town)}-${slugify(rec.name_en)}`,
        fetched_at: rec.fetched_at || null,
        from_bundled_snapshot: rec.bundled_snapshot === true,
        poi_id: null,
        data_source: dataSource,
        google_place_id: rec.google_place_id,
        google_maps_url: mapsUrl,
        website_url: rec.website_url || null,
        photos,
        open_now: liveOpenNow,
        name_en: rec.name_en,
        name_ar: rec.name_ar || rec.name_en,
        town,
        town_ar: townMeta.label_ar,
        category: storeCat,
        category_ar: rec.category_ar,
        description_en: withArea(area?.en, rec.editorial_summary || addrEn),
        description_ar: withArea(area?.ar, rec.editorial_summary || addrAr),
        phone_number: rec.phone_number || null,
        // Only UAE mobiles can receive WhatsApp; landlines get a Call button instead
        whatsapp_number: whatsappNumberFor({ phone_number: rec.phone_number }),
        whatsapp_prefill_en: `Hello ${rec.name_en}, I found your shop on Athar in ${town} and would like to inquire.`,
        whatsapp_prefill_ar: `مرحباً ${rec.name_ar || rec.name_en}، وجدت متجركم عبر أثر في ${townMeta.label_ar} وأود الاستفسار.`,
        provenance_badge: meta?.provenance_badge || 'Unconfirmed',
        crowd_status: meta?.crowd_status || 'Unknown',
        rating: rec.rating != null ? Number(rec.rating) : null,
        review_count: rec.review_count || 0,
        hours: hoursLabel,
        hours_ar: hoursLabel,
        is_open: liveOpenNow !== false,
        lat: rec.lat,
        lng: rec.lng,
        image_url: heroPhoto,
      });
      continue;
    }

    // 4. EXPLORE POIS (Heritage, Forts, Museums, Oases, Viewpoints, Restaurants, Cafes)
    const isDining = rec.category === 'Food' || rec.category === 'Cafe';
    const tier: VehicleTier = meta?.vehicle_tier ?? 0;
    const tLabel = tierLabel(tier);
    const stepFree = meta ? meta.step_free : Boolean(rec.wheelchair_accessible);

    pois.push({
      slug: meta?.place_slug || `gp-${slugify(town)}-${slugify(rec.name_en)}`,
      google_place_id: rec.google_place_id,
      serpapi_data_id: rec.serpapi_data_id || null,
      data_source: dataSource,
      name_en: rec.name_en,
      name_ar: rec.name_ar || rec.name_en,
      town,
      town_ar: townMeta.label_ar,
      category: rec.category,
      category_ar: rec.category_ar,
      short_description_en: withArea(area?.en, rec.editorial_summary || addrEn),
      short_description_ar: withArea(area?.ar, rec.editorial_summary || addrAr),
      description_en:
        rec.editorial_summary ||
        `${rec.name_en}${rec.formatted_address ? ` — ${rec.formatted_address}` : ''}. Details from Google Maps.`,
      description_ar:
        rec.editorial_summary ||
        `${rec.name_ar || rec.name_en}${addrAr ? ` — ${addrAr}` : ''}. التفاصيل من خرائط Google.`,
      editorial_summary: rec.editorial_summary || null,
      address_en: addrEn,
      address_ar: addrAr,
      google_maps_url: mapsUrl,
      website_url: rec.website_url || null,
      menu_url: rec.menu_url || null,
      photos,
      menu_photos: menuPhotos,
      reviews,
      open_now: liveOpenNow,
      opening_hours_weekdays: weekdays,
      photo_attribution: photos[0]?.attribution || 'Google',
      fetched_at: rec.fetched_at || null,
      from_bundled_snapshot: rec.bundled_snapshot === true,
      provenance_badge: meta?.provenance_badge || 'Unconfirmed',
      provenance_note_en:
        meta?.provenance_note_en || 'Listing and photos from Google Maps. Not yet checked by the Athar team.',
      provenance_note_ar:
        meta?.provenance_note_ar || 'البيانات والصور من خرائط Google، ولم يتحقق منها فريق أثر بعد.',
      vehicle_tier: tier,
      vehicle_tier_label_en: tLabel.en,
      vehicle_tier_label_ar: tLabel.ar,
      crowd_status: meta?.crowd_status || 'Unknown',
      entry_fee: isDining ? 'Menu pricing' : 'Check Google Maps',
      entry_fee_ar: isDining ? 'حسب القائمة' : 'تحقق عبر خرائط Google',
      entry_fee_aed: 0,
      hours: hoursLabel,
      hours_ar: hoursLabel,
      best_time_to_visit: isDining ? 'Lunch or evening' : 'Morning or late afternoon',
      best_time_to_visit_ar: isDining ? 'الغداء أو المساء' : 'الصباح أو قبل الغروب',
      lat: rec.lat,
      lng: rec.lng,
      step_free: stepFree,
      ramp_slope:
        meta?.ramp_slope ||
        (rec.wheelchair_accessible === true
          ? 'Wheelchair-accessible entrance (Google)'
          : 'Not specified on Google'),
      ramp_slope_ar:
        meta?.ramp_slope_ar ||
        (rec.wheelchair_accessible === true
          ? 'مدخل مهيأ للكراسي المتحركة (Google)'
          : 'غير محدد على Google'),
      terrain_type: meta?.terrain_type || 'Not surveyed',
      terrain_type_ar: meta?.terrain_type_ar || 'غير ممسوح',
      shaded_retreat: meta?.shaded_retreat ?? isDining,
      accessibility_notes_en:
        meta?.accessibility_notes_en ||
        (rec.wheelchair_accessible === true
          ? 'Wheelchair-accessible entrance reported on Google Business Profile.'
          : 'Check directly with the venue for accessibility details.'),
      accessibility_notes_ar:
        meta?.accessibility_notes_ar ||
        (rec.wheelchair_accessible === true
          ? 'مدخل مهيأ للكراسي المتحركة حسب ملف Google.'
          : 'يُرجى التواصل مع المكان للاستفسار عن الإتاحة.'),
      rating: rec.rating != null ? Number(rec.rating) : null,
      review_count: rec.review_count || 0,
      price_level: rec.price_level || null,
      cuisine_en: isDining ? rec.category : null,
      cuisine_ar: isDining ? rec.category_ar : null,
      // Only UAE mobiles can receive WhatsApp; landlines get a Call button instead
        whatsapp_number: whatsappNumberFor({ phone_number: rec.phone_number }),
      phone_number: rec.phone_number || null,
      image_url: heroPhoto,
      family_friendly: true,
      near_rail_station: false,
      is_heritage_story: ['Fort', 'Museum', 'Heritage', 'Oasis'].includes(rec.category),
      heritage_story_title_en: rec.name_en,
      heritage_story_title_ar: rec.name_ar || rec.name_en,
      heritage_story_en: rec.editorial_summary || rec.formatted_address || null,
      heritage_story_ar: rec.editorial_summary || addrAr || null,
      is_happening_now: false,
      activity_title_en: null,
      activity_title_ar: null,
      activity_time_en: null,
      activity_time_ar: null,
      is_stargazing_spot: townMeta.bortleClass <= 3 && rec.category === 'Viewpoint',
      bortle_class: townMeta.bortleClass,
      recommended_sunset_exit_mins: townMeta.isDesert ? 45 : 0,
      tags: ['google-live', rec.category.toLowerCase(), town.toLowerCase()],
    });
  }

  return {
    pois,
    stores,
    stays,
    utilities,
    totalCount: pois.length + stores.length + stays.length + utilities.length,
    provider: bundleProvider || records[0]?.provider || null,
    fetchedAt: Date.now(),
    dataFetchedAt: newestTimestamp(records.map((r) => r.fetched_at)),
    isBundledSnapshot: records.length > 0 && records.every((r) => r.bundled_snapshot === true),
  };
}

let cacheTableUnavailable = false;

/**
 * Path 1: Read pre-synced / cached live Google records directly from Supabase `public.google_places_cache`.
 * Works with ZERO Google keys in the frontend bundle!
 */
async function readFromSupabaseGoogleCache(town: Town): Promise<RawCachedGoogleRecord[]> {
  if (!supabase || cacheTableUnavailable) return [];
  try {
    const { data, error } = await supabase
      .from('google_places_cache')
      .select('*')
      .eq('town', town)
      .order('review_count', { ascending: false })
      .limit(60);

    if (error) {
      if (
        error.code === 'PGRST205' ||
        error.code === '42P01' ||
        /google_places_cache|does not exist|schema cache/i.test(error.message || '')
      ) {
        cacheTableUnavailable = true;
      }
      return [];
    }
    if (!Array.isArray(data)) return [];
    return data as RawCachedGoogleRecord[];
  } catch {
    return [];
  }
}

/**
 * Path 2: Call Supabase Edge Function `places-proxy` (server-side Google Places API + optional SerpApi Menu Photos).
 */
async function fetchViaEdgeFunction(town: Town, forceRefresh = false): Promise<RawCachedGoogleRecord[]> {
  if (!isEdgeFunctionEnabled()) return [];
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 16000);
    const res = await fetch(`${SUPABASE_URL}/functions/v1/places-proxy`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ action: 'town', town, forceRefresh }),
    });
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as { ok?: boolean; records?: RawCachedGoogleRecord[] };
    return json.ok && Array.isArray(json.records) ? json.records : [];
  } catch {
    return [];
  }
}

/**
 * Path 3: Direct client Google Places API (New) across ALL 5 UAE categories for local dev testing
 * when `VITE_GOOGLE_PLACES_API_KEY` is provided in `.env`.
 */
async function fetchDirectGoogleAllCategories(town: Town): Promise<RawCachedGoogleRecord[]> {
  const apiKey = getDirectGoogleApiKey();
  if (!apiKey) return [];

  const meta = TOWN_COORDS[town];
  const buckets: {
    kind: 'poi' | 'store' | 'stay' | 'utility';
    bucket: 'heritage' | 'food' | 'souq' | 'stay' | 'utility';
    query: string;
    limit: number;
  }[] = [
    {
      kind: 'poi',
      bucket: 'heritage',
      query: `Historic forts, museums, oases and landmarks in ${town}, United Arab Emirates`,
      limit: 10,
    },
    {
      kind: 'poi',
      bucket: 'food',
      query: `Emirati restaurants and Arabic cafes in ${town}, United Arab Emirates`,
      limit: 10,
    },
    {
      kind: 'store',
      bucket: 'souq',
      query: `Traditional souq, oud perfume shop and date market in ${town}, United Arab Emirates`,
      limit: 8,
    },
    {
      kind: 'stay',
      bucket: 'stay',
      query: `Hotels, desert resorts and camps in ${town}, United Arab Emirates`,
      limit: 6,
    },
    {
      kind: 'utility',
      bucket: 'utility',
      query: `ADNOC service stations and hospitals in ${town}, United Arab Emirates`,
      limit: 6,
    },
  ];

  const fieldMask = [
    'places.id',
    'places.displayName',
    'places.formattedAddress',
    'places.location',
    'places.rating',
    'places.userRatingCount',
    'places.priceLevel',
    'places.internationalPhoneNumber',
    'places.nationalPhoneNumber',
    'places.websiteUri',
    'places.googleMapsUri',
    'places.regularOpeningHours',
    'places.currentOpeningHours',
    'places.primaryType',
    'places.primaryTypeDisplayName',
    'places.types',
    'places.editorialSummary',
    'places.photos',
    'places.accessibilityOptions',
  ].join(',');

  const seen = new Set<string>();
  const records: RawCachedGoogleRecord[] = [];
  const nowIso = new Date().toISOString();

  await Promise.all(
    buckets.map(async (b) => {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 9000);
        const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': fieldMask,
          },
          body: JSON.stringify({
            textQuery: b.query,
            maxResultCount: b.limit,
            locationBias: {
              circle: {
                center: { latitude: meta.lat, longitude: meta.lng },
                radius: Math.min(50000, meta.searchRadiusM),
              },
            },
          }),
        });
        window.clearTimeout(timer);
        if (!res.ok) return;
        const json = (await res.json()) as { places?: GooglePlaceV1[] };
        for (const p of json.places || []) {
          if (!p.id || !p.displayName?.text || !p.location?.latitude || !p.location?.longitude) continue;
          if (seen.has(p.id)) continue;
          seen.add(p.id);

          const text = `${p.displayName.text} ${p.primaryType || ''} ${(p.types || []).join(' ')}`.toLowerCase();
          let category = 'Heritage';
          let category_ar = 'تراث ومعلم';
          if (b.bucket === 'food') {
            const isCafe = /cafe|coffee|qahwa|bakery/.test(text);
            category = isCafe ? 'Cafe' : 'Food';
            category_ar = isCafe ? 'مقهى' : 'مطعم';
          } else if (b.bucket === 'souq') {
            category = /perfume|oud/.test(text)
              ? 'Perfume'
              : /date|sweet/.test(text)
                ? 'Dates and Sweets'
                : 'Crafts';
            category_ar =
              category === 'Perfume'
                ? 'عطور وعود'
                : category === 'Dates and Sweets'
                  ? 'تمور وحلويات'
                  : 'حرف وسوق';
          } else if (b.bucket === 'stay') {
            category = /camp/.test(text) ? 'Desert Camp' : /resort|palace/.test(text) ? 'Resort' : 'Hotel';
            category_ar =
              category === 'Desert Camp' ? 'مخيم صحراوي' : category === 'Resort' ? 'منتجع' : 'فندق';
          } else if (b.bucket === 'utility') {
            category = /hospital|clinic|medical|seha/.test(text) ? 'SEHA Hospital' : 'ADNOC Fuel';
            category_ar = category === 'SEHA Hospital' ? 'مستشفى / رعاية صحية' : 'محطة أدنوك للوقود';
          } else if (/fort|castle|qasr/.test(text)) {
            category = 'Fort';
            category_ar = 'قلعة';
          } else if (/museum/.test(text)) {
            category = 'Museum';
            category_ar = 'متحف';
          } else if (/oasis/.test(text)) {
            category = 'Oasis';
            category_ar = 'واحة';
          }

          const photos: PlacePhoto[] = (p.photos || [])
            .slice(0, 6)
            .filter((ph) => Boolean(ph.name))
            .map((ph) => ({
              url: buildDirectPhotoUrl(ph.name!, apiKey, 800),
              attribution: ph.authorAttributions?.[0]?.displayName || 'Google',
              photoName: ph.name!,
            }));

          const weekdays =
            p.currentOpeningHours?.weekdayDescriptions ||
            p.regularOpeningHours?.weekdayDescriptions ||
            [];
          const openNow =
            typeof p.currentOpeningHours?.openNow === 'boolean'
              ? p.currentOpeningHours.openNow
              : typeof p.regularOpeningHours?.openNow === 'boolean'
                ? p.regularOpeningHours.openNow
                : null;

          records.push({
            google_place_id: p.id,
            town,
            town_ar: meta.label_ar,
            entity_kind: b.kind,
            category,
            category_ar,
            name_en: p.displayName.text,
            name_ar: p.displayName.text,
            formatted_address: p.formattedAddress || null,
            lat: p.location.latitude,
            lng: p.location.longitude,
            phone_number: p.internationalPhoneNumber || p.nationalPhoneNumber || null,
            website_url: p.websiteUri || null,
            google_maps_url:
              p.googleMapsUri || `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(p.id)}`,
            rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : null,
            review_count: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
            price_level: mapPriceLevel(p.priceLevel),
            open_now: openNow,
            opening_hours_text: weekdays[0] ? weekdays[0].replace(/^[A-Za-z]+:\s*/, '') : null,
            weekday_descriptions_json: weekdays,
            photos_json: photos,
            menu_photos_json: [],
            reviews_json: [],
            editorial_summary: p.editorialSummary?.text || null,
            wheelchair_accessible:
              typeof p.accessibilityOptions?.wheelchairAccessibleEntrance === 'boolean'
                ? p.accessibilityOptions.wheelchairAccessibleEntrance
                : null,
            provider: 'google_places_api',
            fetched_at: nowIso,
          });
        }
      } catch {
        // Non-fatal per bucket
      }
    })
  );

  return records;
}

const BUNDLED_SNAPSHOT = staticGoogleSnapshotJson as unknown as StaticSnapshotPayload;

function readFromStaticGoogleSnapshotSync(town: Town): RawCachedGoogleRecord[] {
  const list = BUNDLED_SNAPSHOT?.towns?.[town];
  return Array.isArray(list) ? list.map((r) => ({ ...r, bundled_snapshot: true })) : [];
}

async function readFromStaticGoogleSnapshot(town: Town): Promise<RawCachedGoogleRecord[]> {
  return readFromStaticGoogleSnapshotSync(town);
}

/**
 * Synchronous Frame-0 town hydration from the bundled keyless Google Places & SerpApi Menu snapshot.
 * Never depends on network fetch, never flashes "Offline Cached", and always computes live UAE open_now.
 */
export function getSynchronousGoogleTownBundle(
  town: Town,
  placeMetadata: PlaceMetadata[]
): GoogleTownBundle {
  const records = readFromStaticGoogleSnapshotSync(town);
  if (records.length === 0) {
    return {
      pois: [],
      stores: [],
      stays: [],
      utilities: [],
      totalCount: 0,
      provider: null,
      fetchedAt: Date.now(),
    };
  }
  return hydrateGoogleRecords(records, town, placeMetadata);
}

/**
 * Synchronously pick a real, verified Google photograph for the active town's hero backdrop
 * (prefers iconic Fort/Oasis/Heritage/Resort landmarks with highest review counts — zero AI art).
 */
export function getGoogleTownHeroPhoto(town: Town): string | null {
  // Curated first, so a banner never shows an excluded place or one from another emirate
  const records = readFromStaticGoogleSnapshotSync(town).flatMap((r) => {
    const curated = curateRecord(r, town);
    return curated && !curated.areaLabel ? [curated.record] : [];
  });
  if (records.length === 0) return null;

  const scenic = records
    .filter(
      (r) =>
        (r.entity_kind === 'poi' || r.entity_kind === 'stay') &&
        ['Fort', 'Oasis', 'Heritage', 'Museum', 'Viewpoint', 'Resort'].includes(r.category) &&
        Array.isArray(r.photos_json) &&
        r.photos_json.length > 0 &&
        Boolean(r.photos_json[0]?.url)
    )
    .sort((a, b) => (b.review_count || 0) - (a.review_count || 0));

  if (scenic[0]?.photos_json?.[0]?.url) return scenic[0].photos_json[0].url;

  const anyPhoto = records.find(
    (r) => Array.isArray(r.photos_json) && r.photos_json.length > 0 && Boolean(r.photos_json[0]?.url)
  );
  return anyPhoto?.photos_json?.[0]?.url || null;
}

/** All real Google Souq stores across all 9 UAE towns for rich category browsing with zero AI placeholders. */
export function getAllSnapshotGoogleStores(placeMetadata: PlaceMetadata[]): SouqStore[] {
  const all: SouqStore[] = [];
  const towns = Object.keys(BUNDLED_SNAPSHOT?.towns || {}) as Town[];
  for (const t of towns) {
    const storeRecs = readFromStaticGoogleSnapshotSync(t).filter((r) => r.entity_kind === 'store');
    if (storeRecs.length > 0) {
      all.push(...hydrateGoogleRecords(storeRecs, t, placeMetadata).stores);
    }
  }
  return all;
}

/** All real Google hospitals & ADNOC stations across all 9 UAE towns for nationwide live GPS SOS routing. */
export function getAllSnapshotGoogleUtilities(placeMetadata: PlaceMetadata[]): DesertUtility[] {
  const all: DesertUtility[] = [];
  const towns = Object.keys(BUNDLED_SNAPSHOT?.towns || {}) as Town[];
  for (const t of towns) {
    const utilRecs = readFromStaticGoogleSnapshotSync(t).filter((r) => r.entity_kind === 'utility');
    if (utilRecs.length > 0) {
      all.push(...hydrateGoogleRecords(utilRecs, t, placeMetadata).utilities);
    }
  }
  return all;
}

/** All real Google POIs across all 9 UAE towns for nationwide live GPS nearest-landmark lookup. */
export function getAllSnapshotGooglePois(placeMetadata: PlaceMetadata[]): Poi[] {
  const all: Poi[] = [];
  const towns = Object.keys(BUNDLED_SNAPSHOT?.towns || {}) as Town[];
  for (const t of towns) {
    const poiRecs = readFromStaticGoogleSnapshotSync(t).filter((r) => r.entity_kind === 'poi');
    if (poiRecs.length > 0) {
      all.push(...hydrateGoogleRecords(poiRecs, t, placeMetadata).pois);
    }
  }
  return all;
}

async function findSnapshotRecordForPoi(poi: Poi): Promise<RawCachedGoogleRecord | null> {
  const list = readFromStaticGoogleSnapshotSync(poi.town);
  if (list.length === 0) return null;
  if (poi.google_place_id) {
    const byId = list.find((r) => r.google_place_id === poi.google_place_id);
    if (byId) return byId;
  }
  const norm = normalizeName(poi.name_en);
  return (
    list.find((r) => normalizeName(r.name_en) === norm) ||
    list.find((r) => haversineKm(poi.lat, poi.lng, r.lat, r.lng) < 0.14) ||
    null
  );
}

/**
 * Primary town loader: pulls REAL Google POI data across all 5 categories via:
 * 1) Local browser cache (30 min, live UAE open_now recomputed on hydration)
 * 2) Supabase Edge Function `places-proxy` (when VITE_GOOGLE_PLACES_USE_EDGE_FUNCTION=true)
 * 3) Direct Google Places API (New) (when VITE_GOOGLE_PLACES_API_KEY is set locally)
 * 4) Supabase `public.google_places_cache` (when VITE_GOOGLE_PLACES_USE_SUPABASE_CACHE=true)
 * 5) Keyless verified Google Places + SerpApi Menu snapshot (`./data/google-places-snapshot.json`)
 */
export async function fetchGooglePlacesForTown(
  town: Town,
  placeMetadata: PlaceMetadata[],
  forceRefresh = false
): Promise<GoogleTownBundle> {
  const empty: GoogleTownBundle = {
    pois: [],
    stores: [],
    stays: [],
    utilities: [],
    totalCount: 0,
    provider: null,
    fetchedAt: Date.now(),
  };

  const cacheKey = `${GOOGLE_TOWN_CACHE_PREFIX}${slugify(town)}`;
  if (!forceRefresh) {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { records: RawCachedGoogleRecord[]; fetchedAt: number };
        if (
          Array.isArray(parsed.records) &&
          parsed.records.length > 0 &&
          Date.now() - parsed.fetchedAt < GOOGLE_TOWN_TTL_MS
        ) {
          return hydrateGoogleRecords(parsed.records, town, placeMetadata);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  let records: RawCachedGoogleRecord[] = [];
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;

  // 1. Server-side Edge Function `places-proxy` (when explicitly enabled)
  if (online && isEdgeFunctionEnabled()) {
    records = await fetchViaEdgeFunction(town, forceRefresh);
  }

  // 2. Local dev direct Google Places API (New) (when VITE key is explicitly set)
  if (records.length === 0 && online && getDirectGoogleApiKey()) {
    records = await fetchDirectGoogleAllCategories(town);
  }

  // 3. Optional Supabase DB live cache (when explicitly enabled)
  if (records.length === 0 && online && !forceRefresh && isSupabaseCacheExplicitlyEnabled()) {
    records = await readFromSupabaseGoogleCache(town);
  }

  // 4. Verified keyless Google Places & SerpApi Menu snapshot (all 9 UAE towns, zero exposed keys)
  if (records.length === 0) {
    records = await readFromStaticGoogleSnapshot(town);
  }

  // 5. Fallback check on Supabase DB cache if snapshot was missing for any reason
  if (records.length === 0 && online && !forceRefresh && supabase && !isSupabaseCacheExplicitlyEnabled()) {
    records = await readFromSupabaseGoogleCache(town);
  }

  if (records.length > 0) {
    records = mergeLiveWithSnapshot(fillMissingPhotosFromSnapshot(records, town), town);
    // Only cache fetched data: the bundled snapshot is always available, and caching it would
    // block live retries for the whole TTL after one failed fetch
    if (!records.every((r) => r.bundled_snapshot === true)) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ records, fetchedAt: Date.now() }));
      } catch {
        // ignore quota errors
      }
    }
    return hydrateGoogleRecords(records, town, placeMetadata);
  }

  return empty;
}

/**
 * On-demand Place Details enrichment when opening `PlaceDetailModal`:
 * Uses live Edge Function / Direct API when configured, or resolves rich verified
 * details (Google photos, SerpApi Menu Photos, live UAE open_now, weekly hours,
 * phone, website, Arabic localized name & Google user reviews) from the Google snapshot.
 */
export async function fetchGooglePlaceDetails(poi: Poi): Promise<GooglePlaceLiveDetails | null> {
  const isDining = poi.category === 'Food' || poi.category === 'Cafe';
  const cacheId = poi.google_place_id || poi.slug;
  const cacheKey = `${GOOGLE_DETAIL_CACHE_PREFIX}${slugify(cacheId)}`;
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;

  // Option A: Live Supabase Edge Function `places-proxy` (handles Google Places + SerpApi Menu Photos!)
  if (online && isEdgeFunctionEnabled()) {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { details: GooglePlaceLiveDetails; cachedAt: number };
        if (parsed.details && Date.now() - parsed.cachedAt < GOOGLE_DETAIL_TTL_MS) {
          return parsed.details;
        }
      }
    } catch {
      // ignore
    }

    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 12000);
      const res = await fetch(`${SUPABASE_URL}/functions/v1/places-proxy`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'details',
          placeId: poi.google_place_id || undefined,
          dataId: poi.serpapi_data_id || undefined,
          name: poi.name_en,
          town: poi.town,
          lat: poi.lat,
          lng: poi.lng,
          isDining,
        }),
      });
      window.clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as { ok?: boolean; details?: GooglePlaceLiveDetails };
        if (json.ok && json.details) {
          try {
            localStorage.setItem(cacheKey, JSON.stringify({ details: json.details, cachedAt: Date.now() }));
          } catch {
            // ignore
          }
          return json.details;
        }
      }
    } catch {
      // Fall through to snapshot
    }
  }

  // Option B: Direct Google Places API (New) Details for local testing
  const apiKey = online ? getDirectGoogleApiKey() : null;
  if (!apiKey || !poi.google_place_id) {
    // A place that arrived from a live fetch already has fresher data than the snapshot: don't overwrite it
    if (poi.from_bundled_snapshot === false) return null;
    // Option C: Resolve authentic details & live UAE-time open_now from the Google snapshot
    const rec = await findSnapshotRecordForPoi(poi);
    if (!rec) return null;
    const weekdays = Array.isArray(rec.weekday_descriptions_json) ? rec.weekday_descriptions_json : [];
    return {
      placeId: rec.google_place_id || null,
      dataId: rec.serpapi_data_id || null,
      name_ar: rec.name_ar || null,
      phone_number: rec.phone_number || null,
      website_url: rec.website_url || null,
      google_maps_url:
        rec.google_maps_url && !/^https?:\/\/maps\.google\.com\/\?cid=/i.test(rec.google_maps_url)
          ? rec.google_maps_url
          : poi.google_maps_url || googleMapsPlaceSearchUrl(rec.name_en, rec.town, rec.lat, rec.lng),
      menu_url: rec.menu_url || null,
      open_now: computeLiveOpenNowFromPeriods(rec.opening_periods_json, rec.open_now),
      weekday_descriptions: weekdays,
      rating: rec.rating != null ? Number(rec.rating) : null,
      review_count: rec.review_count || 0,
      editorial_summary: rec.editorial_summary || null,
      wheelchair_accessible:
        typeof rec.wheelchair_accessible === 'boolean' ? rec.wheelchair_accessible : null,
      photos: Array.isArray(rec.photos_json) ? rec.photos_json.filter((p) => Boolean(p?.url)) : [],
      menu_photos: Array.isArray(rec.menu_photos_json)
        ? rec.menu_photos_json.filter((p) => Boolean(p?.url))
        : [],
      reviews: Array.isArray(rec.reviews_json)
        ? rec.reviews_json.filter((r) => Boolean(r?.text))
        : [],
      fetchedAt: rec.fetched_at || new Date().toISOString(),
    };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 9000);
    const res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(poi.google_place_id)}`,
      {
        signal: controller.signal,
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': [
            'id',
            'displayName',
            'internationalPhoneNumber',
            'nationalPhoneNumber',
            'websiteUri',
            'googleMapsUri',
            'regularOpeningHours',
            'currentOpeningHours',
            'rating',
            'userRatingCount',
            'editorialSummary',
            'photos',
            'reviews',
            'accessibilityOptions',
          ].join(','),
        },
      }
    );
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const p = (await res.json()) as GooglePlaceV1;

    const details: GooglePlaceLiveDetails = {
      placeId: p.id || poi.google_place_id,
      dataId: null,
      name_ar: null,
      phone_number: p.internationalPhoneNumber || p.nationalPhoneNumber || null,
      website_url: p.websiteUri || null,
      google_maps_url: p.googleMapsUri || poi.google_maps_url || null,
      menu_url: null,
      open_now:
        typeof p.currentOpeningHours?.openNow === 'boolean'
          ? p.currentOpeningHours.openNow
          : typeof p.regularOpeningHours?.openNow === 'boolean'
            ? p.regularOpeningHours.openNow
            : null,
      weekday_descriptions:
        p.currentOpeningHours?.weekdayDescriptions ||
        p.regularOpeningHours?.weekdayDescriptions ||
        [],
      rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : null,
      review_count: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
      editorial_summary: p.editorialSummary?.text || null,
      wheelchair_accessible:
        typeof p.accessibilityOptions?.wheelchairAccessibleEntrance === 'boolean'
          ? p.accessibilityOptions.wheelchairAccessibleEntrance
          : null,
      photos: (p.photos || [])
        .slice(0, 10)
        .filter((ph) => Boolean(ph.name))
        .map((ph) => ({
          url: buildDirectPhotoUrl(ph.name!, apiKey, 1000),
          attribution: ph.authorAttributions?.[0]?.displayName || 'Google',
          photoName: ph.name!,
        })),
      menu_photos: [],
      reviews: (p.reviews || [])
        .slice(0, 5)
        .filter((r) => Boolean(r.text?.text))
        .map((r) => ({
          author: r.authorAttribution?.displayName || 'Google Reviewer',
          rating: typeof r.rating === 'number' ? r.rating : null,
          text: r.text!.text!,
          relativeTime: r.relativePublishTimeDescription || null,
        })),
      fetchedAt: new Date().toISOString(),
    };

    try {
      localStorage.setItem(cacheKey, JSON.stringify({ details, cachedAt: Date.now() }));
    } catch {
      // ignore
    }
    return details;
  } catch {
    return null;
  }
}
