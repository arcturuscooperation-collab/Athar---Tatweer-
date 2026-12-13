import type { PlacePhoto, Poi } from '../types/athar';

const WIKI_CACHE_KEY = 'athar_wikimedia_photos_v1';
const WIKI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedWikiPhoto {
  url: string;
  title: string;
  fetchedAt: number;
}

/**
 * Verified Wikipedia article title mapping for real UAE landmarks & heritage sites.
 * Fetches real Creative Commons photographs from Wikimedia Commons via the free,
 * keyless Wikipedia REST/Action API — never AI-generated imagery.
 */
const UAE_WIKIPEDIA_TITLES: { match: RegExp; title: string }[] = [
  { match: /al\s*jahili\s*fort/i, title: 'Al_Jahili_Fort' },
  { match: /al\s*ain\s*oasis/i, title: 'Al_Ain_Oasis' },
  { match: /jebel\s*hafeet/i, title: 'Jebel_Hafeet' },
  { match: /qasr\s*al\s*muwaiji/i, title: 'Qasr_Al_Muwaiji' },
  { match: /al\s*ain\s*palace/i, title: 'Al_Ain_Palace_Museum' },
  { match: /al\s*ain\s*national\s*museum/i, title: 'Al_Ain_National_Museum' },
  { match: /al\s*qattara/i, title: 'Al_Qattara_Oasis' },
  { match: /moreeb|tal\s*moreeb/i, title: 'Moreeb_Dune' },
  { match: /liwa\s*oasis|mezairaa/i, title: 'Liwa_Oasis' },
  { match: /qasr\s*al\s*sarab/i, title: 'Qasr_Al_Sarab' },
  { match: /rub.*khali|empty\s*quarter/i, title: "Rub'_al_Khali" },
  { match: /qasr\s*al\s*hosn/i, title: 'Qasr_al-Hosn' },
  { match: /sheikh\s*zayed\s*grand\s*mosque/i, title: 'Sheikh_Zayed_Grand_Mosque' },
  { match: /louvre\s*abu\s*dhabi/i, title: 'Louvre_Abu_Dhabi' },
  { match: /qasr\s*al\s*watan/i, title: 'Qasr_Al_Watan' },
  { match: /al\s*fahidi|bastakiya/i, title: 'Al_Fahidi_Fort' },
  { match: /dubai\s*creek|deira\s*souq|gold\s*souq/i, title: 'Dubai_Creek' },
  { match: /jumeirah\s*mosque/i, title: 'Jumeirah_Mosque' },
  { match: /heart\s*of\s*sharjah|souq\s*al\s*arsah/i, title: 'Heart_of_Sharjah' },
  { match: /islamic\s*civilization/i, title: 'Sharjah_Museum_of_Islamic_Civilization' },
  { match: /al\s*noor\s*island/i, title: 'Al_Noor_Island' },
  { match: /fujairah\s*fort/i, title: 'Fujairah_Fort' },
  { match: /al\s*bidyah|bidya\s*mosque/i, title: 'Al_Bidyah_Mosque' },
  { match: /sheikh\s*zayed\s*mosque.*fujairah/i, title: 'Sheikh_Zayed_Mosque,_Fujairah' },
  { match: /dhayah\s*fort/i, title: 'Dhayah_Fort' },
  { match: /jebel\s*jais/i, title: 'Jebel_Jais' },
  { match: /jazirah\s*al\s*hamra/i, title: 'Al_Jazirah_Al_Hamra' },
  { match: /national\s*museum\s*of\s*ras/i, title: 'National_Museum_of_Ras_Al_Khaimah' },
  { match: /ajman\s*museum|ajman\s*fort/i, title: 'Ajman_Museum' },
  { match: /umm\s*al\s*quwain\s*fort|al\s*ali\s*fort/i, title: 'Umm_Al_Quwain_Fort' },
];

