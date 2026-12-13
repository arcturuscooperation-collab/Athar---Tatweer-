#!/usr/bin/env node
/**
 * Athar | أثر — Authentic Google Places & Google Maps Menu Photos Snapshot Builder
 *
 * Fetches 100% REAL Google data (zero AI-generated data) across ALL 9 UAE towns:
 *   - Google Places API (New): real photographs (resolved to keyless googleusercontent URIs),
 *     phone numbers, addresses (EN + AR), Arabic localized names, coordinates, ratings,
 *     review counts, top Google reviews, weekly opening hours & structured periods
 *     (for live UAE-time Open/Closed computation), websites, and wheelchair accessibility.
 *   - SerpApi Google Maps + Google Maps Photos (category_id=CgIYIQ "Menu"):
 *     real Google Maps Menu photographs and official menu URLs for UAE restaurants & cafes.
 *
 * Writes keyless JSON to `public/data/google-places-snapshot.json` so ZERO API keys
 * are ever bundled or exposed in the client app.
 *
 * Usage:
 *   GOOGLE_MAPS_API_KEY="..." SERPAPI_KEY="..." npm run snapshot:google
 *   GOOGLE_MAPS_API_KEY="..." SERPAPI_KEY="..." npm run snapshot:google -- --town "Al Ain"
 */

import fs from 'node:fs';
import path from 'node:path';

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDotEnv();

const GOOGLE_API_KEY = (
  process.env.GOOGLE_MAPS_API_KEY ||
  process.env.GOOGLE_PLACES_API_KEY ||
  process.env.VITE_GOOGLE_PLACES_API_KEY ||
  ''
).trim();

const SERPAPI_KEY = (
  process.env.SERPAPI_KEY ||
  process.env.SERPAPI_API_KEY ||
  ''
).trim();

if (!GOOGLE_API_KEY) {
  console.error('Missing GOOGLE_MAPS_API_KEY (or GOOGLE_PLACES_API_KEY). Aborting.');
  process.exit(1);
}

const UAE_TOWNS = [
  { id: 'Liwa', ar: 'ليوا', lat: 23.1333, lng: 53.7833, radiusM: 48000, maxDistKm: 80, menuLimit: 5 },
  { id: 'Al Ain', ar: 'العين', lat: 24.2075, lng: 55.7447, radiusM: 20000, maxDistKm: 34, menuLimit: 8 },
  { id: 'Abu Dhabi', ar: 'أبوظبي', lat: 24.4539, lng: 54.3773, radiusM: 18000, maxDistKm: 32, menuLimit: 8 },
  { id: 'Dubai', ar: 'دبي', lat: 25.2048, lng: 55.2708, radiusM: 18000, maxDistKm: 32, menuLimit: 8 },
  { id: 'Sharjah', ar: 'الشارقة', lat: 25.3463, lng: 55.4209, radiusM: 13000, maxDistKm: 18, menuLimit: 6 },
  { id: 'Fujairah', ar: 'الفجيرة', lat: 25.1288, lng: 56.3265, radiusM: 18000, maxDistKm: 35, menuLimit: 5 },
  { id: 'Ras Al Khaimah', ar: 'رأس الخيمة', lat: 25.7895, lng: 55.9432, radiusM: 22000, maxDistKm: 42, menuLimit: 5 },
  { id: 'Ajman', ar: 'عجمان', lat: 25.4052, lng: 55.5136, radiusM: 11000, maxDistKm: 14, menuLimit: 5 },
  { id: 'Umm Al Quwain', ar: 'أم القيوين', lat: 25.5647, lng: 55.5552, radiusM: 14000, maxDistKm: 20, menuLimit: 5 },
];

const args = process.argv.slice(2);
const townFlagIdx = args.indexOf('--town');
const onlyTown = townFlagIdx !== -1 ? args[townFlagIdx + 1] : null;
const skipSerp = args.includes('--skip-serpapi');
const targets = onlyTown
  ? UAE_TOWNS.filter((t) => t.id.toLowerCase() === onlyTown.toLowerCase())
  : UAE_TOWNS;

