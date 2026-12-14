// =============================================================================
// Supabase Edge Function: supabase/functions/places-proxy/index.ts
// Server-side real-data Google POI backend for Athar | أثر
//
// Supported server secrets (set via `supabase secrets set`):
//   1. GOOGLE_PLACES_API_KEY  — Official Google Places API (New) (primary:
//      real Google venue/food photos, live openNow, hours, phones, websites,
//      ratings, reviews, addresses, wheelchair accessibility, coordinates).
//   2. SERPAPI_API_KEY        — Optional SerpApi Google Maps & Menu Photos
//      engine (adds Google Maps dedicated "Menu" tab photographs + menu links,
//      or operates standalone if GOOGLE_PLACES_API_KEY is unset).
//
// Auto-provided by Supabase Edge runtime for DB write-through caching:
//   - SUPABASE_URL
//   - SUPABASE_SERVICE_ROLE_KEY
//
// Deploy:
//   supabase secrets set GOOGLE_PLACES_API_KEY="..."
//   supabase secrets set SERPAPI_API_KEY="..."           # optional for Google Menu photos
//   supabase functions deploy places-proxy --no-verify-jwt
// =============================================================================

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

interface TownSpec {
  id: string;
  ar: string;
  lat: number;
  lng: number;
  radiusM: number;
}

const UAE_TOWNS: Record<string, TownSpec> = {
  Liwa: { id: 'Liwa', ar: 'ليوا', lat: 23.1333, lng: 53.7833, radiusM: 32000 },
  'Al Ain': { id: 'Al Ain', ar: 'العين', lat: 24.2075, lng: 55.7447, radiusM: 18000 },
  'Abu Dhabi': { id: 'Abu Dhabi', ar: 'أبوظبي', lat: 24.4539, lng: 54.3773, radiusM: 16000 },
  Dubai: { id: 'Dubai', ar: 'دبي', lat: 25.2048, lng: 55.2708, radiusM: 16000 },
  Sharjah: { id: 'Sharjah', ar: 'الشارقة', lat: 25.3463, lng: 55.4209, radiusM: 14000 },
  Fujairah: { id: 'Fujairah', ar: 'الفجيرة', lat: 25.1288, lng: 56.3265, radiusM: 16000 },
  'Ras Al Khaimah': { id: 'Ras Al Khaimah', ar: 'رأس الخيمة', lat: 25.7895, lng: 55.9432, radiusM: 18000 },
  Ajman: { id: 'Ajman', ar: 'عجمان', lat: 25.4052, lng: 55.5136, radiusM: 12000 },
  'Umm Al Quwain': { id: 'Umm Al Quwain', ar: 'أم القيوين', lat: 25.5647, lng: 55.5552, radiusM: 14000 },
};

export interface PhotoRecord {
  url: string;
  attribution?: string | null;
  category?: string | null;
  photoName?: string | null;
}

export interface ReviewRecord {
  author: string;
  rating: number | null;
  text: string;
  relativeTime: string | null;
}

export interface CachedGoogleRecord {
  google_place_id: string;
  serpapi_data_id: string | null;
  town: string;
  town_ar: string;
  entity_kind: 'poi' | 'store' | 'stay' | 'utility';
  category: string;
  category_ar: string;
  name_en: string;
  name_ar: string;
  formatted_address: string | null;
  lat: number;
  lng: number;
  phone_number: string | null;
  website_url: string | null;
  google_maps_url: string | null;
  menu_url: string | null;
  rating: number | null;
  review_count: number;
  price_level: string | null;
  open_now: boolean | null;
  opening_hours_text: string | null;
  weekday_descriptions_json: string[];
  photos_json: PhotoRecord[];
  menu_photos_json: PhotoRecord[];
  reviews_json: ReviewRecord[];
  editorial_summary: string | null;
  wheelchair_accessible: boolean | null;
  provider: 'google_places_api' | 'serpapi_google_maps' | 'hybrid_google';
  fetched_at: string;
  expires_at: string;
}

