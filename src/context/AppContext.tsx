import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { TOWN_COORDS, UAE_TOWNS } from '../data/dataset';
import { resolveImage } from '../data/images';
import {
  fetchAtharLiveData,
  getCachedBundle,
  getSeedBundle,
  type AtharLiveBundle,
  type DataSourceMode,
} from '../services/atharDataService';
import {
  getAllSnapshotGoogleStores,
  getGoogleTownHeroPhoto,
  getSynchronousGoogleTownBundle,
} from '../services/googlePlacesService';
import { useClockTick, useLiveGoogleTown } from '../hooks/useLiveGoogleTown';
import {
  fetchRecentCrowdReports,
  loadLocalCrowdReports,
  newestReport,
  saveLocalCrowdReport,
  submitCrowdReport,
  type CrowdLevel,
  type CrowdReport,
} from '../services/crowdService';
import {
  fetchLiveUaeTownPlaces,
  type UaeLivePlacesResult,
} from '../services/uaePlacesService';
import {
  fetchLiveDesertWeather,
  getInitialWeather,
  type LiveTownWeather,
} from '../services/weatherService';
import {
  enrichPoisWithWikimediaPhotos,
  fetchWikimediaTownBanner,
} from '../services/wikimediaPhotosService';
import type {
  CrowdStatus,
  DesertUtility,
  ExploreSubView,
  Language,
  Poi,
  SavedItem,
  SouqItem,
  SouqStore,
  TabId,
  Town,
  TransitRoute,
  TripBooking,
} from '../types/athar';

const SAVED_KEY = 'athar_saved_items_v3';
const LANG_KEY = 'athar_lang_v1';
const TOWN_KEY = 'athar_town_v1';
const BOOKINGS_KEY = 'athar_bookings_v1';
const THEME_KEY = 'athar_theme_v1';

export type ThemeMode = 'light' | 'dark';

const CROWD_ORDER: CrowdLevel[] = ['Quiet', 'Moderate', 'Busy'];
const VALID_TOWNS = new Set<string>(UAE_TOWNS.map((t) => t.id));

function nextCrowdStatus(current: CrowdStatus): CrowdLevel {
  // 'Unknown' isn't in the order (-1), so the first tap reports 'Quiet'
  const idx = current === 'Unknown' ? -1 : CROWD_ORDER.indexOf(current);
  return CROWD_ORDER[(idx + 1) % CROWD_ORDER.length];
}

function buildInitialWeatherMap(): Record<Town, LiveTownWeather> {
  return UAE_TOWNS.reduce(
    (acc, t) => {
      acc[t.id] = getInitialWeather(t.id);
      return acc;
    },
    {} as Record<Town, LiveTownWeather>
  );
}

