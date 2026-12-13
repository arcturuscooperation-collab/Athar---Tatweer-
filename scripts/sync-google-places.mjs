#!/usr/bin/env node
/**
 * Athar | أثر — Bulk Google Places & Google Maps Menu Photos Sync CLI
 *
 * Syncs REAL Google photographs, menu photographs, phone numbers, addresses,
 * live opening hours, ratings, reviews & coordinates for ALL 9 UAE towns
 * directly into Supabase `public.google_places_cache` (zero AI-generated data).
 *
 * Usage:
 *   GOOGLE_PLACES_API_KEY="..." SUPABASE_SERVICE_ROLE_KEY="..." npm run sync:google
 *   GOOGLE_PLACES_API_KEY="..." SERPAPI_API_KEY="..." SUPABASE_SERVICE_ROLE_KEY="..." npm run sync:google -- --town "Al Ain"
 *
 * Also automatically reads keys from `.env` if present.
 */

import fs from 'node:fs';
import path from 'node:path';

// Minimal .env loader (zero external dependencies)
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
  process.env.GOOGLE_PLACES_API_KEY ||
  process.env.VITE_GOOGLE_PLACES_API_KEY ||
  ''
).trim();
const SERPAPI_KEY = (process.env.SERPAPI_API_KEY || '').trim();
const RAW_SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_URL = RAW_SUPABASE_URL.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
const SUPABASE_SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

const UAE_TOWNS = [
  { id: 'Liwa', ar: 'ليوا', lat: 23.1333, lng: 53.7833, radiusM: 32000 },
  { id: 'Al Ain', ar: 'العين', lat: 24.2075, lng: 55.7447, radiusM: 18000 },
  { id: 'Abu Dhabi', ar: 'أبوظبي', lat: 24.4539, lng: 54.3773, radiusM: 16000 },
  { id: 'Dubai', ar: 'دبي', lat: 25.2048, lng: 55.2708, radiusM: 16000 },
  { id: 'Sharjah', ar: 'الشارقة', lat: 25.3463, lng: 55.4209, radiusM: 14000 },
  { id: 'Fujairah', ar: 'الفجيرة', lat: 25.1288, lng: 56.3265, radiusM: 16000 },
  { id: 'Ras Al Khaimah', ar: 'رأس الخيمة', lat: 25.7895, lng: 55.9432, radiusM: 18000 },
  { id: 'Ajman', ar: 'عجمان', lat: 25.4052, lng: 55.5136, radiusM: 12000 },
  { id: 'Umm Al Quwain', ar: 'أم القيوين', lat: 25.5647, lng: 55.5552, radiusM: 14000 },
];

if (!GOOGLE_API_KEY && !SERPAPI_KEY) {
  console.error(
    'Missing GOOGLE_PLACES_API_KEY (or SERPAPI_API_KEY). Set it in your environment or .env and retry.'
  );
  process.exit(1);
}

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error(
    'Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. Set SUPABASE_SERVICE_ROLE_KEY so this script can upsert into public.google_places_cache.'
  );
  process.exit(1);
}

const townFlagIdx = process.argv.indexOf('--town');
const onlyTown = townFlagIdx !== -1 ? process.argv[townFlagIdx + 1] : null;
const targets = onlyTown
  ? UAE_TOWNS.filter((t) => t.id.toLowerCase() === onlyTown.toLowerCase())
  : UAE_TOWNS;

