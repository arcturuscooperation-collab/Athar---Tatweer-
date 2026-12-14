import curation from '../data/placeCuration.json';
import { UAE_TOWNS } from '../data/dataset';
import type { Town } from '../types/athar';

/**
 * Corrections applied to raw Google records before they become places, stores, stays or utilities.
 * Runs for every data source, so a fresh `npm run snapshot:google` or live fetch can't reintroduce them.
 */

type Emirate = 'Abu Dhabi' | 'Dubai' | 'Sharjah' | 'Ajman' | 'Umm Al Quwain' | 'Ras Al Khaimah' | 'Fujairah';

const TOWN_EMIRATE: Record<Town, Emirate> = {
  Liwa: 'Abu Dhabi',
  'Al Ain': 'Abu Dhabi',
  'Abu Dhabi': 'Abu Dhabi',
  Dubai: 'Dubai',
  Sharjah: 'Sharjah',
  Fujairah: 'Fujairah',
  'Ras Al Khaimah': 'Ras Al Khaimah',
  Ajman: 'Ajman',
  'Umm Al Quwain': 'Umm Al Quwain',
};

// Emirate names as they appear in Google addresses (English and Arabic)
const EMIRATE_TOKENS: Record<Emirate, string[]> = {
  'Abu Dhabi': ['abu dhabi', 'أبو ظبي', 'أبوظبي'],
  Dubai: ['dubai', 'دبي'],
  Sharjah: ['sharjah', 'الشارقة'],
  Ajman: ['ajman', 'عجمان'],
  'Umm Al Quwain': ['umm al quwain', 'umm al qaiwain', 'أم القيوين'],
  'Ras Al Khaimah': ['ras al khaimah', 'ras al-khaimah', 'رأس الخيمة'],
  Fujairah: ['fujairah', 'الفجيرة'],
};

const EMIRATE_AR: Record<Emirate, string> = {
  'Abu Dhabi': 'أبوظبي',
  Dubai: 'دبي',
  Sharjah: 'الشارقة',
  Ajman: 'عجمان',
  'Umm Al Quwain': 'أم القيوين',
  'Ras Al Khaimah': 'رأس الخيمة',
  Fujairah: 'الفجيرة',
};

/** The emirate named last in an address (Google puts the emirate at the end), or null if none is named. */
export function emirateFromAddress(address: string | null | undefined): Emirate | null {
  if (!address) return null;
  const text = address.toLowerCase();
  let best: { emirate: Emirate; at: number } | null = null;
  for (const [emirate, tokens] of Object.entries(EMIRATE_TOKENS) as [Emirate, string[]][]) {
    for (const token of tokens) {
      const at = text.lastIndexOf(token);
      if (at >= 0 && (!best || at > best.at)) best = { emirate, at };
    }
  }
  return best?.emirate ?? null;
}

type EntityKind = 'poi' | 'store' | 'stay' | 'utility';

interface CurationOverride {
  google_place_id: string;
  entity_kind?: EntityKind;
  category?: string;
  category_ar?: string;
}

// Arabic names written for places where Google has none. Flagged for review by a fluent speaker.
const NAME_AR: Record<string, string> = curation.name_ar;
const HAS_ARABIC = /[\u0600-\u06FF]/;

const EXCLUDED_IDS = new Set(curation.exclude.map((e) => e.google_place_id));
const OVERRIDES = new Map<string, CurationOverride>(
  (curation.overrides as CurationOverride[]).map((o) => [o.google_place_id, o])
);

export interface CurableRecord {
  google_place_id?: string | null;
  formatted_address?: string | null;
  formatted_address_ar?: string | null;
  entity_kind?: EntityKind;
  category: string;
  category_ar: string;
  name_en?: string;
  name_ar?: string | null;
  lat?: number;
  lng?: number;
  phone_number?: string | null;
}

/**
 * UAE toll-free (800) and shared-cost (600) numbers are dialled inside the UAE without the
 * country code: SEHA is 80050, ADNOC 800300. Google stores them as "+971 800 50", which may not
 * connect from a UAE phone, so they are rewritten to the local form. Other numbers are unchanged.
 */
export function normaliseUaeServiceNumber(phone: string | null | undefined): string | null | undefined {
  if (!phone) return phone;
  const digits = phone.replace(/[^\d+]/g, '');
  const match = /^(?:\+971|00971)((?:800|600)\d{2,10})$/.exec(digits);
  return match ? match[1] : phone;
}

export interface CurationResult<T> {
  record: T;
  /** Set when the place is in a different emirate from the town list it appears in, e.g. "Sharjah (East Coast)". */
  areaLabel: { en: string; ar: string } | null;
}