if (targets.length === 0) {
  console.error(`Unknown --town "${onlyTown}". Choose one of: ${UAE_TOWNS.map((t) => t.id).join(', ')}`);
  process.exit(1);
}

const OUT_PATH = path.resolve(process.cwd(), 'public/data/google-places-snapshot.json');

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function mapPriceLevel(level) {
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

function isSafeKeylessImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (!/^https:\/\//i.test(url)) return false;
  if (/AIza|[?&]key=|api_key=/i.test(url)) return false;
  return true;
}

function classify(bucket, name, primaryType, types) {
  const text = `${name} ${primaryType || ''} ${(types || []).join(' ')}`.toLowerCase();
  if (bucket === 'fuel') {
    return { entity_kind: 'utility', category: 'ADNOC Fuel', category_ar: 'محطة أدنوك للوقود' };
  }
  if (bucket === 'hospital') {
    return { entity_kind: 'utility', category: 'SEHA Hospital', category_ar: 'مستشفى / رعاية صحية' };
  }
  if (bucket === 'stay') {
    if (/camp|glamp|tented/.test(text)) return { entity_kind: 'stay', category: 'Desert Camp', category_ar: 'مخيم صحراوي' };
    if (/resort|palace|qasr/.test(text)) return { entity_kind: 'stay', category: 'Resort', category_ar: 'منتجع' };
    return { entity_kind: 'stay', category: 'Hotel', category_ar: 'فندق' };
  }
  if (bucket === 'souq') {
    if (/perfume|oud|bakhoor|fragrance/.test(text)) {
      return { entity_kind: 'store', category: 'Perfume', category_ar: 'عطور وعود' };
    }
    if (/date|sweet|confection|halwa|chocolate/.test(text)) {
      return { entity_kind: 'store', category: 'Dates and Sweets', category_ar: 'تمور وحلويات' };
    }
    if (/cloth|textile|abaya|kandura|fabric/.test(text)) {
      return { entity_kind: 'store', category: 'Clothing', category_ar: 'ملابس تراثية' };
    }
    return { entity_kind: 'store', category: 'Crafts', category_ar: 'حرف وسوق' };
  }
  if (bucket === 'cafe') {
    return { entity_kind: 'poi', category: 'Cafe', category_ar: 'مقهى' };
  }
  if (bucket === 'food') {
    const isCafe = /\b(cafe|coffee|qahwa|roastery|bakery)\b/.test(text) && !/restaurant|kitchen|grill|dining|mandi/.test(text);
    return { entity_kind: 'poi', category: isCafe ? 'Cafe' : 'Food', category_ar: isCafe ? 'مقهى' : 'مطعم' };
  }
  if (/fort|castle|qasr|citadel/.test(text)) return { entity_kind: 'poi', category: 'Fort', category_ar: 'قلعة' };
  if (/museum|gallery|louvre|house of|heritage village/.test(text)) {
    return { entity_kind: 'poi', category: 'Museum', category_ar: 'متحف' };
  }
  if (/oasis|park|garden|mangrove|corniche/.test(text)) {
    return { entity_kind: 'poi', category: 'Oasis', category_ar: 'واحة' };
  }
  if (/dune|desert|viewpoint|mountain|jebel|peak|moreeb|safari/.test(text)) {
    return { entity_kind: 'poi', category: 'Viewpoint', category_ar: 'مطل ومعلم طبيعي' };
  }
  return { entity_kind: 'poi', category: 'Heritage', category_ar: 'تراث ومعلم' };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function run() {
    while (nextIdx < items.length) {
      const i = nextIdx++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return results;
}

const SEARCH_FIELD_MASK = [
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
  'places.reviews',
  'places.accessibilityOptions',
].join(',');

async function searchGoogleText(query, town, maxResultCount = 10) {
  const res = await fetchJsonWithTimeout('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_API_KEY,
      'X-Goog-FieldMask': SEARCH_FIELD_MASK,
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: 'en',
      regionCode: 'AE',
      maxResultCount,
      locationBias: {
        circle: {
          center: { latitude: town.lat, longitude: town.lng },
          radius: Math.min(50000, town.radiusM),
        },
      },
    }),
  });
  if (!res.ok || !res.data?.places) return [];
  return res.data.places;
}

