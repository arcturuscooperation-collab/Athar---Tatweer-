import { haversineKm, TOWN_COORDS } from '../data/dataset';
import { IMAGES } from '../data/images';
import { EMIRATE_FALLBACKS } from '../data/uaeEmirateFallbacks';
import {
  fetchGooglePlacesForTown,
  googleMapsPlaceSearchUrl,
} from './googlePlacesService';
import { enrichPoisWithWikimediaPhotos } from './wikimediaPhotosService';
import { whatsappNumberFor } from '../lib/whatsapp';
import type {
  DesertUtility,
  PlaceMetadata,
  Poi,
  SouqItem,
  SouqStore,
  Town,
  TransitRoute,
  VehicleTier,
} from '../types/athar';

const NOMINATIM_CACHE_KEY = 'athar_nominatim_v1';
const OVERPASS_CACHE_PREFIX = 'athar_overpass_v1_';
const OVERPASS_TTL_MS = 20 * 60 * 1000; // 20 minutes

interface NominatimResolved {
  lat: number;
  lng: number;
  displayName: string;
  resolvedAt: number;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface UaeLivePlacesResult {
  town: Town;
  center: { lat: number; lng: number };
  pois: Poi[];
  stores: SouqStore[];
  storeItems: SouqItem[];
  utilities: DesertUtility[];
  stays: TransitRoute[];
  osmElementCount: number;
  googleLoadedCount: number;
  googleProvider: 'google_places_api' | 'serpapi_google_maps' | 'hybrid_google' | null;
  googleDataFetchedAt?: string | null;
  googleIsBundledSnapshot?: boolean;
  fetchedAt: number;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function normalizeName(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sanitizePhone(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw.split(/[;,/]/)[0].trim();
  const digits = cleaned.replace(/[^0-9+]/g, '');
  if (digits.length < 7) return null;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('971')) return `+${digits}`;
  if (digits.startsWith('0')) return `+971${digits.slice(1)}`;
  return `+971${digits}`;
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

/**
 * Resolve any UAE town or emirate via the free keyless OpenStreetMap Nominatim API,
 * cached in localStorage with instant fallback to verified TOWN_COORDS.
 */
export async function resolveTownViaNominatim(town: Town): Promise<{ lat: number; lng: number }> {
  const fallback = TOWN_COORDS[town];
  try {
    const rawCache = localStorage.getItem(NOMINATIM_CACHE_KEY);
    if (rawCache) {
      const parsed = JSON.parse(rawCache) as Partial<Record<Town, NominatimResolved>>;
      const hit = parsed[town];
      if (hit && Date.now() - hit.resolvedAt < 24 * 60 * 60 * 1000) {
        return { lat: hit.lat, lng: hit.lng };
      }
    }
  } catch {
    // ignore storage errors
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { lat: fallback.lat, lng: fallback.lng };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const query = town === 'Liwa' ? 'Mezairaa, Liwa Oasis, United Arab Emirates' : `${town}, United Arab Emirates`;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ae&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    window.clearTimeout(timer);
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const list = (await res.json()) as { lat?: string; lon?: string; display_name?: string }[];
    const first = list?.[0];
    const lat = Number(first?.lat);
    const lng = Number(first?.lon);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= 22 && lat <= 26.5 && lng >= 51 && lng <= 56.5) {
      try {
        const prev = JSON.parse(localStorage.getItem(NOMINATIM_CACHE_KEY) || '{}');
        prev[town] = {
          lat,
          lng,
          displayName: first.display_name || town,
          resolvedAt: Date.now(),
        };
        localStorage.setItem(NOMINATIM_CACHE_KEY, JSON.stringify(prev));
      } catch {
        // ignore
      }
      return { lat, lng };
    }
  } catch {
    // Graceful fallback to verified UAE town center
  }

  return { lat: fallback.lat, lng: fallback.lng };
}

async function fetchOverpassElements(
  lat: number,
  lng: number,
  radiusM: number
): Promise<OverpassElement[]> {
  // Single compact Overpass QL union for all 6 UAE travel layers around town center
  const query = `[out:json][timeout:16];
(
  nwr["amenity"~"^(restaurant|cafe)$"]["name"](around:${radiusM},${lat},${lng});
  nwr["amenity"="marketplace"]["name"](around:${radiusM},${lat},${lng});
  nwr["shop"~"^(craft|spices|perfumery|bakery|confectionery|gift|souvenir|clothes|mall)$"]["name"](around:${radiusM},${lat},${lng});
  nwr["tourism"~"^(hotel|resort|guest_house|camp_site|chalet|attraction|museum|viewpoint)$"]["name"](around:${radiusM},${lat},${lng});
  nwr["historic"~"^(fort|castle|archaeological_site|monument|ruins)$"]["name"](around:${radiusM},${lat},${lng});
  nwr["amenity"="fuel"](around:${radiusM},${lat},${lng});
  nwr["shop"="tyres"](around:${radiusM},${lat},${lng});
  nwr["amenity"~"^(hospital|clinic|police|fire_station)$"]["name"](around:${radiusM},${lat},${lng});
);
out center 180;`;

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 14000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) continue;
      const json = (await res.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(json.elements)) {
        return json.elements;
      }
    } catch {
      // Try backup mirror
    }
  }
  return [];
}

