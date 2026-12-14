#!/usr/bin/env node
/**
 * Audit the bundled Google places snapshot before a demo or after `npm run snapshot:google`.
 *
 *   npm run audit:places
 *
 * Checks every place for: coordinates inside the UAE and near its town, photos that exist on disk,
 * a real Arabic name, the same Google place listed under two towns, and places that sit in a
 * different emirate from their town. Corrections in src/data/placeCuration.json are taken into
 * account (the app applies them at load time, see src/services/placeCuration.ts).
 *
 * Exits with code 1 if anything needs attention, so it can run in CI.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const snapshot = JSON.parse(fs.readFileSync(path.join(root, 'src/data/googlePlacesSnapshot.json'), 'utf8'));
const curation = JSON.parse(fs.readFileSync(path.join(root, 'src/data/placeCuration.json'), 'utf8'));
const datasetTs = fs.readFileSync(path.join(root, 'src/data/dataset.ts'), 'utf8');

const towns = {};
for (const m of datasetTs.matchAll(
  /\{ id: '([^']+)', lat: ([\d.]+), lng: ([\d.]+), zoom: ([\d.]+), searchRadiusM: (\d+)/g
)) {
  towns[m[1]] = { lat: Number(m[2]), lng: Number(m[3]), radiusKm: Number(m[5]) / 1000 };
}

// Keep in step with src/services/placeCuration.ts
const TOWN_EMIRATE = {
  Liwa: 'Abu Dhabi', 'Al Ain': 'Abu Dhabi', 'Abu Dhabi': 'Abu Dhabi', Dubai: 'Dubai', Sharjah: 'Sharjah',
  Fujairah: 'Fujairah', 'Ras Al Khaimah': 'Ras Al Khaimah', Ajman: 'Ajman', 'Umm Al Quwain': 'Umm Al Quwain',
};
const EMIRATE_TOKENS = {
  'Abu Dhabi': ['abu dhabi', 'أبو ظبي', 'أبوظبي'], Dubai: ['dubai', 'دبي'], Sharjah: ['sharjah', 'الشارقة'],
  Ajman: ['ajman', 'عجمان'], 'Umm Al Quwain': ['umm al quwain', 'umm al qaiwain', 'أم القيوين'],
  'Ras Al Khaimah': ['ras al khaimah', 'ras al-khaimah', 'رأس الخيمة'], Fujairah: ['fujairah', 'الفجيرة'],
};
function emirateFromAddress(address) {
  if (!address) return null;
  const text = address.toLowerCase();
  let best = null;
  for (const [emirate, tokens] of Object.entries(EMIRATE_TOKENS)) {
    for (const t of tokens) {
      const at = text.lastIndexOf(t);
      if (at >= 0 && (!best || at > best.at)) best = { emirate, at };
    }
  }
  return best?.emirate ?? null;
}

function km(a, b, c, d) {
  const R = 6371, toRad = (x) => (x * Math.PI) / 180;
  const h = Math.sin(toRad(c - a) / 2) ** 2 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(toRad(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const excluded = new Set(curation.exclude.map((e) => e.google_place_id));
const nameAr = curation.name_ar || {};
const hasArabic = /[؀-ۿ]/;
const issues = {};
const add = (kind, msg) => (issues[kind] ||= []).push(msg);
const seenIds = new Map();
let places = 0, photos = 0, reviewNames = 0;

for (const [town, list] of Object.entries(snapshot.towns)) {
  const t = towns[town];
  for (const p of list) {
    if (excluded.has(p.google_place_id)) continue;
    // Keep in step with maxTownDistanceKm in src/services/placeCuration.ts: the app drops these
    if (Number.isFinite(p.lat) && km(t.lat, t.lng, p.lat, p.lng) > Math.max(40, t.radiusKm * 4)) {
      add('Too far from its town (dropped by the app)', `[${town}] ${p.name_en} — ${km(t.lat, t.lng, p.lat, p.lng).toFixed(0)} km`);
      continue;
    }
    const placeEmirate = emirateFromAddress(p.formatted_address) ?? emirateFromAddress(p.formatted_address_ar);
    const otherEmirate = placeEmirate && placeEmirate !== TOWN_EMIRATE[town];
    if (otherEmirate && !(town === 'Fujairah' && placeEmirate === 'Sharjah')) continue; // dropped by the app
    places++;
    const tag = `[${town}] ${p.name_en} (${p.category})`;

    if (p.google_place_id) {
      if (seenIds.has(p.google_place_id)) add('Same place listed under two towns', `${tag} — also in ${seenIds.get(p.google_place_id)}`);
      else seenIds.set(p.google_place_id, town);
    }
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) {
      add('Missing coordinates', tag);
    } else {
      if (p.lat < 22.5 || p.lat > 26.2 || p.lng < 51.5 || p.lng > 56.5) add('Outside the UAE', `${tag} @ ${p.lat},${p.lng}`);
      const d = km(t.lat, t.lng, p.lat, p.lng);
      if (d > Math.max(25, t.radiusKm * 2.5)) add('Far from its town (left out of map framing)', `${tag} — ${d.toFixed(0)} km away`);
    }
    if (!hasArabic.test(p.name_ar || '')) {
      if (nameAr[p.google_place_id]) reviewNames++;
      else add('No Arabic name', tag);
    }
    const list2 = [...(p.photos_json || []), ...(p.menu_photos_json || [])];
    if ((p.photos_json || []).length === 0 && p.entity_kind !== 'utility') add('No photos', tag);
    for (const ph of list2) {
      photos++;
      if (!ph.url) continue;
      if (/^https?:/i.test(ph.url)) continue; // remote photo: can't check offline
      if (!fs.existsSync(path.join(root, 'public', ph.url.replace(/^\.\//, '')))) add('Photo file missing', `${tag}: ${ph.url}`);
    }
  }
}

console.log(`Checked ${places} places and ${photos} photos (snapshot generated ${snapshot.generated_at}).`);
if (reviewNames) console.log(`${reviewNames} Arabic names come from placeCuration.json and still need a fluent review.`);
const kinds = Object.keys(issues);
if (kinds.length === 0) {
  console.log('No problems found.');
} else {
  for (const k of kinds) {
    console.log(`\n${k} (${issues[k].length})`);
    for (const line of issues[k].slice(0, 30)) console.log(`  - ${line}`);
    if (issues[k].length > 30) console.log(`  … and ${issues[k].length - 30} more`);
  }
}
// "Far from its town" is informational: those places still show, they just don't widen the map's framing
const blocking = kinds.filter((k) => !k.startsWith('Far from its town') && !k.startsWith('Too far from its town'));
process.exit(blocking.length ? 1 : 0);