async function fetchArabicDetails(placeId) {
  const res = await fetchJsonWithTimeout(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=ar`,
    {
      headers: {
        'X-Goog-Api-Key': GOOGLE_API_KEY,
        'X-Goog-FieldMask': 'displayName,formattedAddress',
      },
    },
    10000
  );
  if (!res.ok || !res.data) return { name_ar: null, address_ar: null };
  return {
    name_ar: res.data.displayName?.text || null,
    address_ar: res.data.formattedAddress || null,
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function resolveGooglePhotoUri(photoName, maxWidthPx = 900) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetchJsonWithTimeout(
      `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${maxWidthPx}&skipHttpRedirect=true`,
      {
        headers: { 'X-Goog-Api-Key': GOOGLE_API_KEY },
      },
      12000
    );
    if (res.status === 429) {
      await sleep(6000 * (attempt + 1));
      continue;
    }
    const uri = res.ok ? res.data?.photoUri : null;
    return isSafeKeylessImageUrl(uri) ? uri : null;
  }
  return null;
}

let serpApiCallsUsed = 0;

/**
 * Fetch authentic Google Maps Menu photos & menu URL via SerpApi:
 * 1. `engine=google_maps&place_id={placeId}&hl=en` -> gets `data_id`, `menu.link`, `menu_highlights`
 * 2. `engine=google_maps_photos&data_id={data_id}&category_id=CgIYIQ&hl=en` -> authentic "Menu" tab photos!
 */
async function fetchSerpApiMenuData(placeId, nameEn, townName) {
  if (!SERPAPI_KEY || skipSerp) {
    return { dataId: null, menuUrl: null, menuPhotos: [] };
  }

  let dataId = null;
  let menuUrl = null;

  // Step 1: Lookup exact place via Google place_id
  serpApiCallsUsed += 1;
  const placeRes = await fetchJsonWithTimeout(
    `https://serpapi.com/search.json?engine=google_maps&place_id=${encodeURIComponent(placeId)}&hl=en&api_key=${encodeURIComponent(SERPAPI_KEY)}`,
    {},
    18000
  );

  const pr = placeRes.ok ? placeRes.data?.place_results : null;
  if (pr) {
    dataId = pr.data_id || null;
    menuUrl = pr.menu?.link || pr.order_online?.link || null;
  }

  // Fallback text lookup only if place_id didn't yield data_id
  if (!dataId) {
    serpApiCallsUsed += 1;
    const searchRes = await fetchJsonWithTimeout(
      `https://serpapi.com/search.json?engine=google_maps&type=search&q=${encodeURIComponent(`${nameEn} ${townName} UAE`)}&hl=en&api_key=${encodeURIComponent(SERPAPI_KEY)}`,
      {},
      18000
    );
    const match = searchRes.ok
      ? searchRes.data?.place_results || searchRes.data?.local_results?.[0]
      : null;
    if (match) {
      dataId = match.data_id || null;
      menuUrl = menuUrl || match.menu?.link || null;
    }
  }

  const menuPhotos = [];
  if (dataId) {
    // Step 2: Directly pull the Google Maps "Menu" photo category (`CgIYIQ`)
    serpApiCallsUsed += 1;
    const menuRes = await fetchJsonWithTimeout(
      `https://serpapi.com/search.json?engine=google_maps_photos&data_id=${encodeURIComponent(dataId)}&category_id=CgIYIQ&hl=en&api_key=${encodeURIComponent(SERPAPI_KEY)}`,
      {},
      18000
    );
    const photos = menuRes.ok && Array.isArray(menuRes.data?.photos) ? menuRes.data.photos : [];
    const seen = new Set();
    for (const ph of photos) {
      const url = ph.image || ph.thumbnail;
      if (!isSafeKeylessImageUrl(url) || seen.has(url)) continue;
      seen.add(url);
      menuPhotos.push({
        url,
        attribution: 'Google Maps · Menu',
        category: 'menu',
      });
      if (menuPhotos.length >= 6) break;
    }
  }

  return { dataId, menuUrl, menuPhotos };
}