function getElementCoords(el: OverpassElement): { lat: number; lng: number } | null {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (lat < 22 || lat > 26.5 || lng < 51 || lng > 56.5) return null;
  return { lat, lng };
}

function findMatchingMetadata(
  osmId: string,
  nameEn: string,
  lat: number,
  lng: number,
  metaList: PlaceMetadata[]
): PlaceMetadata | undefined {
  const norm = normalizeName(nameEn);
  return metaList.find((m) => {
    if (m.osm_id && m.osm_id === osmId) return true;
    if (norm && normalizeName(m.name_en) === norm) return true;
    if (m.lat != null && m.lng != null && haversineKm(lat, lng, m.lat, m.lng) < 0.14) return true;
    return false;
  });
}

function createQuickMenuForOsmStore(store: SouqStore): SouqItem[] {
  const waBase = store.name_en;
  if (store.category === 'Perfume') {
    return [
      {
        store_slug: store.slug,
        slug: `${store.slug}-oud-oil`,
        name_en: 'Emirati Oud & Amber Blend',
        name_ar: 'دهن عود وعنبر إماراتي',
        description_en: 'Traditional fragrance oil (inquire via WhatsApp for availability)',
        description_ar: 'عطر تقليدي أصيل (تواصل عبر واتساب للتوفر)',
        price_aed: 95,
        unit_en: 'tola',
        unit_ar: 'تولة',
        in_stock: true,
        is_featured: true,
        whatsapp_order_text_en: `Hello ${waBase}, I found your shop on Athar. Is Emirati Oud available today?`,
        whatsapp_order_text_ar: `مرحباً ${store.name_ar}، وجدتكم عبر أثر. هل يتوفر دهن العود اليوم؟`,
        image_url: IMAGES.oud,
      },
      {
        store_slug: store.slug,
        slug: `${store.slug}-dukhoon`,
        name_en: 'Artisan Emirati Dukhoon',
        name_ar: 'دخون إماراتي فاخر',
        description_en: 'Hand-blended home incense jar',
        description_ar: 'دخون منزلي محضّر يدوياً',
        price_aed: 75,
        unit_en: 'jar',
        unit_ar: 'علبة',
        in_stock: true,
        is_featured: false,
        whatsapp_order_text_en: `Hello ${waBase}, I would like to inquire about Dukhoon via Athar.`,
        whatsapp_order_text_ar: `مرحباً ${store.name_ar}، أود الاستفسار عن الدخون عبر أثر.`,
        image_url: IMAGES.oud,
      },
    ];
  }
  if (store.category === 'Dates and Sweets' || store.category === 'Food') {
    return [
      {
        store_slug: store.slug,
        slug: `${store.slug}-dates-box`,
        name_en: 'Emirati Dates & Sweets Box',
        name_ar: 'صندوق تمور وحلويات إماراتية',
        description_en: 'Fresh local selection prepared daily',
        description_ar: 'تشكيلة طازجة محلية يومية',
        price_aed: 45,
        unit_en: 'box',
        unit_ar: 'علبة',
        in_stock: true,
        is_featured: true,
        whatsapp_order_text_en: `Hello ${waBase}, I found you on Athar and would like to order a fresh Dates & Sweets box.`,
        whatsapp_order_text_ar: `مرحباً ${store.name_ar}، وجدتكم عبر أثر وأود طلب صندوق تمور وحلويات طازجة.`,
        image_url: IMAGES.dates,
      },
      {
        store_slug: store.slug,
        slug: `${store.slug}-qahwa`,
        name_en: 'Spiced Arabic Qahwa Pack',
        name_ar: 'قهوة عربية بالهيل والزعفران',
        description_en: 'Lightly roasted Emirati coffee blend',
        description_ar: 'قهوة إماراتية محمصة بالهيل',
        price_aed: 35,
        unit_en: 'pack',
        unit_ar: 'عبوة',
        in_stock: true,
        is_featured: false,
        whatsapp_order_text_en: `Hello ${waBase}, I would like to order Arabic Qahwa via Athar.`,
        whatsapp_order_text_ar: `مرحباً ${store.name_ar}، أود طلب القهوة العربية عبر أثر.`,
        image_url: IMAGES.dates,
      },
    ];
  }
  return [
    {
      store_slug: store.slug,
      slug: `${store.slug}-craft-gift`,
      name_en: 'Local Emirati Heritage Gift',
      name_ar: 'هدية تراثية إماراتية',
      description_en: 'Curated local artisan selection (check availability on WhatsApp)',
      description_ar: 'منتجات حرفية محلية منتقاة (تأكد من التوفر عبر واتساب)',
      price_aed: 65,
      unit_en: 'item',
      unit_ar: 'قطعة',
      in_stock: true,
      is_featured: true,
      whatsapp_order_text_en: `Hello ${waBase}, I discovered your store on Athar and would like to inquire about local items.`,
      whatsapp_order_text_ar: `مرحباً ${store.name_ar}، تعرفت على متجركم عبر أثر وأود الاستفسار عن المنتجات المتوفرة.`,
      image_url: IMAGES.crafts,
    },
  ];
}