function loadCache(): Record<string, CachedWikiPhoto> {
  try {
    const raw = localStorage.getItem(WIKI_CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, CachedWikiPhoto>;
  } catch {
    return {};
  }
}

function saveCache(cache: Record<string, CachedWikiPhoto>) {
  try {
    localStorage.setItem(WIKI_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage quota errors
  }
}

function resolveWikipediaTitle(poi: Poi): string | null {
  const hay = `${poi.name_en} ${poi.slug}`;
  for (const entry of UAE_WIKIPEDIA_TITLES) {
    if (entry.match.test(hay)) return entry.title;
  }
  return null;
}

/**
 * Batch-fetches real Wikimedia Commons photographs for non-Google UAE landmarks
 * via `en.wikipedia.org/w/api.php` (100% keyless, CORS-enabled, cached 24h).
 */
export async function enrichPoisWithWikimediaPhotos(pois: Poi[]): Promise<Poi[]> {
  if (pois.length === 0) return pois;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return pois;

  const cache = loadCache();
  const now = Date.now();
  const titlesToFetch = new Set<string>();
  const poiTitleMap = new Map<string, string>();

  for (const poi of pois) {
    // Never overwrite real Google Places / SerpApi photos
    if (poi.data_source === 'google_places' || poi.data_source === 'serpapi_google_maps') {
      continue;
    }
    if (
      poi.photos &&
      poi.photos.length > 0 &&
      (poi.photos[0].url.startsWith('http') || poi.photos[0].url.startsWith('./google-media/'))
    ) {
      continue;
    }
    const title = resolveWikipediaTitle(poi);
    if (!title) continue;
    poiTitleMap.set(poi.slug, title);
    const cached = cache[title];
    if (!cached || now - cached.fetchedAt > WIKI_CACHE_TTL_MS) {
      titlesToFetch.add(title);
    }
  }

  if (titlesToFetch.size > 0) {
    const batch = Array.from(titlesToFetch).slice(0, 25);
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      const url = `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&titles=${encodeURIComponent(
        batch.join('|')
      )}&prop=pageimages&piprop=thumbnail&pithumbsize=960`;
      const res = await fetch(url, { signal: controller.signal });
      window.clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json()) as {
          query?: {
            normalized?: { from: string; to: string }[];
            redirects?: { from: string; to: string }[];
            pages?: Record<
              string,
              {
                title?: string;
                thumbnail?: { source?: string };
              }
            >;
          };
        };

        // Build reverse title map from returned canonical title back to requested keys
        const normMap = new Map<string, string>();
        for (const n of data.query?.normalized || []) normMap.set(n.from, n.to);
        const redirMap = new Map<string, string>();
        for (const r of data.query?.redirects || []) redirMap.set(r.from, r.to);

        const pagesByTitle = new Map<string, string>();
        for (const page of Object.values(data.query?.pages || {})) {
          if (page.title && page.thumbnail?.source) {
            pagesByTitle.set(page.title, page.thumbnail.source);
          }
        }

        for (const reqTitle of batch) {
          const step1 = normMap.get(reqTitle) || reqTitle.replace(/_/g, ' ');
          const step2 = redirMap.get(step1) || step1;
          const imgUrl = pagesByTitle.get(step2) || pagesByTitle.get(step1);
          if (imgUrl) {
            cache[reqTitle] = { url: imgUrl, title: step2, fetchedAt: now };
          }
        }
        saveCache(cache);
      }
    } catch {
      // Non-fatal; preserve fallback imagery gracefully
    }
  }

  return pois.map((poi) => {
    const title = poiTitleMap.get(poi.slug);
    if (!title) return poi;
    const hit = cache[title];
    if (!hit?.url) return poi;

    const wikiPhoto: PlacePhoto = {
      url: hit.url,
      attribution: 'Wikimedia Commons',
      category: 'Landmark',
    };
    return {
      ...poi,
      image_url: hit.url,
      photos: [wikiPhoto, ...(poi.photos || []).filter((p) => p.url !== hit.url)],
      photo_attribution: 'Wikimedia Commons',
    };
  });
}

/**
 * Resolve a real Wikimedia Commons photograph for a single UAE town scenic banner.
 */
const TOWN_WIKI_TITLE: Record<string, string> = {
  Liwa: 'Liwa_Oasis',
  'Al Ain': 'Al_Jahili_Fort',
  'Abu Dhabi': 'Qasr_al-Hosn',
  Dubai: 'Dubai_Creek',
  Sharjah: 'Sharjah_Museum_of_Islamic_Civilization',
  Fujairah: 'Fujairah_Fort',
  'Ras Al Khaimah': 'Dhayah_Fort',
  Ajman: 'Ajman_Museum',
  'Umm Al Quwain': 'Umm_Al_Quwain_Fort',
};

export async function fetchWikimediaTownBanner(town: string): Promise<string | null> {
  const title = TOWN_WIKI_TITLE[town];
  if (!title) return null;
  const cache = loadCache();
  const hit = cache[title];
  if (hit?.url && Date.now() - hit.fetchedAt < WIKI_CACHE_TTL_MS) {
    return hit.url;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&titles=${encodeURIComponent(
        title
      )}&prop=pageimages&piprop=thumbnail&pithumbsize=1080`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { title?: string; thumbnail?: { source?: string } }> };
    };
    const first = Object.values(data.query?.pages || {}).find((p) => p.thumbnail?.source);
    if (first?.thumbnail?.source) {
      cache[title] = { url: first.thumbnail.source, title: first.title || title, fetchedAt: Date.now() };
      saveCache(cache);
      return first.thumbnail.source;
    }
  } catch {
    // ignore
  }
  return null;
}