function buildBucketsForTown(town) {
  if (town.id === 'Liwa') {
    return [
      { bucket: 'heritage', query: 'Moreeb Dune, Mezairaa Fort, Liwa Oasis landmarks and desert viewpoints, Abu Dhabi, UAE', limit: 10 },
      { bucket: 'food', query: 'Restaurants in Liwa Oasis Mezairaa, Abu Dhabi, United Arab Emirates', limit: 8 },
      { bucket: 'cafe', query: 'Cafes and coffee shops in Liwa Oasis Mezairaa, Abu Dhabi, UAE', limit: 5 },
      { bucket: 'souq', query: 'Dates shop, souq and local market in Liwa Mezairaa, Abu Dhabi, UAE', limit: 6 },
      { bucket: 'stay', query: 'Qasr Al Sarab, desert resorts, camps and hotels in Liwa Oasis, Abu Dhabi, UAE', limit: 6 },
      { bucket: 'fuel', query: 'ADNOC service station Liwa Mezairaa, Abu Dhabi, UAE', limit: 4 },
      { bucket: 'hospital', query: 'Liwa Hospital and medical clinic Mezairaa, Abu Dhabi, UAE', limit: 3 },
    ];
  }
  return [
    { bucket: 'heritage', query: `Famous historic forts, museums, oases and cultural landmarks in ${town.id}, United Arab Emirates`, limit: 10 },
    { bucket: 'food', query: `Best Emirati and traditional Arabic restaurants in ${town.id}, United Arab Emirates`, limit: 10 },
    { bucket: 'cafe', query: `Popular Arabic cafes, specialty coffee and bakeries in ${town.id}, United Arab Emirates`, limit: 6 },
    { bucket: 'souq', query: `Traditional souq, oud perfume shop, date market and heritage crafts in ${town.id}, United Arab Emirates`, limit: 8 },
    { bucket: 'stay', query: `Best hotels, resorts and desert camps in ${town.id}, United Arab Emirates`, limit: 6 },
    { bucket: 'fuel', query: `ADNOC service station in ${town.id}, United Arab Emirates`, limit: 4 },
    { bucket: 'hospital', query: `Hospital and emergency medical center in ${town.id}, United Arab Emirates`, limit: 4 },
  ];
}