if (targets.length === 0) {
  console.error(`Unknown --town "${onlyTown}". Choose one of: ${UAE_TOWNS.map((t) => t.id).join(', ')}`);
  process.exit(1);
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

function classify(bucket, name, primaryType, types) {
  const text = `${name} ${primaryType || ''} ${(types || []).join(' ')}`.toLowerCase();
  if (bucket === 'utility') {
    if (/hospital|clinic|medical|seha/.test(text)) {
      return { entity_kind: 'utility', category: 'SEHA Hospital', category_ar: 'مستشفى / رعاية صحية' };
    }
    return { entity_kind: 'utility', category: 'ADNOC Fuel', category_ar: 'محطة أدنوك للوقود' };
  }
  if (bucket === 'stay') {
    if (/camp|glamp/.test(text)) return { entity_kind: 'stay', category: 'Desert Camp', category_ar: 'مخيم صحراوي' };
    if (/resort|palace/.test(text)) return { entity_kind: 'stay', category: 'Resort', category_ar: 'منتجع' };
    return { entity_kind: 'stay', category: 'Hotel', category_ar: 'فندق' };
  }
  if (bucket === 'souq') {
    if (/perfume|oud|bakhoor/.test(text)) return { entity_kind: 'store', category: 'Perfume', category_ar: 'عطور وعود' };
    if (/date|sweet|confection/.test(text)) {
      return { entity_kind: 'store', category: 'Dates and Sweets', category_ar: 'تمور وحلويات' };
    }
    if (/cloth|textile|abaya/.test(text)) return { entity_kind: 'store', category: 'Clothing', category_ar: 'ملابس تراثية' };
    return { entity_kind: 'store', category: 'Crafts', category_ar: 'حرف وسوق' };
  }
  if (bucket === 'food') {
    const isCafe = /cafe|coffee|qahwa|bakery/.test(text);
    return { entity_kind: 'poi', category: isCafe ? 'Cafe' : 'Food', category_ar: isCafe ? 'مقهى' : 'مطعم' };
  }
  if (/fort|castle|qasr/.test(text)) return { entity_kind: 'poi', category: 'Fort', category_ar: 'قلعة' };
  if (/museum|gallery/.test(text)) return { entity_kind: 'poi', category: 'Museum', category_ar: 'متحف' };
  if (/oasis|park|garden/.test(text)) return { entity_kind: 'poi', category: 'Oasis', category_ar: 'واحة' };
  if (/dune|desert|viewpoint|mountain|jebel/.test(text)) {
    return { entity_kind: 'poi', category: 'Viewpoint', category_ar: 'مطل ومعلم طبيعي' };
  }
  return { entity_kind: 'poi', category: 'Heritage', category_ar: 'تراث ومعلم' };
}

async function resolvePhoto(photoName) {
  const res = await fetch(
    `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=900&skipHttpRedirect=true`,
    { headers: { 'X-Goog-Api-Key': GOOGLE_API_KEY } }
  );
  if (!res.ok) return null;
  const data = await res.json();
  return data.photoUri || null;
}

async function searchGoogle(query, town, maxResultCount = 10) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_API_KEY,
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
        'places.reviews',
        'places.accessibilityOptions',
      ].join(','),
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: 'en',
      maxResultCount,
      locationBias: {
        circle: {
          center: { latitude: town.lat, longitude: town.lng },
          radius: Math.min(50000, town.radiusM),
        },
      },
    }),
  });
  if (!res.ok) {
    console.warn(`Google Places HTTP ${res.status} for "${query}"`);
    return [];
  }
  const data = await res.json();
  return Array.isArray(data.places) ? data.places : [];
}

async function fetchSerpApiMenuPhotos(name, town) {
  if (!SERPAPI_KEY) return { dataId: null, menuUrl: null, menuPhotos: [] };
  try {
    const sUrl = new URL('https://serpapi.com/search.json');
    sUrl.searchParams.set('engine', 'google_maps');
    sUrl.searchParams.set('q', `${name}, ${town.id}, United Arab Emirates`);
    sUrl.searchParams.set('ll', `@${town.lat},${town.lng},14z`);
    sUrl.searchParams.set('hl', 'en');
    sUrl.searchParams.set('api_key', SERPAPI_KEY);
    const sRes = await fetch(sUrl);
    if (!sRes.ok) return { dataId: null, menuUrl: null, menuPhotos: [] };
    const sJson = await sRes.json();
    const hit = sJson.place_results || sJson.local_results?.[0];
    const dataId = hit?.data_id || null;
    const menuUrl = sJson.place_results?.menu?.link || null;
    if (!dataId) return { dataId: null, menuUrl, menuPhotos: [] };

    const pUrl = new URL('https://serpapi.com/search.json');
    pUrl.searchParams.set('engine', 'google_maps_photos');
    pUrl.searchParams.set('data_id', dataId);
    pUrl.searchParams.set('hl', 'en');
    pUrl.searchParams.set('api_key', SERPAPI_KEY);
    const pRes = await fetch(pUrl);
    if (!pRes.ok) return { dataId, menuUrl, menuPhotos: [] };
    const pJson = await pRes.json();
    const menuCat = (pJson.categories || []).find((c) => /menu|قائمة/i.test(c.title || ''));
    if (!menuCat?.id) return { dataId, menuUrl, menuPhotos: [] };

    const mUrl = new URL('https://serpapi.com/search.json');
    mUrl.searchParams.set('engine', 'google_maps_photos');
    mUrl.searchParams.set('data_id', dataId);
    mUrl.searchParams.set('category_id', menuCat.id);
    mUrl.searchParams.set('hl', 'en');
    mUrl.searchParams.set('api_key', SERPAPI_KEY);
    const mRes = await fetch(mUrl);
    if (!mRes.ok) return { dataId, menuUrl, menuPhotos: [] };
    const mJson = await mRes.json();
    const menuPhotos = (mJson.photos || [])
      .slice(0, 8)
      .filter((p) => p.image || p.thumbnail)
      .map((p) => ({
        url: p.image || p.thumbnail,
        attribution: p.user?.name || 'Google Maps Menu',
        category: 'Menu',
      }));
    return { dataId, menuUrl, menuPhotos };
  } catch {
    return { dataId: null, menuUrl: null, menuPhotos: [] };
  }
}