interface AppContextValue {
  lang: Language;
  setLang: (l: Language) => void;
  toggleLang: () => void;
  isRtl: boolean;
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;
  toggleTheme: () => void;
  isDark: boolean;
  town: Town;
  setTown: (t: Town) => void;
  activeTab: TabId;
  setActiveTab: (t: TabId) => void;
  exploreView: ExploreSubView;
  setExploreView: (v: ExploreSubView) => void;
  selectedPoi: Poi | null;
  setSelectedPoi: (p: Poi | null) => void;
  selectedStore: SouqStore | null;
  setSelectedStore: (s: SouqStore | null) => void;
  savedDrawerOpen: boolean;
  setSavedDrawerOpen: (open: boolean) => void;
  savedItems: SavedItem[];
  isSaved: (id: string) => boolean;
  toggleSavePoi: (poi: Poi) => void;
  toggleSaveStore: (store: SouqStore) => void;
  removeSavedItem: (id: string) => void;
  clearAllSavedItems: () => void;
  guideSeedPrompt: string | null;
  askAthar: (prompt: string) => void;
  clearGuideSeedPrompt: () => void;
  bookings: TripBooking[];
  addBooking: (booking: TripBooking) => void;
  podOnly: boolean;
  setPodOnly: (v: boolean | ((prev: boolean) => boolean)) => void;
  // Layered Supabase + Live OpenStreetMap (Nominatim/Overpass) Data
  dataBundle: AtharLiveBundle;
  pois: Poi[];
  utilities: DesertUtility[];
  stores: SouqStore[];
  souqItems: SouqItem[];
  transitRoutes: TransitRoute[];
  dataSource: DataSourceMode;
  isLoadingOsm: boolean;
  osmLoadedCount: number;
  googleLoadedCount: number;
  googleProvider: 'google_places_api' | 'serpapi_google_maps' | 'hybrid_google' | null;
  /** When the Google data on screen was actually fetched; used to label it Live vs Saved. */
  googleDataFetchedAt: string | null;
  /** True when the Google data on screen is the snapshot built into the app (never "Live"). */
  googleDataIsBundled: boolean;
  townBannerUrl: string | null;
  isOnline: boolean;
  refreshLiveData: () => Promise<void>;
  cyclePoiCrowdStatus: (slug: string) => void;
  cycleStoreCrowdStatus: (slug: string) => void;
  // Live Open-Meteo Weather
  weather: LiveTownWeather;
  refreshWeather: (targetTown?: Town) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [supabaseBundle, setSupabaseBundle] = useState<AtharLiveBundle>(
    () => getCachedBundle() || getSeedBundle()
  );
  const [osmByTown, setOsmByTown] = useState<Partial<Record<Town, UaeLivePlacesResult>>>({});
  const [townBanners, setTownBanners] = useState<Partial<Record<Town, string>>>({});
  const [isLoadingOsm, setIsLoadingOsm] = useState(false);
  // This device's own crowd reports, and everyone's recent reports for the current town
  const [localCrowd, setLocalCrowd] = useState(() => loadLocalCrowdReports());
  const [sharedCrowd, setSharedCrowd] = useState<Record<string, CrowdReport>>({});

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [lang, setLangState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      return saved === 'ar' ? 'ar' : 'en';
    } catch {
      return 'en';
    }
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [town, setTownState] = useState<Town>(() => {
    try {
      const qTown = new URLSearchParams(window.location.search).get('town');
      if (qTown && VALID_TOWNS.has(qTown)) return qTown as Town;
      const saved = localStorage.getItem(TOWN_KEY);
      return saved && VALID_TOWNS.has(saved) ? (saved as Town) : 'Liwa';
    } catch {
      return 'Liwa';
    }
  });

  const [weatherByTown, setWeatherByTown] = useState<Record<Town, LiveTownWeather>>(() =>
    buildInitialWeatherMap()
  );

  const [activeTab, setActiveTab] = useState<TabId>(() => {
    try {
      const qTab = new URLSearchParams(window.location.search).get('tab');
      if (qTab && ['trips', 'souq', 'explore', 'guide', 'sos'].includes(qTab)) {
        return qTab as TabId;
      }
    } catch {
      // ignore
    }
    return 'explore';
  });
  const [exploreView, setExploreView] = useState<ExploreSubView>(() => {
    try {
      const qView = new URLSearchParams(window.location.search).get('view');
      if (qView && ['overview', 'weather', 'map', 'stories', 'food', 'events', 'stargazing'].includes(qView)) {
        return qView as ExploreSubView;
      }
    } catch {
      // ignore
    }
    return 'overview';
  });
  const [selectedPoiSlug, setSelectedPoiSlug] = useState<string | null>(null);
  const [selectedStoreSlug, setSelectedStoreSlug] = useState<string | null>(null);
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [guideSeedPrompt, setGuideSeedPrompt] = useState<string | null>(null);
  const [podOnly, setPodOnly] = useState(false);