async function fetchTownSnapshot(town) {
  const buckets = buildBucketsForTown(town);
  const nowIso = new Date().toISOString();
  const seenIds = new Set();
  const rawEntries = [];

  for (const b of buckets) {
    const places = await searchGoogleText(b.query, town, b.limit);
    for (const p of places) {
      if (!p.id || !p.displayName?.text) continue;
      const lat = p.location?.latitude;
      const lng = p.location?.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      // Strict UAE bounds
      if (lat < 22.4 || lat > 26.5 || lng < 51.4 || lng > 56.5) continue;
      // Strict distance check so Dubai/Sharjah/Ajman/UAQ don't bleed into each other
      const distKm = haversineKm(town.lat, town.lng, lat, lng);
      const addrLower = (p.formattedAddress || '').toLowerCase();
      const mentionsTown = addrLower.includes(town.id.toLowerCase());
      if (distKm > town.maxDistKm && !mentionsTown) continue;
      if (seenIds.has(p.id)) continue;
      seenIds.add(p.id);

      const cls = classify(b.bucket, p.displayName.text, p.primaryType, p.types);
      rawEntries.push({ bucket: b.bucket, cls, place: p });
    }
  }

  // Resolve Arabic names + keyless Google photo URIs in parallel
  const records = await mapPool(rawEntries, 6, async ({ cls, place: p }) => {
    const ar = await fetchArabicDetails(p.id);
    const maxPhotos = cls.entity_kind === 'poi' ? 5 : cls.entity_kind === 'utility' ? 2 : 3;
    const photoInputs = (p.photos || []).slice(0, maxPhotos).filter((ph) => Boolean(ph.name));

    const resolvedPhotos = [];
    for (const ph of photoInputs) {
      const uri = await resolveGooglePhotoUri(ph.name, 900);
      if (uri) {
        resolvedPhotos.push({
          url: uri,
          attribution: ph.authorAttributions?.[0]?.displayName || 'Google',
        });
      }
    }

    const weekdays =
      p.regularOpeningHours?.weekdayDescriptions ||
      p.currentOpeningHours?.weekdayDescriptions ||
      [];
    const periods = Array.isArray(p.regularOpeningHours?.periods)
      ? p.regularOpeningHours.periods.map((per) => ({
          open: per.open
            ? { day: per.open.day ?? 0, hour: per.open.hour ?? 0, minute: per.open.minute ?? 0 }
            : null,
          close: per.close
            ? { day: per.close.day ?? 0, hour: per.close.hour ?? 0, minute: per.close.minute ?? 0 }
            : null,
        }))
      : [];

    const openNow =
      typeof p.currentOpeningHours?.openNow === 'boolean'
        ? p.currentOpeningHours.openNow
        : typeof p.regularOpeningHours?.openNow === 'boolean'
          ? p.regularOpeningHours.openNow
          : null;

    const reviews = (p.reviews || [])
      .slice(0, 5)
      .filter((r) => Boolean(r.text?.text))
      .map((r) => ({
        author: r.authorAttribution?.displayName || 'Google Reviewer',
        rating: typeof r.rating === 'number' ? r.rating : null,
        text: r.text.text,
        relativeTime: r.relativePublishTimeDescription || null,
      }));

    return {
      google_place_id: p.id,
      serpapi_data_id: null,
      town: town.id,
      town_ar: town.ar,
      entity_kind: cls.entity_kind,
      category: cls.category,
      category_ar: cls.category_ar,
      name_en: p.displayName.text,
      name_ar: ar.name_ar || p.displayName.text,
      formatted_address: p.formattedAddress || null,
      formatted_address_ar: ar.address_ar || p.formattedAddress || null,
      lat: Number(p.location.latitude.toFixed(6)),
      lng: Number(p.location.longitude.toFixed(6)),
      phone_number: p.internationalPhoneNumber || p.nationalPhoneNumber || null,
      website_url: p.websiteUri || null,
      google_maps_url:
        p.googleMapsUri || `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(p.id)}`,
      menu_url: null,
      rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : null,
      review_count: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
      price_level: mapPriceLevel(p.priceLevel),
      open_now: openNow,
      opening_hours_text: weekdays[0] ? weekdays[0].replace(/^[A-Za-z]+:\s*/, '') : null,
      weekday_descriptions_json: weekdays,
      opening_periods_json: periods,
      photos_json: resolvedPhotos,
      menu_photos_json: [],
      reviews_json: reviews,
      editorial_summary: p.editorialSummary?.text || null,
      wheelchair_accessible:
        typeof p.accessibilityOptions?.wheelchairAccessibleEntrance === 'boolean'
          ? p.accessibilityOptions.wheelchairAccessibleEntrance
          : null,
      provider: 'google_places_api',
      fetched_at: nowIso,
    };
  });

  // Enrich top Food & Cafe venues per town with REAL Google Maps Menu photos & menu links via SerpApi
  const diningCandidates = records
    .filter((r) => r.entity_kind === 'poi' && (r.category === 'Food' || r.category === 'Cafe'))
    .sort((a, b) => (b.review_count || 0) - (a.review_count || 0))
    .slice(0, town.menuLimit);

  let menuPhotoCount = 0;
  let menuVenuesCount = 0;

  if (SERPAPI_KEY && !skipSerp && diningCandidates.length > 0) {
    await mapPool(diningCandidates, 3, async (rec) => {
      const m = await fetchSerpApiMenuData(rec.google_place_id, rec.name_en, town.id);
      if (m.dataId) rec.serpapi_data_id = m.dataId;
      if (m.menuUrl) rec.menu_url = m.menuUrl;
      if (m.menuPhotos.length > 0) {
        rec.menu_photos_json = m.menuPhotos;
        rec.provider = 'hybrid_google';
        menuPhotoCount += m.menuPhotos.length;
        menuVenuesCount += 1;
      } else if (m.menuUrl) {
        rec.provider = 'hybrid_google';
      }
    });
  }

  const totalPhotos = records.reduce((s, r) => s + r.photos_json.length, 0);
  const counts = {
    pois: records.filter((r) => r.entity_kind === 'poi').length,
    food: records.filter((r) => r.entity_kind === 'poi' && (r.category === 'Food' || r.category === 'Cafe')).length,
    stores: records.filter((r) => r.entity_kind === 'store').length,
    stays: records.filter((r) => r.entity_kind === 'stay').length,
    utilities: records.filter((r) => r.entity_kind === 'utility').length,
    photos: totalPhotos,
    menuVenues: menuVenuesCount,
    menuPhotos: menuPhotoCount,
  };

  return { records, counts };
}