/**
 * Fetches live OpenStreetMap places for any of the 9 UAE towns/emirates using
 * Nominatim + Overpass API, then layers existing Supabase records & place_metadata on top.
 */
export async function fetchLiveUaeTownPlaces(
  town: Town,
  supabaseLayer: {
    pois: Poi[];
    utilities: DesertUtility[];
    stores: SouqStore[];
    stays: TransitRoute[];
    placeMetadata: PlaceMetadata[];
  }
): Promise<UaeLivePlacesResult> {
  const townMeta = TOWN_COORDS[town];
  const cacheKey = `${OVERPASS_CACHE_PREFIX}${slugify(town)}`;

  // Check fresh local cache first
  let cachedElements: OverpassElement[] | null = null;
  let cachedCenter: { lat: number; lng: number } | null = null;
  let cachedAt = Date.now();
  try {
    const raw = localStorage.getItem(cacheKey);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        elements: OverpassElement[];
        center: { lat: number; lng: number };
        fetchedAt: number;
      };
      if (Array.isArray(parsed.elements) && Date.now() - parsed.fetchedAt < OVERPASS_TTL_MS) {
        cachedElements = parsed.elements;
        cachedCenter = parsed.center;
        cachedAt = parsed.fetchedAt;
      }
    }
  } catch {
    // ignore
  }

  const townMetadata = supabaseLayer.placeMetadata.filter((m) => m.town === town);

  // Fetch live Google Places backend (Supabase cache / Edge Function / Direct API) in parallel with OSM
  const googlePromise = fetchGooglePlacesForTown(town, townMetadata);

  let center = cachedCenter || { lat: townMeta.lat, lng: townMeta.lng };
  let elements: OverpassElement[] = cachedElements || [];

  if (!cachedElements && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    center = await resolveTownViaNominatim(town);
    elements = await fetchOverpassElements(center.lat, center.lng, townMeta.searchRadiusM);
    cachedAt = Date.now();
    if (elements.length > 0) {
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({ elements: elements.slice(0, 160), center, fetchedAt: cachedAt })
        );
      } catch {
        // ignore quota errors
      }
    }
  }

  const googleBundle = await googlePromise;

  // Deduplication sets seeded with Google Places FIRST (primary live source) + Supabase records
  const existingPoiNames = new Set(
    [
      ...googleBundle.pois.map((p) => normalizeName(p.name_en)),
      ...supabaseLayer.pois.filter((p) => p.town === town).map((p) => normalizeName(p.name_en)),
    ]
  );
  const existingUtilNames = new Set(
    [
      ...googleBundle.utilities.map((u) => normalizeName(u.name_en)),
      ...supabaseLayer.utilities.filter((u) => u.town === town).map((u) => normalizeName(u.name_en)),
    ]
  );
  const existingStoreNames = new Set(
    [
      ...googleBundle.stores.map((s) => normalizeName(s.name_en)),
      ...supabaseLayer.stores.filter((s) => s.town === town).map((s) => normalizeName(s.name_en)),
    ]
  );
  const existingStayNames = new Set(
    [
      ...googleBundle.stays.map((s) => normalizeName(s.title_en)),
      ...supabaseLayer.stays.filter((s) => s.town === town).map((s) => normalizeName(s.title_en)),
    ]
  );

  const osmPois: Poi[] = [...googleBundle.pois];
  const osmStores: SouqStore[] = [...googleBundle.stores];
  const osmStoreItems: SouqItem[] = [];
  const osmUtilities: DesertUtility[] = [...googleBundle.utilities];
  const osmStays: TransitRoute[] = [...googleBundle.stays];

  for (const el of elements) {
    const tags = el.tags || {};
    const pt = getElementCoords(el);
    if (!pt) continue;

    const osmId = `${el.type}/${el.id}`;
    const rawEn = tags['name:en'] || tags.name || tags.brand || '';
    const rawAr = tags['name:ar'] || tags['brand:ar'] || rawEn;
    if (!rawEn) continue;

    const norm = normalizeName(rawEn);
    const hours = tags.opening_hours || 'Check Google Maps hours';
    const phone = sanitizePhone(tags.phone || tags['contact:phone'] || tags['contact:mobile']);
    // An explicit contact:whatsapp tag is trusted; otherwise only a UAE mobile can take WhatsApp
    const taggedWhatsapp = sanitizePhone(tags['contact:whatsapp']);
    const whatsapp =
      taggedWhatsapp ||
      whatsappNumberFor({ phone_number: sanitizePhone(tags['contact:mobile'] || tags.phone || tags['contact:phone']) });
    const website = tags.website || tags['contact:website'] || null;
    const wheelchairYes = tags.wheelchair === 'yes' || tags.wheelchair === 'designated';
    const meta = findMatchingMetadata(osmId, rawEn, pt.lat, pt.lng, townMetadata);

    const amenity = tags.amenity || '';
    const tourism = tags.tourism || '';
    const historic = tags.historic || '';
    const shop = tags.shop || '';

    // 1. UTILITIES: ADNOC Fuel, Tyre Bays, Hospitals (SEHA / UAE), Police, Civil Defence
    if (
      amenity === 'fuel' ||
      shop === 'tyres' ||
      amenity === 'hospital' ||
      amenity === 'clinic' ||
      amenity === 'police' ||
      amenity === 'fire_station'
    ) {
      if (existingUtilNames.has(norm) || osmUtilities.length >= 16) continue;
      const isAdnoc = /adnoc|أدنوك/i.test(`${rawEn} ${tags.brand || ''} ${tags.operator || ''}`);
      const isSeha = /seha|صحة|hospital|مستشفى/i.test(`${rawEn} ${tags.operator || ''}`);

      if (amenity === 'fuel' && !isAdnoc && osmUtilities.filter((u) => u.utility_type === 'ADNOC Fuel').length >= 3) {
        continue;
      }

      const utilityType: DesertUtility['utility_type'] =
        amenity === 'fuel'
          ? 'ADNOC Fuel'
          : shop === 'tyres'
            ? 'Tyre Inflation Bay'
            : amenity === 'hospital' || amenity === 'clinic'
              ? 'SEHA Hospital'
              : amenity === 'police'
                ? 'Police Station'
                : 'Civil Defence';

      const utilityTypeAr =
        utilityType === 'ADNOC Fuel'
          ? 'محطة أدنوك للوقود'
          : utilityType === 'Tyre Inflation Bay'
            ? 'محطة هواء الإطارات'
            : utilityType === 'SEHA Hospital'
              ? isSeha
                ? 'مستشفى / رعاية صحية'
                : 'عيادة / مستشفى'
              : utilityType === 'Police Station'
                ? 'مركز شرطة'
                : 'الدفاع المدني';

      existingUtilNames.add(norm);
      osmUtilities.push({
        slug: `osm-${el.type}-${el.id}-${slugify(rawEn)}`,
        data_source: 'osm',
        google_maps_url: googleMapsPlaceSearchUrl(rawEn, town, pt.lat, pt.lng),
        name_en: rawEn,
        name_ar: rawAr,
        town,
        town_ar: townMeta.label_ar,
        utility_type: utilityType,
        utility_type_ar: utilityTypeAr,
        address_en: tags['addr:street'] || `${town}, ${townMeta.emirate_en}`,
        address_ar: tags['addr:street:ar'] || `${townMeta.label_ar}، ${townMeta.emirate_ar}`,
        lat: pt.lat,
        lng: pt.lng,
        phone_number: phone || (utilityType === 'SEHA Hospital' ? '998' : utilityType === 'Police Station' ? '999' : '+971800300'),
        emergency_number:
          utilityType === 'SEHA Hospital'
            ? '998'
            : utilityType === 'Police Station'
              ? '999'
              : utilityType === 'Civil Defence'
                ? '997'
                : null,
        open_24h: hours.includes('24/7') || utilityType === 'SEHA Hospital' || utilityType === 'Police Station',
        hours_en: hours,
        hours_ar: hours === '24/7' ? 'مفتوح 24 ساعة' : hours,
        has_tyre_air: utilityType === 'ADNOC Fuel' || utilityType === 'Tyre Inflation Bay',
        has_ev_charger: isAdnoc,
        has_trauma_er: amenity === 'hospital',
        notes_en: 'Live OpenStreetMap UAE utility record.',
        notes_ar: 'بيانات مرفق مباشر عبر خريطة الشارع المفتوحة.',
        vehicle_tier: 1,
      });
      continue;
    }

    // 2. HOTELS & DESERT CAMPS -> Trips Stays (no synthetic ratings or fabricated nightly prices)
    if (['hotel', 'resort', 'guest_house', 'camp_site', 'chalet'].includes(tourism)) {
      if (existingStayNames.has(norm) || osmStays.length >= 8) continue;
      existingStayNames.add(norm);
      const isCamp = tourism === 'camp_site' || /camp|desert|مخيم/i.test(rawEn);
      const isResort = tourism === 'resort' || /resort|palace|قصر|منتجع/i.test(rawEn);
      const distKm = Math.max(0.5, haversineKm(center.lat, center.lng, pt.lat, pt.lng));
      osmStays.push({
        slug: `osm-stay-${el.type}-${el.id}`,
        data_source: 'osm',
        google_maps_url: googleMapsPlaceSearchUrl(rawEn, town, pt.lat, pt.lng),
        website_url: website,
        town,
        town_ar: townMeta.label_ar,
        route_type: 'Stay',
        route_type_ar: 'إقامة',
        route_code: null,
        title_en: rawEn,
        title_ar: rawAr,
        operator_en: tags.brand || `${town} Hospitality`,
        operator_ar: tags['brand:ar'] || `ضيافة ${townMeta.label_ar}`,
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
        wheelchair_accessible: wheelchairYes || !isCamp,
        no_4x4_required: !isCamp,
        stay_category_en: isCamp ? 'Desert Camp' : isResort ? 'Resort' : 'Hotel',
        stay_category_ar: isCamp ? 'مخيم صحراوي' : isResort ? 'منتجع' : 'فندق',
        rating: null,
        review_count: 0,
        family_friendly: true,
        distance_to_landmark_en: `${distKm.toFixed(1)} km to center`,
        distance_to_landmark_ar: `${distKm.toFixed(1)} كم من المركز`,
        lat: pt.lat,
        lng: pt.lng,
        whatsapp_number: whatsapp,
        booking_notes_en: `Live OSM hospitality listing${phone ? ` · ${phone}` : ''}.`,
        booking_notes_ar: `إقامة موثّقة عبر الخريطة الحية${phone ? ` · ${phone}` : ''}.`,
        image_url: isCamp ? IMAGES.camp : isResort ? IMAGES.resort : IMAGES.palace,
      });
      continue;
    }

    // 3. SHOPS & SOUQS -> Souq Stores (only real phones & ratings — never fabricated)
    if (
      amenity === 'marketplace' ||
      ['craft', 'spices', 'perfumery', 'bakery', 'confectionery', 'gift', 'souvenir', 'clothes', 'mall'].includes(shop)
    ) {
      if (existingStoreNames.has(norm) || osmStores.length >= 10) continue;
      existingStoreNames.add(norm);
      const storeCat: SouqStore['category'] =
        shop === 'perfumery' || /oud|perfume|عطر|عود/i.test(rawEn)
          ? 'Perfume'
          : shop === 'confectionery' || /date|sweet|تمر|حلو/i.test(rawEn)
            ? 'Dates and Sweets'
            : shop === 'bakery'
              ? 'Food'
              : shop === 'clothes'
                ? 'Clothing'
                : 'Crafts';
      const storeCatAr =
        storeCat === 'Perfume'
          ? 'عطور وعود'
          : storeCat === 'Dates and Sweets'
            ? 'تمور وحلويات'
            : storeCat === 'Food'
              ? 'مأكولات'
              : storeCat === 'Clothing'
                ? 'ملابس تراثية'
                : 'حرف وسوق';

      const store: SouqStore = {
        slug: `osm-store-${el.type}-${el.id}`,
        poi_id: null,
        data_source: 'osm',
        google_maps_url: googleMapsPlaceSearchUrl(rawEn, town, pt.lat, pt.lng),
        website_url: website,
        name_en: rawEn,
        name_ar: rawAr,
        town,
        town_ar: townMeta.label_ar,
        category: storeCat,
        category_ar: storeCatAr,
        description_en:
          tags.description ||
          `${storeCat} & local souq shop in ${town} (live OpenStreetMap listing).`,
        description_ar:
          tags['description:ar'] ||
          `متجر ${storeCatAr} محلي في ${townMeta.label_ar} (بيانات خريطة مباشرة).`,
        phone_number: phone,
        whatsapp_number: whatsapp,
        whatsapp_prefill_en: `Hello ${rawEn}, I found your shop on Athar in ${town} and would like to inquire about ordering.`,
        whatsapp_prefill_ar: `مرحباً ${rawAr}، تعرفت على متجركم عبر تطبيق أثر في ${townMeta.label_ar} وأود الاستفسار عن الطلب.`,
        provenance_badge: meta?.provenance_badge || 'Unconfirmed',
        crowd_status: meta?.crowd_status || 'Unknown',
        rating: null,
        review_count: 0,
        hours,
        hours_ar: hours,
        is_open: true,
        lat: pt.lat,
        lng: pt.lng,
        image_url:
          storeCat === 'Perfume'
            ? IMAGES.oud
            : storeCat === 'Dates and Sweets'
              ? IMAGES.dates
              : storeCat === 'Food'
                ? IMAGES.feast
                : IMAGES.crafts,
      };
      osmStores.push(store);
      continue;
    }

    // 4. RESTAURANTS, CAFES & LANDMARKS / HERITAGE -> Explore POIs
    if (
      amenity === 'restaurant' ||
      amenity === 'cafe' ||
      Boolean(historic) ||
      ['attraction', 'museum', 'viewpoint'].includes(tourism)
    ) {
      if (existingPoiNames.has(norm) || osmPois.length >= 48) continue;
      existingPoiNames.add(norm);

      const isFood = amenity === 'restaurant';
      const isCafe = amenity === 'cafe';
      const isFort = historic === 'fort' || historic === 'castle' || /fort|castle|قلعة|حصن/i.test(rawEn);
      const isMuseum = tourism === 'museum' || /museum|متحف/i.test(rawEn);
      const isViewpoint = tourism === 'viewpoint';

      const category = isFood
        ? 'Food'
        : isCafe
          ? 'Cafe'
          : isFort
            ? 'Fort'
            : isMuseum
              ? 'Museum'
              : isViewpoint
                ? 'Viewpoint'
                : 'Heritage';

      const categoryAr = isFood
        ? 'مطعم'
        : isCafe
          ? 'مقهى'
          : isFort
            ? 'قلعة'
            : isMuseum
              ? 'متحف'
              : isViewpoint
                ? 'مطل'
                : 'تراث ومعلم';

      // Layer Supabase place_metadata if matched!
      const tier: VehicleTier = meta?.vehicle_tier ?? 0;
      const tLabel = tierLabel(tier);
      const stepFree = meta ? meta.step_free : wheelchairYes;
      const cuisine = tags.cuisine ? tags.cuisine.split(';')[0].replace(/_/g, ' ') : isFood ? 'Emirati & Regional' : isCafe ? 'Arabic Coffee & Cafe' : null;

      osmPois.push({
        osm_id: osmId,
        data_source: 'osm',
        slug: meta?.place_slug || `osm-${el.type}-${el.id}-${slugify(rawEn)}`,
        name_en: rawEn,
        name_ar: rawAr,
        town,
        town_ar: townMeta.label_ar,
        category,
        category_ar: categoryAr,
        short_description_en:
          tags.description ||
          (isFood || isCafe
            ? `${cuisine || 'Local'} dining spot in ${town}${phone ? ` · ${phone}` : ''}.`
            : `Live OpenStreetMap ${category.toLowerCase()} in ${town}, ${townMeta.emirate_en}.`),
        short_description_ar:
          tags['description:ar'] ||
          (isFood || isCafe
            ? `وجهة طعام وضيافة محلية في ${townMeta.label_ar}.`
            : `${categoryAr} في ${townMeta.label_ar}، ${townMeta.emirate_ar} عبر الخريطة الحية.`),
        description_en:
          tags.description ||
          `${rawEn} is a real ${category.toLowerCase()} in ${town} fetched live from OpenStreetMap${
            meta ? ' and enriched with verified Athar Supabase metadata.' : '.'
          }`,
        description_ar:
          tags['description:ar'] ||
          `${rawAr} هو ${categoryAr} في ${townMeta.label_ar} تم جلبه مباشرة من خريطة الشارع المفتوحة${
            meta ? ' ومُعزّز ببيانات أثر الموثّقة.' : '.'
          }`,
        address_en: tags['addr:street']
          ? `${tags['addr:street']}, ${town}, ${townMeta.emirate_en}`
          : `${town}, ${townMeta.emirate_en}`,
        address_ar: tags['addr:street:ar']
          ? `${tags['addr:street:ar']}، ${townMeta.label_ar}`
          : `${townMeta.label_ar}، ${townMeta.emirate_ar}`,
        google_maps_url: googleMapsPlaceSearchUrl(rawEn, town, pt.lat, pt.lng),
        website_url: website,
        provenance_badge: meta?.provenance_badge || 'Unconfirmed',
        provenance_note_en:
          meta?.provenance_note_en ||
          'Live OpenStreetMap record — awaiting local community verification.',
        provenance_note_ar:
          meta?.provenance_note_ar ||
          'سجل مباشر من خريطة الشارع المفتوحة — بانتظار التوثيق المجتمعي.',
        vehicle_tier: tier,
        vehicle_tier_label_en: tLabel.en,
        vehicle_tier_label_ar: tLabel.ar,
        crowd_status: meta?.crowd_status || 'Unknown',
        entry_fee: isFood || isCafe ? 'Menu pricing' : 'Check on site',
        entry_fee_ar: isFood || isCafe ? 'حسب القائمة' : 'تحقق في الموقع',
        entry_fee_aed: 0,
        hours,
        hours_ar: hours,
        best_time_to_visit: isFood || isCafe ? 'Lunch or evening' : 'Morning or late afternoon',
        best_time_to_visit_ar: isFood || isCafe ? 'الغداء أو المساء' : 'الصباح أو قبل الغروب',
        lat: pt.lat,
        lng: pt.lng,
        step_free: stepFree,
        ramp_slope: meta?.ramp_slope || (stepFree ? 'Step-free (OSM)' : 'Not assessed'),
        ramp_slope_ar: meta?.ramp_slope_ar || (stepFree ? 'دخول بدون درج (OSM)' : 'غير مقيّم'),
        terrain_type: meta?.terrain_type || 'Paved',
        terrain_type_ar: meta?.terrain_type_ar || 'مرصوف',
        shaded_retreat: meta?.shaded_retreat ?? (isFood || isCafe || isMuseum),
        accessibility_notes_en:
          meta?.accessibility_notes_en ||
          (stepFree ? 'Marked wheelchair-accessible in OpenStreetMap.' : 'Accessibility details pending community survey.'),
        accessibility_notes_ar:
          meta?.accessibility_notes_ar ||
          (stepFree ? 'مُعلّم كمهيأ للكراسي المتحركة في خريطة الشارع المفتوحة.' : 'تفاصيل الإتاحة بانتظار المسح المجتمعي.'),
        rating: null,
        review_count: 0,
        price_level: null,
        cuisine_en: cuisine,
        cuisine_ar: isFood ? 'مأكولات محلية وعالمية' : isCafe ? 'قهوة ومقهى' : null,
        whatsapp_number: whatsapp,
        phone_number: phone,
        image_url: isFood
          ? IMAGES.feast
          : isCafe
            ? IMAGES.dates
            : isFort
              ? IMAGES.fort
              : isMuseum
                ? IMAGES.palace
                : isViewpoint
                  ? IMAGES.dunes
                  : IMAGES.oasis,
        family_friendly: true,
        near_rail_station: false,
        is_heritage_story: Boolean(meta && (isFort || isMuseum)),
        heritage_story_title_en: meta ? `${meta.name_en} Heritage` : null,
        heritage_story_title_ar: meta ? `تراث ${meta.name_ar}` : null,
        heritage_story_en: meta?.provenance_note_en || null,
        heritage_story_ar: meta?.provenance_note_ar || null,
        is_happening_now: false,
        activity_title_en: null,
        activity_title_ar: null,
        activity_time_en: null,
        activity_time_ar: null,
        is_stargazing_spot: townMeta.bortleClass <= 3 && isViewpoint,
        bortle_class: townMeta.bortleClass,
        recommended_sunset_exit_mins: townMeta.isDesert ? 45 : 0,
        tags: ['osm-live', category.toLowerCase(), town.toLowerCase()],
      });
    }
  }

  // Only fill with offline curated UAE reference records if neither Google Places nor Overpass populated the town
  const fallback = EMIRATE_FALLBACKS[town];
  if (fallback) {
    const existingFoodCount =
      supabaseLayer.pois.filter(
        (p) => p.town === town && (p.category === 'Food' || p.category === 'Cafe')
      ).length + osmPois.filter((p) => p.category === 'Food' || p.category === 'Cafe').length;

    fallback.pois.forEach((p) => {
      const isDining = p.category === 'Food' || p.category === 'Cafe';
      if (
        (osmPois.length === 0 || (isDining && existingFoodCount < 4)) &&
        !existingPoiNames.has(normalizeName(p.name_en))
      ) {
        existingPoiNames.add(normalizeName(p.name_en));
        osmPois.push({
          ...p,
          data_source: 'fallback',
          google_maps_url:
            p.google_maps_url || googleMapsPlaceSearchUrl(p.name_en, town, p.lat, p.lng),
        });
      }
    });

    if (osmStores.length === 0) {
      fallback.stores.forEach((s) => {
        if (!existingStoreNames.has(normalizeName(s.name_en))) {
          const tagged: SouqStore = {
            ...s,
            data_source: 'fallback',
            google_maps_url: googleMapsPlaceSearchUrl(s.name_en, town, s.lat, s.lng),
          };
          osmStores.push(tagged);
          osmStoreItems.push(...createQuickMenuForOsmStore(tagged));
        }
      });
    }
    if (osmUtilities.length === 0) {
      fallback.utilities.forEach((u) => {
        if (!existingUtilNames.has(normalizeName(u.name_en))) {
          osmUtilities.push({
            ...u,
            data_source: 'fallback',
            google_maps_url: googleMapsPlaceSearchUrl(u.name_en, town, u.lat, u.lng),
          });
        }
      });
    }
    if (osmStays.length === 0) {
      fallback.stays.forEach((st) => {
        if (!existingStayNames.has(normalizeName(st.title_en))) {
          osmStays.push({
            ...st,
            data_source: 'fallback',
            google_maps_url:
              st.lat != null && st.lng != null
                ? googleMapsPlaceSearchUrl(st.title_en, town, st.lat, st.lng)
                : googleMapsPlaceSearchUrl(st.title_en, town),
          });
        }
      });
    }
  }

  // Enrich any non-Google UAE landmarks with real Creative Commons photographs from Wikimedia Commons
  const enrichedPois = await enrichPoisWithWikimediaPhotos(osmPois);

  return {
    town,
    center,
    pois: enrichedPois,
    stores: osmStores,
    storeItems: osmStoreItems,
    utilities: osmUtilities,
    stays: osmStays,
    osmElementCount: elements.length + googleBundle.totalCount,
    googleLoadedCount: googleBundle.totalCount,
    googleProvider: googleBundle.provider,
    googleDataFetchedAt: googleBundle.dataFetchedAt ?? null,
    googleIsBundledSnapshot: googleBundle.isBundledSnapshot ?? false,
    fetchedAt: googleBundle.totalCount > 0 ? googleBundle.fetchedAt : cachedAt,
  };
}