  const [savedItems, setSavedItems] = useState<SavedItem[]>(() => {
    try {
      localStorage.removeItem('athar_saved_items_v1');
      localStorage.removeItem('athar_saved_items_v2');
      const raw = localStorage.getItem(SAVED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((item: SavedItem) => ({
            ...item,
            image_url: resolveImage(item.image_url),
          }));
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const [bookings, setBookings] = useState<TripBooking[]>(() => {
    try {
      const raw = localStorage.getItem(BOOKINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const refreshLiveData = useCallback(async () => {
    const fresh = await fetchAtharLiveData();
    const enrichedPois = await enrichPoisWithWikimediaPhotos(fresh.pois);
    setSupabaseBundle({ ...fresh, pois: enrichedPois });
  }, []);

  const refreshWeather = useCallback(async (targetTown?: Town) => {
    const townsToFetch: Town[] = targetTown ? [targetTown] : ['Liwa', 'Al Ain'];
    const results = await Promise.all(
      townsToFetch.map(async (t) => [t, await fetchLiveDesertWeather(t)] as const)
    );
    setWeatherByTown((prev) => {
      const next = { ...prev };
      results.forEach(([t, w]) => {
        next[t] = w;
      });
      return next;
    });
  }, []);

  // Initial sync with live Supabase + Open-Meteo for active town
  useEffect(() => {
    void refreshLiveData();
    void refreshWeather(town);
  }, [refreshLiveData]);

  // Synchronous Frame-0 Google Places & SerpApi Menu data for the active town (zero async flash, zero "Offline Cached")
  // Ticks every few minutes so open/closed status (computed in UAE time at hydration) stays current
  const clockTick = useClockTick();
  // Reports expire after a few hours, so expiry is re-checked on each clock tick
  const crowdNow = useMemo(() => Date.now(), [clockTick, localCrowd, sharedCrowd]);

  // Everyone's recent crowd reports for this town, refreshed every 2 minutes
  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      void fetchRecentCrowdReports(town, controller.signal).then((reports) => {
        if (!controller.signal.aborted) setSharedCrowd(reports);
      });
    };
    load();
    const id = window.setInterval(load, 2 * 60 * 1000);
    return () => {
      controller.abort();
      window.clearInterval(id);
    };
  }, [town]);

  const syncGoogleBundle = useMemo(
    () => getSynchronousGoogleTownBundle(town, supabaseBundle.placeMetadata),
    // clockTick: re-hydrate so open/closed is recomputed for the current UAE time
    [town, supabaseBundle.placeMetadata, clockTick]
  );

  // Stale-while-revalidate: the snapshot above shows instantly; fresh Google data replaces it when it arrives
  const liveGoogleBundle = useLiveGoogleTown(
    town,
    supabaseBundle.placeMetadata,
    syncGoogleBundle.totalCount > 0,
    clockTick
  );
  const googleBase = liveGoogleBundle ?? syncGoogleBundle;

  // All real Google Souq stores across the UAE for cross-emirate category browsing (zero AI placeholders)
  const allGoogleSnapshotStores = useMemo(
    () => getAllSnapshotGoogleStores(supabaseBundle.placeMetadata),
    [supabaseBundle.placeMetadata]
  );

  // Dynamically enrich in background ONLY when a town lacks bundled Google Places data
  useEffect(() => {
    let cancelled = false;
    const hasSyncGoogle = syncGoogleBundle.totalCount > 0;
    if (hasSyncGoogle) {
      setIsLoadingOsm(false);
      return;
    }

    setIsLoadingOsm(true);

    void fetchWikimediaTownBanner(town).then((url) => {
      if (!cancelled && url) {
        setTownBanners((prev) => ({ ...prev, [town]: url }));
      }
    });

    void fetchLiveUaeTownPlaces(town, {
      pois: supabaseBundle.pois,
      utilities: supabaseBundle.utilities,
      stores: supabaseBundle.stores,
      stays: supabaseBundle.transit.filter((r) => r.route_type === 'Stay'),
      placeMetadata: supabaseBundle.placeMetadata,
    })
      .then((res) => {
        if (cancelled) return;
        setOsmByTown((prev) => ({ ...prev, [town]: res }));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingOsm(false);
      });

    return () => {
      cancelled = true;
    };
  }, [town, supabaseBundle.syncedAt, syncGoogleBundle.totalCount]);

  // Listen to browser online/offline transitions
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void refreshLiveData();
      void refreshWeather(town);
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshLiveData, refreshWeather, town]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // ignore
    }
  }, [lang]);

  useEffect(() => {
    const isDarkMode = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDarkMode);
    document.documentElement.dataset.theme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDarkMode ? '#100B07' : '#EFE5D3');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(TOWN_KEY, town);
    } catch {
      // ignore
    }
  }, [town]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(savedItems));
    } catch {
      // ignore
    }
  }, [savedItems]);

  useEffect(() => {
    try {
      localStorage.setItem(BOOKINGS_KEY, JSON.stringify(bookings));
    } catch {
      // ignore
    }
  }, [bookings]);

  // Layer REAL Google Places (synchronous Frame-0 primary) with Supabase Provenance/Tier/PoD metadata — zero AI-slop cards!
  const dataBundle = useMemo<AtharLiveBundle>(() => {
    const activeOsm = osmByTown[town];
    const isGoogleSrc = (src?: string) =>
      src === 'google_places' || src === 'serpapi_google_maps';

    const asyncGooglePois = (activeOsm?.pois || []).filter((p) => isGoogleSrc(p.data_source));
    const asyncGoogleStores = (activeOsm?.stores || []).filter((s) => isGoogleSrc(s.data_source));
    const asyncGoogleUtils = (activeOsm?.utilities || []).filter((u) => isGoogleSrc(u.data_source));
    const asyncGoogleStays = (activeOsm?.stays || []).filter((r) => isGoogleSrc(r.data_source));

    const rawGooglePois = asyncGooglePois.length > 0 ? asyncGooglePois : googleBase.pois;
    const googleStores = asyncGoogleStores.length > 0 ? asyncGoogleStores : googleBase.stores;
    const googleUtils = asyncGoogleUtils.length > 0 ? asyncGoogleUtils : googleBase.utilities;
    const googleStays = asyncGoogleStays.length > 0 ? asyncGoogleStays : googleBase.stays;

    const otherExtraPois = (activeOsm?.pois || []).filter((p) => !isGoogleSrc(p.data_source));
    const otherExtraStores = (activeOsm?.stores || []).filter((s) => !isGoogleSrc(s.data_source));
    const otherExtraUtils = (activeOsm?.utilities || []).filter((u) => !isGoogleSrc(u.data_source));
    const otherExtraStays = (activeOsm?.stays || []).filter((r) => !isGoogleSrc(r.data_source));
    const extraItems = activeOsm?.storeItems || [];

    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const matchPlace = (
      aName: string,
      aLat: number,
      aLng: number,
      bName: string,
      bLat?: number | null,
      bLng?: number | null
    ) => {
      const na = norm(aName);
      const nb = norm(bName);
      if (na && nb && (na === nb || (na.length >= 6 && nb.length >= 6 && (na.includes(nb) || nb.includes(na))))) {
        return true;
      }
      if (bLat != null && bLng != null) {
        const dLat = (aLat - bLat) * 111;
        const dLng = (aLng - bLng) * 101;
        if (Math.hypot(dLat, dLng) < 0.16) return true;
      }
      return false;
    };

    const townSupabasePois = supabaseBundle.pois.filter((p) => p.town === town);

    // Layer Supabase curated heritage stories, 4-tier vehicle ratings, PoD specs & provenance onto matching Google POIs
    const matchedCuratedSlugs = new Set<string>();
    const googlePois = rawGooglePois.map((gp) => {
      const match = townSupabasePois.find((sp) =>
        matchPlace(gp.name_en, gp.lat, gp.lng, sp.name_en, sp.lat, sp.lng)
      );
      if (!match) return gp;
      matchedCuratedSlugs.add(match.slug);
      return {
        ...gp,
        provenance_badge: match.provenance_badge || gp.provenance_badge,
        provenance_note_en: match.provenance_note_en || gp.provenance_note_en,
        provenance_note_ar: match.provenance_note_ar || gp.provenance_note_ar,
        vehicle_tier: match.vehicle_tier || gp.vehicle_tier,
        vehicle_tier_label_en: match.vehicle_tier_label_en || gp.vehicle_tier_label_en,
        vehicle_tier_label_ar: match.vehicle_tier_label_ar || gp.vehicle_tier_label_ar,
        step_free: match.step_free || gp.step_free,
        ramp_slope: match.ramp_slope || gp.ramp_slope,
        ramp_slope_ar: match.ramp_slope_ar || gp.ramp_slope_ar,
        accessibility_notes_en: match.accessibility_notes_en || gp.accessibility_notes_en,
        accessibility_notes_ar: match.accessibility_notes_ar || gp.accessibility_notes_ar,
        is_heritage_story: match.is_heritage_story || gp.is_heritage_story,
        heritage_story_title_en: match.heritage_story_title_en || gp.heritage_story_title_en,
        heritage_story_title_ar: match.heritage_story_title_ar || gp.heritage_story_title_ar,
        heritage_story_en: match.heritage_story_en || gp.heritage_story_en,
        heritage_story_ar: match.heritage_story_ar || gp.heritage_story_ar,
        is_happening_now: match.is_happening_now || gp.is_happening_now,
        activity_title_en: match.activity_title_en || gp.activity_title_en,
        activity_title_ar: match.activity_title_ar || gp.activity_title_ar,
        activity_time_en: match.activity_time_en || gp.activity_time_en,
        activity_time_ar: match.activity_time_ar || gp.activity_time_ar,
        is_stargazing_spot: match.is_stargazing_spot || gp.is_stargazing_spot,
      };
    });

    // When Google populated the active town (all 9 UAE towns), exclude AI-illustrated fallback records for that town!
    const hasGooglePois = googlePois.length > 0;
    const hasGoogleStores = googleStores.length > 0;
    const hasGoogleUtils = googleUtils.length > 0;
    const hasGoogleStays = googleStays.length > 0;

    // Curated places with no Google listing (forts, dune trails, private farms, dark-sky sites) carry the road
    // tiers, provenance and accessibility details that Google lacks, so they stay alongside the Google places
    const unmatchedCurated = townSupabasePois.filter((p) => !matchedCuratedSlugs.has(p.slug));
    const mergedPois = (
      hasGooglePois
        ? [...googlePois, ...unmatchedCurated, ...supabaseBundle.pois.filter((p) => p.town !== town)]
        : [...supabaseBundle.pois, ...otherExtraPois]
    ).map((p) => ({
      ...p,
      crowd_status: newestReport(localCrowd.pois[p.slug], sharedCrowd[p.slug], crowdNow)?.status || p.crowd_status,
    }));

    // Souq uses ONLY real Google stores across all 9 UAE towns (current town first) when available
    const otherTownGoogleStores = allGoogleSnapshotStores.filter((s) => s.town !== town);
    const mergedStores = (
      hasGoogleStores || otherTownGoogleStores.length > 0
        ? [...googleStores, ...otherTownGoogleStores]
        : [...supabaseBundle.stores, ...otherExtraStores]
    ).map((s) => ({
      ...s,
      crowd_status: newestReport(localCrowd.stores[s.slug], sharedCrowd[s.slug], crowdNow)?.status || s.crowd_status,
    }));

    const mergedUtilities = hasGoogleUtils
      ? [...googleUtils, ...supabaseBundle.utilities.filter((u) => u.town !== town)]
      : [...supabaseBundle.utilities, ...otherExtraUtils];

    // Keep real transit schedules (Bus/Shuttle/Rail/Taxi), and show ONLY real Google stays for the active town
    const nonStayTransit = supabaseBundle.transit.filter((r) => r.route_type !== 'Stay');
    const otherTownStays = supabaseBundle.transit.filter(
      (r) => r.route_type === 'Stay' && r.town !== town
    );
    const mergedTransit = hasGoogleStays
      ? [...googleStays, ...nonStayTransit, ...otherTownStays]
      : [...supabaseBundle.transit, ...otherExtraStays];

    return {
      ...supabaseBundle,
      pois: mergedPois,
      utilities: mergedUtilities,
      stores: mergedStores,
      items: [...supabaseBundle.items, ...extraItems],
      transit: mergedTransit,
    };
  }, [supabaseBundle, osmByTown, town, localCrowd, sharedCrowd, crowdNow, googleBase, allGoogleSnapshotStores]);

  const setLang = (l: Language) => setLangState(l);
  const toggleLang = () => setLangState((prev) => (prev === 'en' ? 'ar' : 'en'));
  const setTheme = (t: ThemeMode) => setThemeState(t);
  const toggleTheme = () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  const setTown = (t: Town) => {
    setTownState(t);
    setSelectedPoiSlug(null);
    setSelectedStoreSlug(null);
    void refreshWeather(t);
  };

  const selectedPoi = useMemo(
    () => (selectedPoiSlug ? dataBundle.pois.find((p) => p.slug === selectedPoiSlug) || null : null),
    [selectedPoiSlug, dataBundle.pois]
  );

  const selectedStore = useMemo(
    () =>
      selectedStoreSlug
        ? dataBundle.stores.find((s) => s.slug === selectedStoreSlug) || null
        : null,
    [selectedStoreSlug, dataBundle.stores]
  );

  const setSelectedPoi = useCallback((p: Poi | null) => setSelectedPoiSlug(p ? p.slug : null), []);
  const setSelectedStore = useCallback(
    (s: SouqStore | null) => setSelectedStoreSlug(s ? s.slug : null),
    []
  );

  const cyclePoiCrowdStatus = useCallback(
    (slug: string) => {
      const target = dataBundle.pois.find((p) => p.slug === slug);
      if (!target) return;
      const next = nextCrowdStatus(target.crowd_status);
      setLocalCrowd(saveLocalCrowdReport('pois', slug, next));
      void submitCrowdReport(slug, target.town, next);
    },
    [dataBundle.pois]
  );

  const cycleStoreCrowdStatus = useCallback(
    (slug: string) => {
      const target = dataBundle.stores.find((s) => s.slug === slug);
      if (!target) return;
      const next = nextCrowdStatus(target.crowd_status);
      setLocalCrowd(saveLocalCrowdReport('stores', slug, next));
      void submitCrowdReport(slug, target.town, next);
    },
    [dataBundle.stores]
  );

  const isSaved = (id: string) => savedItems.some((item) => item.id === id);

  const toggleSavePoi = (poi: Poi) => {
    const kind = poi.category === 'Food' || poi.category === 'Cafe' ? 'restaurant' : 'place';
    const id = `${kind}:${poi.slug}`;
    const meta = TOWN_COORDS[poi.town];
    setSavedItems((prev) => {
      if (prev.some((item) => item.id === id)) {
        return prev.filter((item) => item.id !== id);
      }
      return [
        {
          id,
          kind,
          slug: poi.slug,
          title_en: poi.name_en,
          title_ar: poi.name_ar,
          subtitle_en: poi.short_description_en,
          subtitle_ar: poi.short_description_ar,
          location_en: `${poi.town}, ${meta?.emirate_en || 'UAE'}`,
          location_ar: `${poi.town_ar}، ${meta?.emirate_ar || 'الإمارات'}`,
          image_url: resolveImage(poi.image_url),
          whatsapp_number: poi.whatsapp_number,
          lat: poi.lat,
          lng: poi.lng,
          savedAt: Date.now(),
        },
        ...prev,
      ];
    });
  };

  const toggleSaveStore = (store: SouqStore) => {
    const id = `store:${store.slug}`;
    const meta = TOWN_COORDS[store.town];
    setSavedItems((prev) => {
      if (prev.some((item) => item.id === id)) {
        return prev.filter((item) => item.id !== id);
      }
      return [
        {
          id,
          kind: 'store',
          slug: store.slug,
          title_en: store.name_en,
          title_ar: store.name_ar,
          subtitle_en: store.description_en,
          subtitle_ar: store.description_ar,
          location_en: `${store.town}, ${meta?.emirate_en || 'UAE'}`,
          location_ar: `${store.town_ar}، ${meta?.emirate_ar || 'الإمارات'}`,
          image_url: resolveImage(store.image_url),
          whatsapp_number: store.whatsapp_number,
          lat: store.lat,
          lng: store.lng,
          savedAt: Date.now(),
        },
        ...prev,
      ];
    });
  };

  const removeSavedItem = (id: string) => {
    setSavedItems((prev) => prev.filter((item) => item.id !== id));
  };

  const clearAllSavedItems = () => {
    setSavedItems([]);
    try {
      localStorage.removeItem(SAVED_KEY);
      localStorage.removeItem('athar_saved_items_v2');
      localStorage.removeItem('athar_saved_items_v1');
    } catch {
      // ignore
    }
  };

  const askAthar = (prompt: string) => {
    setSelectedPoiSlug(null);
    setSelectedStoreSlug(null);
    setGuideSeedPrompt(prompt);
    setActiveTab('guide');
  };

  const clearGuideSeedPrompt = () => setGuideSeedPrompt(null);

  const addBooking = (booking: TripBooking) => {
    setBookings((prev) => [booking, ...prev]);
  };

  const osmLoadedCount = osmByTown[town]?.osmElementCount || googleBase.totalCount;
  const googleLoadedCount = Math.max(
    osmByTown[town]?.googleLoadedCount || 0,
    googleBase.totalCount
  );
  const googleProvider = osmByTown[town]?.googleProvider || googleBase.provider || null;
  const googleDataFetchedAt =
    osmByTown[town]?.googleDataFetchedAt ?? googleBase.dataFetchedAt ?? null;
  const googleDataIsBundled =
    osmByTown[town]?.googleIsBundledSnapshot ?? googleBase.isBundledSnapshot ?? false;
  const googleHeroPhoto = useMemo(() => getGoogleTownHeroPhoto(town), [town]);
  const townBannerUrl = googleHeroPhoto || townBanners[town] || null;

  const value = useMemo<AppContextValue>(
    () => ({
      lang,
      setLang,
      toggleLang,
      isRtl: lang === 'ar',
      theme,
      setTheme,
      toggleTheme,
      isDark: theme === 'dark',
      town,
      setTown,
      activeTab,
      setActiveTab,
      exploreView,
      setExploreView,
      selectedPoi,
      setSelectedPoi,
      selectedStore,
      setSelectedStore,
      savedDrawerOpen,
      setSavedDrawerOpen,
      savedItems,
      isSaved,
      toggleSavePoi,
      toggleSaveStore,
      removeSavedItem,
      clearAllSavedItems,
      guideSeedPrompt,
      askAthar,
      clearGuideSeedPrompt,
      bookings,
      addBooking,
      podOnly,
      setPodOnly,
      dataBundle,
      pois: dataBundle.pois,
      utilities: dataBundle.utilities,
      stores: dataBundle.stores,
      souqItems: dataBundle.items,
      transitRoutes: dataBundle.transit,
      dataSource: dataBundle.source,
      isLoadingOsm,
      osmLoadedCount,
      googleLoadedCount,
      googleProvider,
      googleDataFetchedAt,
      googleDataIsBundled,
      townBannerUrl,
      isOnline,
      refreshLiveData,
      cyclePoiCrowdStatus,
      cycleStoreCrowdStatus,
      weather: weatherByTown[town],
      refreshWeather,
    }),
    [
      lang,
      theme,
      town,
      activeTab,
      exploreView,
      selectedPoi,
      setSelectedPoi,
      selectedStore,
      setSelectedStore,
      savedDrawerOpen,
      savedItems,
      guideSeedPrompt,
      bookings,
      podOnly,
      dataBundle,
      isLoadingOsm,
      osmLoadedCount,
      googleLoadedCount,
      googleProvider,
      googleDataFetchedAt,
      googleDataIsBundled,
      townBannerUrl,
      isOnline,
      refreshLiveData,
      cyclePoiCrowdStatus,
      cycleStoreCrowdStatus,
      weatherByTown,
      refreshWeather,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