async function main() {
  console.log(`Athar Google Places & Menu Snapshot Builder`);
  console.log(`Providers: Google Places API (New)${SERPAPI_KEY && !skipSerp ? ' + SerpApi Google Maps Menu Photos' : ''}`);
  console.log(`Towns: ${targets.map((t) => t.id).join(', ')}\n`);

  // Preserve existing towns if refreshing a subset with --town
  let existingByTown = {};
  if (onlyTown && fs.existsSync(OUT_PATH)) {
    try {
      const prev = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
      if (prev && typeof prev.towns === 'object') existingByTown = prev.towns;
    } catch {
      // ignore corrupted previous file
    }
  }

  const townsOut = { ...existingByTown };
  let grandTotalRecords = 0;
  let grandTotalPhotos = 0;
  let grandTotalMenuPhotos = 0;

  for (const town of targets) {
    process.stdout.write(`→ Fetching ${town.id} (${town.ar})... `);
    const { records, counts } = await fetchTownSnapshot(town);
    townsOut[town.id] = records;
    grandTotalRecords += records.length;
    grandTotalPhotos += counts.photos;
    grandTotalMenuPhotos += counts.menuPhotos;
    console.log(
      `${records.length} places (Explore/Food: ${counts.pois} [${counts.food} dining], Souq: ${counts.stores}, Stays: ${counts.stays}, SOS: ${counts.utilities}) | ${counts.photos} photos | ${counts.menuPhotos} menu photos across ${counts.menuVenues} venues`
    );
  }

  const payload = {
    version: 2,
    generated_at: new Date().toISOString(),
    providers: SERPAPI_KEY && !skipSerp ? ['google_places_api', 'serpapi_google_maps'] : ['google_places_api'],
    attribution: 'Data & photographs © Google Maps / Google Places API',
    towns: townsOut,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const serialized = JSON.stringify(payload);
  // Final safety assertion: never write API keys into public snapshot
  if (serialized.includes(GOOGLE_API_KEY) || (SERPAPI_KEY && serialized.includes(SERPAPI_KEY))) {
    console.error('ABORT: Detected API key leak in serialized snapshot!');
    process.exit(1);
  }

  fs.writeFileSync(OUT_PATH, serialized, 'utf8');
  const kb = (Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(1);
  console.log(`\nDone! Wrote ${OUT_PATH} (${kb} KB)`);
  console.log(
    `Totals: ${grandTotalRecords} real Google places, ${grandTotalPhotos} place photos, ${grandTotalMenuPhotos} menu photos (SerpApi calls used: ${serpApiCallsUsed}).`
  );
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