async function upsertRows(rows) {
  if (rows.length === 0) return;
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/google_places_cache?on_conflict=google_place_id`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase upsert failed (${res.status}): ${text}`);
  }
}

async function syncTown(town) {
  console.log(`\nSyncing ${town.id} (${town.ar}) from Google...`);
  const buckets = [
    { key: 'heritage', query: `Historic forts, museums, oases and landmarks in ${town.id}, UAE`, limit: 10 },
    { key: 'food', query: `Best Emirati restaurants and Arabic cafes in ${town.id}, UAE`, limit: 10 },
    { key: 'souq', query: `Traditional souq, oud perfume shop and date market in ${town.id}, UAE`, limit: 8 },
    { key: 'stay', query: `Hotels, desert resorts and camps in ${town.id}, UAE`, limit: 6 },
    { key: 'utility', query: `ADNOC service stations and hospitals in ${town.id}, UAE`, limit: 6 },
  ];

  const seen = new Set();
  const rows = [];
  const nowIso = new Date().toISOString();
  const expIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  for (const b of buckets) {
    const places = GOOGLE_API_KEY ? await searchGoogle(b.query, town, b.limit) : [];
    for (const p of places) {
      if (!p.id || !p.displayName?.text || !p.location?.latitude || !p.location?.longitude) continue;
      if (seen.has(p.id)) continue;
      seen.add(p.id);

      const cls = classify(b.key, p.displayName.text, p.primaryType || '', p.types || []);
      const photos = [];
      for (const ph of (p.photos || []).slice(0, 6)) {
        if (!ph?.name) continue;
        const uri = await resolvePhoto(ph.name);
        if (uri) {
          photos.push({
            url: uri,
            attribution: ph.authorAttributions?.[0]?.displayName || 'Google',
            photoName: ph.name,
          });
        }
      }

      let serp = { dataId: null, menuUrl: null, menuPhotos: [] };
      if (b.key === 'food' && SERPAPI_KEY) {
        serp = await fetchSerpApiMenuPhotos(p.displayName.text, town);
      }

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

      const reviews = (p.reviews || [])
        .slice(0, 5)
        .filter((r) => r.text?.text)
        .map((r) => ({
          author: r.authorAttribution?.displayName || 'Google Reviewer',
          rating: typeof r.rating === 'number' ? r.rating : null,
          text: r.text.text,
          relativeTime: r.relativePublishTimeDescription || null,
        }));

      rows.push({
        google_place_id: p.id,
        serpapi_data_id: serp.dataId,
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
        phone_number: p.internationalPhoneNumber || p.nationalPhoneNumber || null,
        website_url: p.websiteUri || null,
        google_maps_url:
          p.googleMapsUri || `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(p.id)}`,
        menu_url: serp.menuUrl,
        rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : null,
        review_count: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
        price_level: mapPriceLevel(p.priceLevel),
        open_now: openNow,
        opening_hours_text: weekdays[0] ? weekdays[0].replace(/^[A-Za-z]+:\s*/, '') : null,
        weekday_descriptions_json: weekdays,
        photos_json: photos,
        menu_photos_json: serp.menuPhotos,
        reviews_json: reviews,
        editorial_summary: p.editorialSummary?.text || null,
        wheelchair_accessible:
          typeof p.accessibilityOptions?.wheelchairAccessibleEntrance === 'boolean'
            ? p.accessibilityOptions.wheelchairAccessibleEntrance
            : null,
        provider: SERPAPI_KEY ? 'hybrid_google' : 'google_places_api',
        fetched_at: nowIso,
        expires_at: expIso,
      });
    }
  }

  await upsertRows(rows);
  console.log(
    `  ✓ Upserted ${rows.length} real Google POIs for ${town.id} (${rows.reduce(
      (n, r) => n + r.photos_json.length,
      0
    )} photos, ${rows.reduce((n, r) => n + r.menu_photos_json.length, 0)} menu photos)`
  );
}

for (const town of targets) {
  await syncTown(town);
}
console.log('\nDone! Your Supabase public.google_places_cache is now populated with live Google data.');