/**
 * Returns the corrected record, or null if it should not be shown in this town's list.
 * - Hand exclusions, category fixes and missing Arabic names from placeCuration.json
 * - Places too far from the town centre are dropped (another city returned by Google's search)
 * - Places in another emirate are dropped (they belong to that emirate's list), except Sharjah's
 *   East Coast enclaves (Kalba, Khor Fakkan) under Fujairah, which visitors there do use: those are relabelled.
 */
export function curateRecord<T extends CurableRecord>(rec: T, town: Town): CurationResult<T> | null {
  const id = rec.google_place_id || '';
  if (id && EXCLUDED_IDS.has(id)) return null;
  if (Number.isFinite(rec.lat) && Number.isFinite(rec.lng)) {
    const d = distanceFromTownKm(town, rec.lat as number, rec.lng as number);
    if (d !== null && d > maxTownDistanceKm(town)) return null;
  }

  const override = id ? OVERRIDES.get(id) : undefined;
  const split = 'name_en' in rec && typeof rec.name_en === 'string' ? splitBilingualName(rec.name_en, rec.name_ar) : null;
  const nameEn = split && split.en !== rec.name_en ? split.en : undefined;
  const nameAr =
    id && !HAS_ARABIC.test(rec.name_ar || '')
      ? NAME_AR[id] ?? (split?.ar && HAS_ARABIC.test(split.ar) ? split.ar : undefined)
      : undefined;
  const localPhone = normaliseUaeServiceNumber(rec.phone_number);
  const phoneChanged = localPhone !== rec.phone_number;
  const record: T =
    override || nameAr || nameEn || phoneChanged
      ? {
          ...rec,
          ...(override?.entity_kind ? { entity_kind: override.entity_kind } : {}),
          ...(override?.category ? { category: override.category } : {}),
          ...(override?.category_ar ? { category_ar: override.category_ar } : {}),
          ...(nameAr ? { name_ar: nameAr } : {}),
          ...(nameEn ? { name_en: nameEn } : {}),
          ...(phoneChanged ? { phone_number: localPhone } : {}),
        }
      : rec;

  const townEmirate = TOWN_EMIRATE[town];
  const placeEmirate = emirateFromAddress(rec.formatted_address) ?? emirateFromAddress(rec.formatted_address_ar);
  if (!placeEmirate || placeEmirate === townEmirate) return { record, areaLabel: null };

  if (town === 'Fujairah' && placeEmirate === 'Sharjah') {
    return {
      record,
      areaLabel: { en: 'Sharjah (East Coast)', ar: `${EMIRATE_AR.Sharjah} (الساحل الشرقي)` },
    };
  }
  return null;
}

/**
 * Some businesses register bilingual names on Google ("Al Khayma Restaurant | مطعم الخيمة", "Fairmont Cafe فيرمونت كافيه").
 * Split them so English mode shows the English part and Arabic mode the Arabic part.
 */
export function splitBilingualName(nameEn: string, nameAr?: string | null): { en: string; ar: string | null } {
  const hasArabicLetters = /[\u0600-\u06FF]/;
  if (!hasArabicLetters.test(nameEn)) return { en: nameEn, ar: nameAr ?? null };
  // Latin part: everything up to where the Arabic starts, minus trailing separators
  const firstArabic = nameEn.search(hasArabicLetters);
  const latin = nameEn.slice(0, firstArabic).replace(/[\s|\-–—:،,]+$/u, '').trim();
  const arabic = nameEn.slice(firstArabic).replace(/^[\s|\-–—:،,]+/u, '').trim();
  const en = /[A-Za-z]/.test(latin) ? latin : nameEn;
  const ar = nameAr && hasArabicLetters.test(nameAr) ? nameAr : arabic || nameAr || null;
  return { en, ar };
}

/**
 * Google only biases searches toward a town, so a town's results can include places from other
 * cities hours away. Drop anything beyond this distance from the town centre. Looser than the map's
 * framing limit, so genuine outlying attractions (e.g. Qasr Al Sarab, 62 km from Liwa) stay listed.
 * The places-proxy Edge Function applies a similar rule before caching.
 */
export function maxTownDistanceKm(town: Town): number {
  const meta = UAE_TOWNS.find((t) => t.id === town);
  return Math.max(40, ((meta?.searchRadiusM ?? 20000) / 1000) * 4);
}

function distanceFromTownKm(town: Town, lat: number, lng: number): number | null {
  const meta = UAE_TOWNS.find((t) => t.id === town);
  if (!meta) return null;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(toRad(lat - meta.lat) / 2) ** 2 +
    Math.cos(toRad(meta.lat)) * Math.cos(toRad(lat)) * Math.sin(toRad(lng - meta.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Hospitals and emergency departments, as opposed to clinics and medical centres. */
export function looksLikeEmergencyHospital(name: string): boolean {
  return /hospital|emergency|مستشفى|طوارئ/i.test(name);
}
