import curation from '../data/placeCuration.json';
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
  name_ar?: string | null;
}

export interface CurationResult<T> {
  record: T;
  /** Set when the place is in a different emirate from the town list it appears in, e.g. "Sharjah (East Coast)". */
  areaLabel: { en: string; ar: string } | null;
}

/**
 * Returns the corrected record, or null if it should not be shown in this town's list.
 * - Hand exclusions, category fixes and missing Arabic names from placeCuration.json
 * - Places in another emirate are dropped (they belong to that emirate's list), except Sharjah's
 *   East Coast enclaves (Kalba, Khor Fakkan) under Fujairah, which visitors there do use: those are relabelled.
 */
export function curateRecord<T extends CurableRecord>(rec: T, town: Town): CurationResult<T> | null {
  const id = rec.google_place_id || '';
  if (id && EXCLUDED_IDS.has(id)) return null;

  const override = id ? OVERRIDES.get(id) : undefined;
  const nameAr = id && !HAS_ARABIC.test(rec.name_ar || '') ? NAME_AR[id] : undefined;
  const record: T =
    override || nameAr
      ? {
          ...rec,
          ...(override?.entity_kind ? { entity_kind: override.entity_kind } : {}),
          ...(override?.category ? { category: override.category } : {}),
          ...(override?.category_ar ? { category_ar: override.category_ar } : {}),
          ...(nameAr ? { name_ar: nameAr } : {}),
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

/** Hospitals and emergency departments, as opposed to clinics and medical centres. */
export function looksLikeEmergencyHospital(name: string): boolean {
  return /hospital|emergency|مستشفى|طوارئ/i.test(name);
}