interface GooglePlaceV1 {
  id?: string;
  displayName?: { text?: string; languageCode?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[]; openNow?: boolean };
  currentOpeningHours?: { weekdayDescriptions?: string[]; openNow?: boolean };
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  types?: string[];
  editorialSummary?: { text?: string };
  photos?: {
    name?: string;
    authorAttributions?: { displayName?: string }[];
  }[];
  reviews?: {
    rating?: number;
    relativePublishTimeDescription?: string;
    text?: { text?: string };
    authorAttribution?: { displayName?: string };
  }[];
  accessibilityOptions?: {
    wheelchairAccessibleEntrance?: boolean;
    wheelchairAccessibleParking?: boolean;
    wheelchairAccessibleRestroom?: boolean;
    wheelchairAccessibleSeating?: boolean;
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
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

function classifyPlace(
  bucket: 'heritage' | 'food' | 'souq' | 'stay' | 'utility',
  name: string,
  primaryType: string,
  types: string[]
): { entity_kind: CachedGoogleRecord['entity_kind']; category: string; category_ar: string } {
  const text = `${name} ${primaryType} ${types.join(' ')}`.toLowerCase();

  if (bucket === 'utility') {
    if (/hospital|clinic|medical|seha|مستشفى|صحة/.test(text)) {
      return { entity_kind: 'utility', category: 'SEHA Hospital', category_ar: 'مستشفى / رعاية صحية' };
    }
    if (/police|شرطة/.test(text)) {
      return { entity_kind: 'utility', category: 'Police Station', category_ar: 'مركز شرطة' };
    }
    if (/fire|civil defence|الدفاع المدني/.test(text)) {
      return { entity_kind: 'utility', category: 'Civil Defence', category_ar: 'الدفاع المدني' };
    }
    return { entity_kind: 'utility', category: 'ADNOC Fuel', category_ar: 'محطة أدنوك للوقود' };
  }

  if (bucket === 'stay') {
    if (/camp|glamp|desert camp|مخيم/.test(text)) {
      return { entity_kind: 'stay', category: 'Desert Camp', category_ar: 'مخيم صحراوي' };
    }
    if (/resort|palace|منتجع|قصر/.test(text)) {
      return { entity_kind: 'stay', category: 'Resort', category_ar: 'منتجع' };
    }
    return { entity_kind: 'stay', category: 'Hotel', category_ar: 'فندق' };
  }

  if (bucket === 'souq') {
    if (/perfume|oud|bakhoor|fragrance|عطر|عود/.test(text)) {
      return { entity_kind: 'store', category: 'Perfume', category_ar: 'عطور وعود' };
    }
    if (/date|sweet|confection|halwa|تمر|حلو/.test(text)) {
      return { entity_kind: 'store', category: 'Dates and Sweets', category_ar: 'تمور وحلويات' };
    }
    if (/cloth|textile|tailor|abaya|ملابس/.test(text)) {
      return { entity_kind: 'store', category: 'Clothing', category_ar: 'ملابس تراثية' };
    }
    if (/bakery|spice|grocery|market|food/.test(text)) {
      return { entity_kind: 'store', category: 'Food', category_ar: 'مأكولات' };
    }
    return { entity_kind: 'store', category: 'Crafts', category_ar: 'حرف وسوق' };
  }

  if (bucket === 'food') {
    const isCafe = /cafe|coffee|qahwa|bakery|tea|مقهى|قهوة/.test(text);
    return {
      entity_kind: 'poi',
      category: isCafe ? 'Cafe' : 'Food',
      category_ar: isCafe ? 'مقهى' : 'مطعم',
    };
  }

  // Heritage / landmark / attraction
  if (/fort|castle|qasr|حصن|قلعة|قصر/.test(text)) {
    return { entity_kind: 'poi', category: 'Fort', category_ar: 'قلعة' };
  }
  if (/museum|gallery|متحف/.test(text)) {
    return { entity_kind: 'poi', category: 'Museum', category_ar: 'متحف' };
  }
  if (/oasis|park|garden|واحة/.test(text)) {
    return { entity_kind: 'poi', category: 'Oasis', category_ar: 'واحة' };
  }
  if (/dune|desert|viewpoint|mountain|jebel|كثبان|جبل/.test(text)) {
    return { entity_kind: 'poi', category: 'Viewpoint', category_ar: 'مطل ومعلم طبيعي' };
  }
  return { entity_kind: 'poi', category: 'Heritage', category_ar: 'تراث ومعلم' };
}

/**
 * Google Text Search only *biases* results toward the town, so popular places from other cities
 * (e.g. Dubai or Abu Dhabi city for a Liwa query) come back too. Anything farther than this from the
 * town centre is dropped before caching. Keep in step with OUTSIDE_TOWN rule in src/services/placeCuration.ts.
 */
function maxTownDistanceKm(town: TownSpec): number {
  return Math.max(40, (town.radiusM / 1000) * 3);
}

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(toRad(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Google photo lookups (`/media`) are billed per photo and are switched OFF by default.
 * Set the Edge Function secret GOOGLE_PHOTOS_ENABLED=true to turn them back on.
 * While off, records come back with empty photos_json and the app keeps the photos it already has.
 */
const GOOGLE_PHOTOS_ENABLED = Deno.env.get('GOOGLE_PHOTOS_ENABLED')?.trim() === 'true';

/**
 * Server key for writing to google_places_cache (bypasses RLS).
 * Prefers the new SUPABASE_SECRET_KEYS (a JSON object of name -> key, e.g. {"default":"sb_secret_..."}),
 * falling back to the deprecated SUPABASE_SERVICE_ROLE_KEY (legacy JWT).
 */
function readServerKey(): { key: string; source: 'SUPABASE_SECRET_KEYS' | 'SUPABASE_SERVICE_ROLE_KEY' | 'none' } {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS')?.trim();
  if (raw) {
    if (raw.startsWith('sb_secret_')) return { key: raw, source: 'SUPABASE_SECRET_KEYS' };
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const keys = parsed as Record<string, unknown>;
        const pick = typeof keys.default === 'string' ? keys.default : Object.values(keys).find((v) => typeof v === 'string');
        if (typeof pick === 'string' && pick.trim()) return { key: pick.trim(), source: 'SUPABASE_SECRET_KEYS' };
      }
    } catch {
      console.error('[places-proxy] SUPABASE_SECRET_KEYS is set but is not valid JSON; falling back to SUPABASE_SERVICE_ROLE_KEY');
    }
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() || '';
  return legacy ? { key: legacy, source: 'SUPABASE_SERVICE_ROLE_KEY' } : { key: '', source: 'none' };
}

/**
 * Headers for server-side PostgREST calls. New `sb_secret_` keys go in the apikey header only
 * (they are not JWTs, so they must not be sent as a Bearer token); legacy JWT keys need both.
 */
function serverRestHeaders(serviceKey: string): Record<string, string> {
  return serviceKey.startsWith('sb_')
    ? { apikey: serviceKey }
    : { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}

/** Short, secret-free description of a failed PostgREST response, for logs and the debug payload. */
async function describeRestError(res: Response): Promise<string> {
  let body = '';
  try {
    body = (await res.text()).slice(0, 500);
  } catch {
    // body unreadable: status alone is still useful
  }
  return `HTTP ${res.status}${body ? `: ${body}` : ''}`;
}

/**
 * Resolve a Google Places v1 photo resource name into a direct public Google CDN URL
 * (`lh3.googleusercontent.com/...`) via `skipHttpRedirect=true`, keeping the API key strictly server-side.
 */
async function resolveGooglePhotoUri(
  photoName: string,
  apiKey: string,
  maxWidthPx = 900
): Promise<string | null> {
  if (!GOOGLE_PHOTOS_ENABLED) return null;
  try {
    const url = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${maxWidthPx}&skipHttpRedirect=true`;
    const res = await fetch(url, {
      headers: { 'X-Goog-Api-Key': apiKey },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { photoUri?: string };
    return data.photoUri || null;
  } catch {
    return null;
  }
}

async function resolvePhotosBatch(
  photos: GooglePlaceV1['photos'],
  apiKey: string,
  limit = 4,
  maxWidthPx = 900
): Promise<PhotoRecord[]> {
  if (!GOOGLE_PHOTOS_ENABLED || !Array.isArray(photos) || photos.length === 0) return [];
  const slice = photos.slice(0, limit).filter((p) => Boolean(p?.name));
  const resolved = await Promise.all(
    slice.map(async (p): Promise<PhotoRecord | null> => {
      const uri = await resolveGooglePhotoUri(p.name!, apiKey, maxWidthPx);
      if (!uri) return null;
      return {
        url: uri,
        attribution: p.authorAttributions?.[0]?.displayName || 'Google',
        photoName: p.name!,
      };
    })
  );
  return resolved.filter((r): r is PhotoRecord => Boolean(r));
}

async function searchGooglePlacesText(
  textQuery: string,
  town: TownSpec,
  apiKey: string,
  maxResultCount = 10,
  languageCode: 'en' | 'ar' = 'en'
): Promise<GooglePlaceV1[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': [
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
      ].join(','),
    },
    body: JSON.stringify({
      textQuery,
      languageCode,
      maxResultCount,
      locationBias: {
        circle: {
          center: { latitude: town.lat, longitude: town.lng },
          radius: Math.min(50000, town.radiusM),
        },
      },
    }),
  });

  if (!res.ok) return [];
  const json = (await res.json()) as { places?: GooglePlaceV1[] };
  return Array.isArray(json.places) ? json.places : [];
}

async function fetchGooglePlaceDetailsV1(
  placeId: string,
  apiKey: string,
  languageCode: 'en' | 'ar' = 'en'
): Promise<GooglePlaceV1 | null> {
  const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=${languageCode}`;
  const res = await fetch(url, {
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': [
        'id',
        'displayName',
        'formattedAddress',
        'location',
        'rating',
        'userRatingCount',
        'priceLevel',
        'internationalPhoneNumber',
        'nationalPhoneNumber',
        'websiteUri',
        'googleMapsUri',
        'regularOpeningHours',
        'currentOpeningHours',
        'primaryType',
        'primaryTypeDisplayName',
        'types',
        'editorialSummary',
        'photos',
        'reviews',
        'accessibilityOptions',
      ].join(','),
    },
  });
  if (!res.ok) return null;
  return (await res.json()) as GooglePlaceV1;
}

/**
 * Optional SerpApi Google Maps Photos engine:
 * Fetches actual Google Maps "Menu" category photographs for a venue by its `data_id`
 * (or resolves `data_id` first via `engine=google_maps` using name + town).
 */
async function fetchSerpApiMenuAndPhotos(
  serpApiKey: string,
  params: { dataId?: string | null; query?: string; lat?: number; lng?: number }
): Promise<{
  dataId: string | null;
  menuUrl: string | null;
  menuPhotos: PhotoRecord[];
  venuePhotos: PhotoRecord[];
  phone: string | null;
  website: string | null;
  openNow: boolean | null;
  hoursText: string | null;
}> {
  let dataId = params.dataId || null;
  let menuUrl: string | null = null;
  let phone: string | null = null;
  let website: string | null = null;
  let openNow: boolean | null = null;
  let hoursText: string | null = null;

  try {
    if (!dataId && params.query) {
      const searchUrl = new URL('https://serpapi.com/search.json');
      searchUrl.searchParams.set('engine', 'google_maps');
      searchUrl.searchParams.set('q', params.query);
      if (params.lat != null && params.lng != null) {
        searchUrl.searchParams.set('ll', `@${params.lat},${params.lng},14z`);
      }
      searchUrl.searchParams.set('hl', 'en');
      searchUrl.searchParams.set('api_key', serpApiKey);

      const res = await fetch(searchUrl.toString());
      if (res.ok) {
        const json = (await res.json()) as {
          place_results?: {
            data_id?: string;
            phone?: string;
            website?: string;
            open_state?: string;
            menu?: { link?: string };
          };
          local_results?: {
            data_id?: string;
            phone?: string;
            website?: string;
            open_state?: string;
          }[];
        };
        const hit = json.place_results || json.local_results?.[0];
        if (hit) {
          dataId = hit.data_id || null;
          phone = hit.phone || null;
          website = hit.website || null;
          hoursText = hit.open_state || null;
          if (hit.open_state) {
            if (/^open/i.test(hit.open_state)) openNow = true;
            else if (/^closed/i.test(hit.open_state)) openNow = false;
          }
          if (json.place_results?.menu?.link) {
            menuUrl = json.place_results.menu.link;
          }
        }
      }
    }

    if (!dataId) {
      return { dataId: null, menuUrl, menuPhotos: [], venuePhotos: [], phone, website, openNow, hoursText };
    }

    // Step 1: Fetch Google Maps photos categories for this place
    const photosUrl = new URL('https://serpapi.com/search.json');
    photosUrl.searchParams.set('engine', 'google_maps_photos');
    photosUrl.searchParams.set('data_id', dataId);
    photosUrl.searchParams.set('hl', 'en');
    photosUrl.searchParams.set('api_key', serpApiKey);

    const photosRes = await fetch(photosUrl.toString());
    if (!photosRes.ok) {
      return { dataId, menuUrl, menuPhotos: [], venuePhotos: [], phone, website, openNow, hoursText };
    }
    const photosJson = (await photosRes.json()) as {
      categories?: { id?: string; title?: string }[];
      photos?: { image?: string; thumbnail?: string; user?: { name?: string } }[];
    };

    const venuePhotos: PhotoRecord[] = (photosJson.photos || [])
      .slice(0, 8)
      .filter((p) => Boolean(p.image || p.thumbnail))
      .map((p) => ({
        url: p.image || p.thumbnail!,
        attribution: p.user?.name || 'Google Maps',
        category: 'All',
      }));

    // Step 2: Query Google Maps "Menu" photo category directly (`CgIYIQ` is Google's canonical Menu category ID)
    const menuCat = (photosJson.categories || []).find((c) =>
      /menu|قائمة/i.test(c.title || '')
    );
    const menuCategoryId = menuCat?.id || 'CgIYIQ';

    let menuPhotos: PhotoRecord[] = [];
    {
      const menuUrlReq = new URL('https://serpapi.com/search.json');
      menuUrlReq.searchParams.set('engine', 'google_maps_photos');
      menuUrlReq.searchParams.set('data_id', dataId);
      menuUrlReq.searchParams.set('category_id', menuCategoryId);
      menuUrlReq.searchParams.set('hl', 'en');
      menuUrlReq.searchParams.set('api_key', serpApiKey);

      const mRes = await fetch(menuUrlReq.toString());
      if (mRes.ok) {
        const mJson = (await mRes.json()) as {
          photos?: { image?: string; thumbnail?: string; user?: { name?: string } }[];
        };
        menuPhotos = (mJson.photos || [])
          .slice(0, 8)
          .filter((p) => Boolean(p.image || p.thumbnail))
          .map((p) => ({
            url: p.image || p.thumbnail!,
            attribution: p.user?.name || 'Google Maps · Menu',
            category: 'Menu',
          }));
      }
    }

    return { dataId, menuUrl, menuPhotos, venuePhotos, phone, website, openNow, hoursText };
  } catch {
    return { dataId, menuUrl, menuPhotos: [], venuePhotos: [], phone, website, openNow, hoursText };
  }
}

/**
 * Standalone SerpApi Google Maps search when GOOGLE_PLACES_API_KEY is not set
 * but SERPAPI_API_KEY is configured.
 */
async function searchSerpApiTownBucket(
  query: string,
  bucket: 'heritage' | 'food' | 'souq' | 'stay' | 'utility',
  town: TownSpec,
  serpApiKey: string
): Promise<CachedGoogleRecord[]> {
  try {
    const url = new URL('https://serpapi.com/search.json');
    url.searchParams.set('engine', 'google_maps');
    url.searchParams.set('q', query);
    url.searchParams.set('ll', `@${town.lat},${town.lng},13z`);
    url.searchParams.set('hl', 'en');
    url.searchParams.set('api_key', serpApiKey);

    const res = await fetch(url.toString());
    if (!res.ok) return [];
    const json = (await res.json()) as {
      local_results?: {
        place_id?: string;
        data_id?: string;
        title?: string;
        type?: string;
        types?: string[];
        address?: string;
        gps_coordinates?: { latitude?: number; longitude?: number };
        phone?: string;
        website?: string;
        rating?: number;
        reviews?: number;
        price?: string;
        open_state?: string;
        hours?: string;
        thumbnail?: string;
        description?: string;
      }[];
    };

    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();

    return (json.local_results || [])
      .slice(0, 10)
      .filter((r) => r.title && r.gps_coordinates?.latitude && r.gps_coordinates?.longitude)
      .map((r) => {
        const cls = classifyPlace(bucket, r.title!, r.type || '', r.types || []);
        const openState = r.open_state || '';
        const openNow = /^open/i.test(openState)
          ? true
          : /^closed/i.test(openState)
            ? false
            : null;
        return {
          google_place_id: r.place_id || r.data_id || `serp-${town.id}-${r.title!.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          serpapi_data_id: r.data_id || null,
          town: town.id,
          town_ar: town.ar,
          entity_kind: cls.entity_kind,
          category: cls.category,
          category_ar: cls.category_ar,
          name_en: r.title!,
          name_ar: r.title!,
          formatted_address: r.address || null,
          lat: r.gps_coordinates!.latitude!,
          lng: r.gps_coordinates!.longitude!,
          phone_number: r.phone || null,
          website_url: r.website || null,
          google_maps_url: r.place_id
            ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(r.place_id)}`
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${r.title!} ${town.id} UAE`)}`,
          menu_url: null,
          rating: typeof r.rating === 'number' ? Number(r.rating.toFixed(1)) : null,
          review_count: typeof r.reviews === 'number' ? r.reviews : 0,
          price_level: r.price || null,
          open_now: openNow,
          opening_hours_text: r.hours || r.open_state || null,
          weekday_descriptions_json: [],
          photos_json: r.thumbnail ? [{ url: r.thumbnail, attribution: 'Google Maps' }] : [],
          menu_photos_json: [],
          reviews_json: [],
          editorial_summary: r.description || null,
          wheelchair_accessible: null,
          provider: 'serpapi_google_maps',
          fetched_at: nowIso,
          expires_at: expIso,
        };
      });
  } catch {
    return [];
  }
}

async function readSupabaseTownCache(
  supabaseUrl: string,
  serviceKey: string,
  town: string
): Promise<CachedGoogleRecord[]> {
  try {
    const nowIso = new Date().toISOString();
    const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/google_places_cache?town=eq.${encodeURIComponent(
      town
    )}&expires_at=gt.${encodeURIComponent(nowIso)}&order=review_count.desc`;
    const res = await fetch(url, { headers: serverRestHeaders(serviceKey) });
    if (!res.ok) {
      console.error(`[places-proxy] google_places_cache read failed for ${town}: ${await describeRestError(res)}`);
      return [];
    }
    const rows = (await res.json()) as CachedGoogleRecord[];
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.error(`[places-proxy] google_places_cache read threw for ${town}:`, err instanceof Error ? err.message : err);
    return [];
  }
}

interface CacheWriteResult {
  attempted: number;
  written: number;
  error: string | null;
}

/** Upsert into google_places_cache. Never throws: failures are logged and returned so callers can surface them. */
async function upsertSupabaseCache(
  supabaseUrl: string,
  serviceKey: string,
  records: CachedGoogleRecord[]
): Promise<CacheWriteResult> {
  if (records.length === 0) return { attempted: 0, written: 0, error: null };
  try {
    const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/google_places_cache?on_conflict=google_place_id`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...serverRestHeaders(serviceKey),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(records),
    });
    if (!res.ok) {
      const error = await describeRestError(res);
      console.error(`[places-proxy] google_places_cache upsert failed (${records.length} rows): ${error}`);
      return { attempted: records.length, written: 0, error };
    }
    return { attempted: records.length, written: records.length, error: null };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[places-proxy] google_places_cache upsert threw (${records.length} rows): ${error}`);
    return { attempted: records.length, written: 0, error };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const googleApiKey = Deno.env.get('GOOGLE_PLACES_API_KEY')?.trim() || '';
  const serpApiKey = Deno.env.get('SERPAPI_API_KEY')?.trim() || '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || '';
  const serverKey = readServerKey();
  const supabaseServiceKey = serverKey.key;

  const url = new URL(req.url);

  // GET actions: status or photo redirect proxy
  if (req.method === 'GET') {
    const action = url.searchParams.get('action') || 'status';
    if (action === 'status') {
      return jsonResponse({
        ok: true,
        providers: {
          googlePlacesApi: Boolean(googleApiKey),
          serpApiGoogleMaps: Boolean(serpApiKey),
          supabaseCache: Boolean(supabaseUrl && supabaseServiceKey),
        },
        serverKeySource: serverKey.source,
        googlePhotosEnabled: GOOGLE_PHOTOS_ENABLED,
      });
    }

    if (action === 'photo') {
      if (!GOOGLE_PHOTOS_ENABLED) {
        return jsonResponse({ error: 'Google photo lookups are disabled (GOOGLE_PHOTOS_ENABLED is not "true")' }, 503);
      }
      const name = url.searchParams.get('name') || '';
      const maxWidthPx = Math.min(1600, Math.max(200, Number(url.searchParams.get('maxWidthPx') || 900)));
      if (!googleApiKey || !name.startsWith('places/')) {
        return jsonResponse({ error: 'Invalid photo request or GOOGLE_PLACES_API_KEY not configured' }, 400);
      }
      const photoUri = await resolveGooglePhotoUri(name, googleApiKey, maxWidthPx);
      if (!photoUri) {
        return jsonResponse({ error: 'Photo unavailable' }, 404);
      }
      return Response.redirect(photoUri, 302);
    }

    return jsonResponse({ error: 'Unknown GET action' }, 400);
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const body = (await req.json()) as {
      action?: 'status' | 'town' | 'details';
      town?: string;
      forceRefresh?: boolean;
      placeId?: string;
      dataId?: string;
      name?: string;
      lat?: number;
      lng?: number;
      isDining?: boolean;
    };

    if (body.action === 'status') {
      return jsonResponse({
        ok: true,
        providers: {
          googlePlacesApi: Boolean(googleApiKey),
          serpApiGoogleMaps: Boolean(serpApiKey),
          supabaseCache: Boolean(supabaseUrl && supabaseServiceKey),
        },
        serverKeySource: serverKey.source,
        googlePhotosEnabled: GOOGLE_PHOTOS_ENABLED,
      });
    }

    if (!googleApiKey && !serpApiKey) {
      return jsonResponse(
        {
          ok: false,
          error:
            'No Google backend secret configured. Run `supabase secrets set GOOGLE_PLACES_API_KEY="..."` (and optionally `SERPAPI_API_KEY="..."` for Google Maps Menu photos).',
          providers: { googlePlacesApi: false, serpApiGoogleMaps: false },
        },
        503
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: TOWN — Fetch ALL live UAE POI categories from Google
    // -------------------------------------------------------------------------
    if (body.action === 'town') {
      const townKey = body.town && UAE_TOWNS[body.town] ? body.town : 'Al Ain';
      const town = UAE_TOWNS[townKey];

      // 1. Check Supabase DB live cache first (fast, zero duplicate Google billing)
      if (!body.forceRefresh && supabaseUrl && supabaseServiceKey) {
        const cached = await readSupabaseTownCache(supabaseUrl, supabaseServiceKey, town.id);
        if (cached.length >= 6) {
          return jsonResponse({
            ok: true,
            town: town.id,
            fromCache: true,
            provider: cached[0].provider,
            fetchedAt: cached[0].fetched_at,
            records: cached,
          });
        }
      }

      const buckets: {
        key: 'heritage' | 'food' | 'souq' | 'stay' | 'utility';
        query: string;
        limit: number;
      }[] = [
        {
          key: 'heritage',
          query: `Historic forts, museums, oases, desert landmarks and heritage attractions in ${town.id}, United Arab Emirates`,
          limit: 10,
        },
        {
          key: 'food',
          query: `Emirati restaurants, traditional local restaurants and Arabic cafes in ${town.id}, United Arab Emirates`,
          limit: 10,
        },
        {
          key: 'souq',
          query: `Traditional souq, oud perfume shop, date market and local craft shops in ${town.id}, United Arab Emirates`,
          limit: 8,
        },
        {
          key: 'stay',
          query: `Hotels, desert resorts and desert camps in ${town.id}, United Arab Emirates`,
          limit: 6,
        },
        {
          key: 'utility',
          query: `ADNOC service stations and hospitals in ${town.id}, United Arab Emirates`,
          limit: 6,
        },
      ];

      const seenIds = new Set<string>();
      let droppedOutsideTown = 0;
      const records: CachedGoogleRecord[] = [];
      const nowIso = new Date().toISOString();
      const expIso = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();

      if (googleApiKey) {
        const bucketResults = await Promise.all(
          buckets.map(async (b) => ({
            bucket: b.key,
            places: await searchGooglePlacesText(b.query, town, googleApiKey, b.limit, 'en'),
          }))
        );

        for (const { bucket, places } of bucketResults) {
          const mappedBucket = await Promise.all(
            places.map(async (p): Promise<CachedGoogleRecord | null> => {
              if (!p.id || !p.displayName?.text || !p.location?.latitude || !p.location?.longitude) {
                return null;
              }
              if (seenIds.has(p.id)) return null;
              seenIds.add(p.id);
              if (distanceKm(town.lat, town.lng, p.location.latitude, p.location.longitude) > maxTownDistanceKm(town)) {
                droppedOutsideTown++;
                return null;
              }

              const cls = classifyPlace(
                bucket,
                p.displayName.text,
                p.primaryType || p.primaryTypeDisplayName?.text || '',
                p.types || []
              );

              // Resolve up to 3 signed CDN photos per place during town scan (details loads up to 10)
              const photos = await resolvePhotosBatch(p.photos, googleApiKey, 3, 800);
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

              const phone = p.internationalPhoneNumber || p.nationalPhoneNumber || null;
              const hoursSummary = weekdays.length > 0 ? weekdays[0].replace(/^[A-Za-z]+:\s*/, '') : null;

              return {
                google_place_id: p.id,
                serpapi_data_id: null,
                town: town.id,
                town_ar: town.ar,
                entity_kind: cls.entity_kind,
                category: cls.category,
                category_ar: cls.category_ar,
                name_en: p.displayName.text,
                name_ar: p.displayName.text,
                formatted_address: p.formattedAddress || null,
                lat: p.location.latitude,
                lng: p.location.longitude,
                phone_number: phone,
                website_url: p.websiteUri || null,
                google_maps_url:
                  p.googleMapsUri ||
                  `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(p.id)}`,
                menu_url: null,
                rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : null,
                review_count: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
                price_level: mapPriceLevel(p.priceLevel),
                open_now: openNow,
                opening_hours_text: hoursSummary,
                weekday_descriptions_json: weekdays,
                photos_json: photos,
                menu_photos_json: [],
                reviews_json: [],
                editorial_summary: p.editorialSummary?.text || null,
                wheelchair_accessible:
                  typeof p.accessibilityOptions?.wheelchairAccessibleEntrance === 'boolean'
                    ? p.accessibilityOptions.wheelchairAccessibleEntrance
                    : null,
                provider: serpApiKey ? 'hybrid_google' : 'google_places_api',
                fetched_at: nowIso,
                expires_at: expIso,
              };
            })
          );

          mappedBucket.forEach((rec) => {
            if (rec) records.push(rec);
          });
        }
      } else if (serpApiKey) {
        const serpBuckets = await Promise.all(
          buckets.map((b) => searchSerpApiTownBucket(b.query, b.key, town, serpApiKey))
        );
        for (const list of serpBuckets) {
          for (const rec of list) {
            if (seenIds.has(rec.google_place_id)) continue;
            seenIds.add(rec.google_place_id);
            if (distanceKm(town.lat, town.lng, rec.lat, rec.lng) > maxTownDistanceKm(town)) {
              droppedOutsideTown++;
              continue;
            }
            records.push(rec);
          }
        }
      }

      let cacheWrite: CacheWriteResult = {
        attempted: 0,
        written: 0,
        error: supabaseUrl && supabaseServiceKey ? null : 'No server key: set SUPABASE_SECRET_KEYS (or SUPABASE_SERVICE_ROLE_KEY)',
      };
      if (supabaseUrl && supabaseServiceKey && records.length > 0) {
        cacheWrite = await upsertSupabaseCache(supabaseUrl, supabaseServiceKey, records);
      }

      return jsonResponse({
        ok: true,
        town: town.id,
        fromCache: false,
        droppedOutsideTown,
        cacheWrite,
        serverKeySource: serverKey.source,
        googlePhotosEnabled: GOOGLE_PHOTOS_ENABLED,
        provider: googleApiKey && serpApiKey ? 'hybrid_google' : googleApiKey ? 'google_places_api' : 'serpapi_google_maps',
        fetchedAt: nowIso,
        records,
      });
    }

    // -------------------------------------------------------------------------
    // ACTION: DETAILS — On-demand live Place Details + Reviews + Menu Photos
    // -------------------------------------------------------------------------
    if (body.action === 'details') {
      let nameAr: string | null = null;
      let photos: PhotoRecord[] = [];
      let menuPhotos: PhotoRecord[] = [];
      let reviews: ReviewRecord[] = [];
      let phone: string | null = null;
      let website: string | null = null;
      let googleMapsUrl: string | null = null;
      let menuUrl: string | null = null;
      let openNow: boolean | null = null;
      let weekdays: string[] = [];
      let rating: number | null = null;
      let reviewCount = 0;
      let editorialSummary: string | null = null;
      let wheelchairAccessible: boolean | null = null;
      let serpDataId: string | null = body.dataId || null;

      if (googleApiKey && body.placeId && !body.placeId.startsWith('serp-')) {
        const [enDetail, arDetail] = await Promise.all([
          fetchGooglePlaceDetailsV1(body.placeId, googleApiKey, 'en'),
          fetchGooglePlaceDetailsV1(body.placeId, googleApiKey, 'ar'),
        ]);

        if (enDetail) {
          photos = await resolvePhotosBatch(enDetail.photos, googleApiKey, 10, 1000);
          phone = enDetail.internationalPhoneNumber || enDetail.nationalPhoneNumber || null;
          website = enDetail.websiteUri || null;
          googleMapsUrl = enDetail.googleMapsUri || null;
          weekdays =
            enDetail.currentOpeningHours?.weekdayDescriptions ||
            enDetail.regularOpeningHours?.weekdayDescriptions ||
            [];
          openNow =
            typeof enDetail.currentOpeningHours?.openNow === 'boolean'
              ? enDetail.currentOpeningHours.openNow
              : typeof enDetail.regularOpeningHours?.openNow === 'boolean'
                ? enDetail.regularOpeningHours.openNow
                : null;
          rating = typeof enDetail.rating === 'number' ? Number(enDetail.rating.toFixed(1)) : null;
          reviewCount = typeof enDetail.userRatingCount === 'number' ? enDetail.userRatingCount : 0;
          editorialSummary = enDetail.editorialSummary?.text || null;
          wheelchairAccessible =
            typeof enDetail.accessibilityOptions?.wheelchairAccessibleEntrance === 'boolean'
              ? enDetail.accessibilityOptions.wheelchairAccessibleEntrance
              : null;
          reviews = (enDetail.reviews || [])
            .slice(0, 5)
            .filter((r) => Boolean(r.text?.text))
            .map((r) => ({
              author: r.authorAttribution?.displayName || 'Google Reviewer',
              rating: typeof r.rating === 'number' ? r.rating : null,
              text: r.text!.text!,
              relativeTime: r.relativePublishTimeDescription || null,
            }));
        }
        if (arDetail?.displayName?.text) {
          nameAr = arDetail.displayName.text;
        }
      }

      // Enrich with SerpApi Google Maps Menu Photos & Menu Link when configured
      if (serpApiKey && (body.isDining || body.dataId || !googleApiKey)) {
        const serp = await fetchSerpApiMenuAndPhotos(serpApiKey, {
          dataId: serpDataId,
          query: body.name ? `${body.name}, ${body.town || 'UAE'}, United Arab Emirates` : undefined,
          lat: body.lat,
          lng: body.lng,
        });
        serpDataId = serp.dataId || serpDataId;
        menuUrl = serp.menuUrl || menuUrl;
        menuPhotos = serp.menuPhotos;
        if (photos.length === 0 && serp.venuePhotos.length > 0) {
          photos = serp.venuePhotos;
        }
        if (!phone && serp.phone) phone = serp.phone;
        if (!website && serp.website) website = serp.website;
        if (openNow === null && serp.openNow !== null) openNow = serp.openNow;
      }

      // Persist enriched fields back to Supabase cache row if placeId exists
      if (supabaseUrl && supabaseServiceKey && body.placeId) {
        try {
          const patch: Record<string, unknown> = {
            fetched_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
          };
          if (nameAr) patch.name_ar = nameAr;
          if (photos.length > 0) patch.photos_json = photos;
          if (menuPhotos.length > 0) patch.menu_photos_json = menuPhotos;
          if (reviews.length > 0) patch.reviews_json = reviews;
          if (weekdays.length > 0) patch.weekday_descriptions_json = weekdays;
          if (phone) patch.phone_number = phone;
          if (website) patch.website_url = website;
          if (menuUrl) patch.menu_url = menuUrl;
          if (serpDataId) patch.serpapi_data_id = serpDataId;
          if (openNow !== null) patch.open_now = openNow;
          if (rating !== null) patch.rating = rating;
          if (reviewCount > 0) patch.review_count = reviewCount;
          if (editorialSummary) patch.editorial_summary = editorialSummary;

          const patchRes = await fetch(
            `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/google_places_cache?google_place_id=eq.${encodeURIComponent(
              body.placeId
            )}`,
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                ...serverRestHeaders(supabaseServiceKey),
                Prefer: 'return=minimal',
              },
              body: JSON.stringify(patch),
            }
          );
          if (!patchRes.ok) {
            console.error(`[places-proxy] google_places_cache details patch failed: ${await describeRestError(patchRes)}`);
          }
        } catch (err) {
          // Non-fatal: the details are still returned to the app
          console.error('[places-proxy] google_places_cache details patch threw:', err instanceof Error ? err.message : err);
        }
      }

      return jsonResponse({
        ok: true,
        details: {
          placeId: body.placeId || null,
          dataId: serpDataId,
          name_ar: nameAr,
          phone_number: phone,
          website_url: website,
          google_maps_url: googleMapsUrl,
          menu_url: menuUrl,
          open_now: openNow,
          weekday_descriptions: weekdays,
          rating,
          review_count: reviewCount,
          editorial_summary: editorialSummary,
          wheelchair_accessible: wheelchairAccessible,
          photos,
          menu_photos: menuPhotos,
          reviews,
          fetchedAt: new Date().toISOString(),
        },
      });
    }

    return jsonResponse({ error: 'Unsupported action. Expected "status", "town", or "details".' }, 400);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Unexpected places-proxy error' },
      500
    );
  }
});
