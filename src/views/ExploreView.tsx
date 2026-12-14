import React, { useEffect, useMemo, useState } from 'react';
import {
  Accessibility,
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarCheck,
  ChevronRight,
  Clock,
  Cloud,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  Eye,
  Heart,
  Landmark,
  Map as MapIcon,
  MapPin,
  Mic,
  Moon,
  Navigation,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Square,
  Star,
  Sun,
  Sunrise,
  Sunset,
  Utensils,
  Wind,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { googleMapsDirectionsUrl, haversineKm, TOWN_COORDS } from '../data/dataset';
import { IMAGES } from '../data/images';
import { useVoiceInput } from '../hooks/useVoiceInput';
import { getCopy } from '../i18n/translations';
import { isFreshFetch, savedDateLabel } from '../lib/freshness';
import { formatDistance } from '../lib/distance';
import { compareWhatsAppFirst } from '../lib/whatsapp';
import { computeSafeExitCountdown, formatUaeGstTime } from '../services/weatherService';
import { AtharBrandHeader } from '../components/AtharBrandHeader';
import {
  CrowdPill,
  DataSourcePill,
  WhatsAppPill,
  OpenStatusPill,
  PodPill,
  ProvenancePill,
  VehicleTierPill,
} from '../components/Badges';
import { ExploreMap } from '../components/ExploreMap';
import type { CrowdStatus } from '../types/athar';

/** Isolated UAE GST clock pill — updates every 30s so ExploreView never re-renders or flickers. */
const UaeClockPill: React.FC<{ lang: 'en' | 'ar' }> = React.memo(({ lang }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);
  const timeText = useMemo(() => formatUaeGstTime(nowMs, lang), [nowMs, lang]);
  return (
    <div
      id="uae-gst-clock"
      className="rounded-full px-2.5 py-1 text-[10px] font-bold text-[#3B301D] bg-[#FCF8EF]/95 border border-white/85 shadow-sm inline-flex items-center gap-1 tabular-nums whitespace-nowrap shrink-0"
    >
      <Clock className="w-3 h-3 text-[#9B6E22] shrink-0" />
      <span>{timeText} GST</span>
    </div>
  );
});

/** Isolated Pre-Sunset Safe-Exit countdown tile — 1s tick stays strictly inside this leaf node. */
const SafeExitCountdownTile: React.FC<{
  sunsetIso: string;
  nextSunsetIso: string | null;
  lang: 'en' | 'ar';
  defaultTitle: string;
}> = React.memo(({ sunsetIso, nextSunsetIso, lang, defaultTitle }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const safeExit = useMemo(
    () => computeSafeExitCountdown(sunsetIso, nextSunsetIso, nowMs),
    [sunsetIso, nextSunsetIso, nowMs]
  );

  const headline =
    safeExit.status === 'exit_now'
      ? lang === 'ar'
        ? 'غادر الرمال الآن!'
        : 'Exit Soft Sand Now'
      : safeExit.status === 'after_sunset'
        ? lang === 'ar'
          ? 'بعد الغروب · طرق مرصوفة فقط'
          : 'After Sunset · Paved Only'
        : defaultTitle;

  return (
    <div
      id="safe-exit-countdown-card"
      className={`rounded-[15px] border px-3 py-2 flex items-center gap-2 ${
        safeExit.status === 'exit_now'
          ? 'bg-[#FBE2DA]/95 border-[#D8795B] text-[#7E2813]'
          : 'bg-[#F8E7D2]/90 border-[#E2BE8D] text-[#5C3A14]'
      }`}
    >
      <Sunset className="w-4 h-4 text-[#C45E2C] shrink-0" />
      <div className="min-w-0">
        <div className="text-[9.5px] font-semibold text-[#8A5422] truncate">{headline}</div>
        <div className="text-xs font-extrabold tabular-nums truncate">{safeExit.formatted}</div>
        <div className="text-[9.5px] opacity-80 truncate">
          {lang === 'ar' ? `الغروب ${safeExit.sunsetLabel}` : `Sunset ${safeExit.sunsetLabel}`}
        </div>
      </div>
    </div>
  );
});

export const ExploreView: React.FC = () => {
  const {
    lang,
    isRtl,
    town,
    exploreView,
    setExploreView,
    setActiveTab,
    setSelectedPoi,
    isSaved,
    toggleSavePoi,
    askAthar,
    podOnly,
    setPodOnly,
    pois,
    weather,
    dataSource,
    isLoadingOsm,
    osmLoadedCount,
    googleLoadedCount,
    googleDataFetchedAt,
    googleDataIsBundled,
    townBannerUrl,
    cyclePoiCrowdStatus,
  } = useApp();
  const copy = getCopy(lang);
  const origin = TOWN_COORDS[town];

  const [searchQuery, setSearchQuery] = useState('');
  const [crowdFilter, setCrowdFilter] = useState<CrowdStatus | 'all'>('all');
  const [showAllNearby, setShowAllNearby] = useState(false);
  const [storyIdx, setStoryIdx] = useState(0);
  const [expandedStory, setExpandedStory] = useState(false);

  const exploreVoice = useVoiceInput({
    lang,
    onTranscript: (text) => setSearchQuery(text),
    onFinalTranscript: (text) => {
      if (text.trim()) {
        setSearchQuery(text.trim());
        askAthar(text.trim());
      }
    },
  });

  const townLabel = lang === 'ar' ? origin.label_ar : origin.label_en;
  const fallbackHeroImage =
    town === 'Liwa'
      ? IMAGES.dunes
      : town === 'Dubai' || town === 'Abu Dhabi'
        ? IMAGES.resort
        : town === 'Sharjah'
          ? IMAGES.palace
          : IMAGES.fort;
  const heroImage = townBannerUrl || fallbackHeroImage;

  const townPois = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pois
      .filter((p) => {
        if (p.town !== town) return false;
        if (podOnly && !p.step_free) return false;
        if (crowdFilter !== 'all' && p.crowd_status !== crowdFilter) return false;
        if (!q) return true;
        return (
          p.name_en.toLowerCase().includes(q) ||
          p.name_ar.includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.short_description_en.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Places you can message on WhatsApp first, then Google listings, then closest distance
        const wa = compareWhatsAppFirst(a, b);
        if (wa !== 0) return wa;
        const aGoogle = a.data_source === 'google_places' || a.data_source === 'serpapi_google_maps' ? 1 : 0;
        const bGoogle = b.data_source === 'google_places' || b.data_source === 'serpapi_google_maps' ? 1 : 0;
        if (aGoogle !== bGoogle) return bGoogle - aGoogle;
        return (
          haversineKm(origin.lat, origin.lng, a.lat, a.lng) -
          haversineKm(origin.lat, origin.lng, b.lat, b.lng)
        );
      });
  }, [pois, town, podOnly, crowdFilter, searchQuery, origin.lat, origin.lng]);

  // How many of this town's places have each crowd report, so empty filters are visible before tapping
  const crowdCounts = useMemo(() => {
    const counts: Record<'Quiet' | 'Moderate' | 'Busy', number> = { Quiet: 0, Moderate: 0, Busy: 0 };
    for (const p of pois) {
      if (p.town !== town || (podOnly && !p.step_free)) continue;
      if (p.crowd_status === 'Quiet' || p.crowd_status === 'Moderate' || p.crowd_status === 'Busy') {
        counts[p.crowd_status] += 1;
      }
    }
    return counts;
  }, [pois, town, podOnly]);

  const heritageStories = useMemo(() => {
    const local = pois.filter(
      (p) =>
        p.town === town &&
        (p.is_heritage_story || ['Fort', 'Museum', 'Heritage', 'Oasis', 'Viewpoint'].includes(p.category))
    );
    if (local.length > 0) return local;
    return pois.filter((p) => p.town === town).slice(0, 6);
  }, [pois, town]);

  const foodSpots = useMemo(() => {
    const townFood = pois.filter((p) => p.town === town && (p.category === 'Food' || p.category === 'Cafe'));
    const base =
      townFood.length > 0
        ? townFood
        : pois.filter((p) => p.category === 'Food' || p.category === 'Cafe');
    return [...base].sort((a, b) => {
      const wa = compareWhatsAppFirst(a, b);
      if (wa !== 0) return wa;
      const aMenu = a.menu_photos?.length || 0;
      const bMenu = b.menu_photos?.length || 0;
      if (aMenu > 0 !== bMenu > 0) return bMenu - aMenu;
      return (b.review_count || 0) - (a.review_count || 0);
    });
  }, [pois, town]);

  const happeningNow = useMemo(() => {
    const localActive = pois.filter((p) => p.town === town && (p.is_happening_now || p.open_now === true));
    if (localActive.length > 0) return localActive.slice(0, 12);
    const localAny = pois.filter((p) => p.town === town);
    return localAny.slice(0, 10);
  }, [pois, town]);

  const quickActions: {
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    onClick: () => void;
  }[] = [
    {
      id: 'overview',
      label: lang === 'ar' ? 'اليوم' : 'Today',
      icon: Sun,
      active: exploreView === 'overview',
      onClick: () => setExploreView('overview'),
    },
    {
      id: 'places',
      label: copy.categories.places,
      icon: MapPin,
      active: exploreView === 'places',
      onClick: () => setExploreView('places'),
    },
    {
      id: 'map',
      label: copy.categories.map,
      icon: MapIcon,
      active: exploreView === 'map',
      onClick: () => setExploreView('map'),
    },
    {
      id: 'heritage',
      label: copy.categories.heritage,
      icon: Landmark,
      active: exploreView === 'heritage',
      onClick: () => {
        setStoryIdx(0);
        setExpandedStory(false);
        setExploreView('heritage');
      },
    },
    {
      id: 'food',
      label: copy.categories.food,
      icon: Utensils,
      active: exploreView === 'food',
      onClick: () => setExploreView('food'),
    },
    {
      id: 'live',
      label: copy.categories.live,
      icon: Calendar,
      active: exploreView === 'live',
      onClick: () => setExploreView('live'),
    },
    {
      id: 'safety',
      label: copy.categories.safety,
      icon: ShieldCheck,
      active: false,
      onClick: () => setActiveTab('sos'),
    },
    {
      id: 'shopping',
      label: copy.categories.shopping,
      icon: ShoppingBag,
      active: false,
      onClick: () => setActiveTab('souq'),
    },
    {
      id: 'bookings',
      label: copy.categories.bookings,
      icon: CalendarCheck,
      active: false,
      onClick: () => setActiveTab('trips'),
    },
  ];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      askAthar(searchQuery.trim());
    }
  };

  const currentStory = heritageStories[storyIdx % Math.max(1, heritageStories.length)];

  return (
    <div className="pb-28 explore-spice">
      {/* Town hero: the town's own photo under a Dune-style dusk wash, the one bold element of the page */}
      <section className="explore-hero relative isolate overflow-hidden">
        <img
          src={heroImage}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 -z-20 h-full w-full object-cover"
        />
        <div aria-hidden="true" className="explore-hero-dusk absolute inset-0 -z-10" />
        <AtharBrandHeader subtitleMode="tagline" onPhoto />
        <div className="px-5 pt-5 pb-16 text-center">
          <h1
            className={`text-spice-glow athar-on-photo-text leading-[0.92] ${
              lang === 'ar' ? 'font-arabic text-[46px] font-bold' : 'font-display text-[60px] font-semibold'
            }`}
          >
            {townLabel}
          </h1>
          <p className="mt-2 text-[12.5px] font-semibold text-spice-glow/90 athar-on-photo-text">
            {lang === 'ar' ? origin.emirate_ar : origin.emirate_en}
            {Number.isFinite(weather.tempC) && (
              <span className="ms-2 inline-flex items-center rounded-full bg-spice-umber/35 px-2 py-0.5 tabular-nums backdrop-blur-sm">
                {weather.tempC}°
                {!weather.isLive && <span className="ms-1 opacity-75">{lang === 'ar' ? 'تقديري' : 'est.'}</span>}
              </span>
            )}
          </p>
        </div>
      </section>

      <div className="px-4 space-y-3.5 relative z-10 -mt-10">
        {/* Search Input Bar matching Pages 4 & 5 with live Microphone Voicebox */}
        <form onSubmit={handleSearchSubmit} className="relative space-y-2">
          <div className="glass-tile rounded-full px-3.5 py-2.5 flex items-center gap-2.5">
            <Search className="w-4 h-4 text-[#7B694D] shrink-0" />
            <input
              id="explore-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                exploreVoice.isListening
                  ? lang === 'ar'
                    ? 'جارٍ الاستماع عبر الميكروفون...'
                    : 'Listening via microphone...'
                  : copy.explore.searchPlaceholder
              }
              className="w-full bg-transparent text-[13px] text-[#352B1D] placeholder:text-[#86765C] focus:outline-none"
            />
            <button
              id="explore-voice-btn"
              type="button"
              onClick={() => void exploreVoice.toggleListening()}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition shrink-0 ${
                exploreVoice.isListening
                  ? 'gold-pill voice-listening-ring text-[#352A18]'
                  : 'text-[#7B694D] hover:text-[#352B1D]'
              }`}
              aria-label={exploreVoice.isListening ? 'Stop voice search' : 'Start microphone voice search'}
              aria-pressed={exploreVoice.isListening}
            >
              {exploreVoice.isListening ? (
                <Square className="w-3 h-3 fill-current" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
          </div>

          {exploreVoice.isListening && (
            <div className="glass-card-highlight rounded-[18px] px-3 py-2 flex items-center gap-2.5 athar-fade-up">
              <div className="flex items-end gap-0.5 h-5 shrink-0">
                {exploreVoice.levels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className="w-1 rounded-full bg-gradient-to-t from-[#B87D1D] to-[#E6B148] transition-all duration-75"
                    style={{ height: `${Math.round(lvl * 18)}px` }}
                  />
                ))}
              </div>
              <span className="flex-1 text-[11.5px] font-semibold text-[#3B2E1A] truncate">
                {exploreVoice.interimTranscript ||
                  (lang === 'ar' ? `تحدث للبحث في ${townLabel}...` : `Speak to search ${town}...`)}
              </span>
              <button
                type="button"
                onClick={exploreVoice.stopListening}
                className="text-[10.5px] font-bold text-[#9C3A1D]"
              >
                {lang === 'ar' ? 'إيقاف' : 'Stop'}
              </button>
            </div>
          )}

          {exploreVoice.error && !exploreVoice.isListening && (
            <div className="glass-tile rounded-[14px] px-3 py-1.5 flex items-center gap-2 text-[11px] text-[#6E4418]">
              <span className="flex-1">{exploreVoice.error}</span>
              <button
                type="button"
                onClick={exploreVoice.clearError}
                className="p-0.5"
                aria-label="Dismiss"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </form>

        {/* 2-Row Frosted Glass Category Grid (Page 8 style — zero right-edge cutoff!) */}
        <div className="glass-panel rounded-[22px] p-2 space-y-1.5">
          <div className="grid grid-cols-5 gap-1">
            {quickActions.slice(0, 5).map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.id}
                  id={`explore-cat-${act.id}`}
                  type="button"
                  onClick={act.onClick}
                  className={`flex flex-col items-center justify-center gap-1 rounded-[15px] py-2 px-1 transition-all ${
                    act.active
                      ? 'gold-pill scale-[1.02]'
                      : 'glass-tile text-[#483B27] hover:bg-white/80'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] stroke-[1.8]" />
                  <span
                    className={`text-[10px] text-center leading-tight truncate w-full ${
                      act.active ? 'font-bold text-[#322614]' : 'font-semibold text-[#5A4C36]'
                    }`}
                  >
                    {act.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {quickActions.slice(5).map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.id}
                  id={`explore-cat-${act.id}`}
                  type="button"
                  onClick={act.onClick}
                  className={`flex flex-col items-center justify-center gap-1 rounded-[15px] py-2 px-1 transition-all ${
                    act.active
                      ? 'gold-pill scale-[1.02]'
                      : 'glass-tile text-[#483B27] hover:bg-white/80'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] stroke-[1.8]" />
                  <span
                    className={`text-[10px] text-center leading-tight truncate w-full ${
                      act.active ? 'font-bold text-[#322614]' : 'font-semibold text-[#5A4C36]'
                    }`}
                  >
                    {act.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ================================================================ */}
        {/* SUB-VIEW 1: OVERVIEW (Page 4 Weather + Page 7 Map + Page 5 List) */}
        {/* ================================================================ */}
        {exploreView === 'overview' && (
          <div className="space-y-4 athar-fade-up">
            {/* Hero Town Scenic Banner + Frosted Live Open-Meteo Weather Panel (Page 4) */}
            <section className="relative rounded-[28px] overflow-hidden shadow-glass border border-white/75">
              {/* Spice band holding data status; the town photo now lives in the hero above, so it isn't repeated */}
              <div className="relative h-16 explore-card-band">

                {/* Crisp, non-flickering Live Sync Status + isolated UAE GST Clock Pill (top-start) */}
                <div className="absolute top-3 start-3 flex items-center gap-1.5 z-10">
                  <div className="rounded-full px-2.5 py-1 text-[10px] font-bold text-[#3B301D] bg-[#FCF8EF]/95 border border-white/85 shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        (googleLoadedCount > 0 && (!googleDataIsBundled && isFreshFetch(googleDataFetchedAt))) || dataSource === 'supabase'
                          ? 'bg-[#4E8A35]'
                          : isLoadingOsm
                            ? 'bg-[#D69628]'
                            : 'bg-[#D69628]'
                      }`}
                    />
                    <span>
                      {googleLoadedCount > 0
                        ? (!googleDataIsBundled && isFreshFetch(googleDataFetchedAt))
                          ? lang === 'ar'
                            ? `مباشر · Google (${googleLoadedCount})`
                            : `Live · Google (${googleLoadedCount})`
                          : lang === 'ar'
                            ? `محفوظ ${savedDateLabel(googleDataFetchedAt, lang) ?? ''} · Google (${googleLoadedCount})`
                            : `Saved ${savedDateLabel(googleDataFetchedAt, lang) ?? ''} · Google (${googleLoadedCount})`
                        : isLoadingOsm
                          ? lang === 'ar'
                            ? 'جارٍ مزامنة البيانات...'
                            : 'Syncing UAE Live...'
                          : osmLoadedCount > 0
                            ? lang === 'ar'
                              ? 'مباشر · الإمارات'
                              : 'Live · UAE Telemetry'
                            : dataSource === 'supabase'
                              ? lang === 'ar'
                                ? 'مباشر · Supabase'
                                : 'Live · Supabase'
                              : lang === 'ar'
                                ? 'محفوظ محلياً'
                                : 'Offline Cached'}
                    </span>
                  </div>
                  <UaeClockPill lang={lang} />
                </div>

              </div>

              {/* Overlapping Frosted Glass Weather Sheet (Page 4) */}
              <div className="-mt-4 relative z-10 glass-panel rounded-t-[28px] p-4">
                <div className="w-10 h-1 rounded-full bg-[#8D7D63]/35 mx-auto mb-3" />

                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="text-[20px] font-bold text-[#322717]">
                        {copy.explore.todayIn} {townLabel}
                      </h2>
                      {weather.isLive ? (
                        <span className="rounded-full bg-[#EDF3E4] border border-[#C3D2A5] px-2 py-0.5 text-[9.5px] font-bold text-[#3C5022]">
                          {lang === 'ar' ? 'مباشر' : 'Open-Meteo'}
                        </span>
                      ) : (
                        // Shown whenever live weather could not be fetched: the numbers below are typical values or an older reading
                        <span className="rounded-full bg-[#F3EEE4] border border-[#CFC3AA] px-2 py-0.5 text-[9.5px] font-bold text-[#5E513C]">
                          {lang === 'ar' ? 'تقديري · غير مباشر' : 'Estimated · not live'}
                        </span>
                      )}
                    </div>
                    <div className="text-[52px] font-bold leading-none text-[#3A4021] mt-1 tracking-tight">
                      {weather.tempC}°
                    </div>
                    <p className="text-xs text-[#6E604A] font-medium mt-1">
                      {copy.explore.feelsLike} {weather.feelsLikeC}° ·{' '}
                      {lang === 'ar' ? weather.condition_ar : weather.condition_en}
                    </p>
                  </div>

                  {/* Exact Page 4 3D Sunlit Sphere with soft golden halo */}
                  <div className="relative w-[74px] h-[74px] mt-0.5 flex items-center justify-center">
                    <div className="absolute inset-0 rounded-full bg-[#F7CA56]/55 blur-xl sun-aura-pulse" />
                    <div
                      className="relative w-16 h-16 rounded-full border border-[#FFF8D8]/75"
                      style={{
                        background:
                          'radial-gradient(circle at 34% 28%, #FFF9D8 0%, #FCE08B 38%, #F4BA46 76%, #E59824 100%)',
                        boxShadow: '0 8px 28px rgba(236, 174, 48, 0.55), inset 0 2px 6px rgba(255,255,255,0.8)',
                      }}
                    />
                  </div>
                </div>

                {/* Live Dust / Wind Alert Banner when desert gusts/dust detected */}
                {(weather.dustAlert_en || weather.dustAlert_ar) && (
                  <div
                    id="weather-dust-alert"
                    className="mt-3 rounded-[16px] bg-[#FBF0D9]/90 border border-[#DFB262] px-3 py-2 flex items-start gap-2 text-[11px] font-semibold text-[#7A4B0C]"
                  >
                    <AlertTriangle className="w-4 h-4 text-[#C67B14] shrink-0 mt-0.5" />
                    <span className="leading-snug">
                      {lang === 'ar' ? weather.dustAlert_ar : weather.dustAlert_en}
                    </span>
                  </div>
                )}

                {/* Live UAE Air Quality, Desert Dust & Sunrise/Sunset Strip */}
                <div
                  id="uae-air-quality-strip"
                  className="mt-3 grid grid-cols-2 gap-2"
                >
                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#4B7528] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[10px] text-[#72634C] truncate">
                        {lang === 'ar' ? 'جودة الهواء والغبار' : 'UAE Air & Desert Dust'}
                      </div>
                      <div className="text-xs font-bold text-[#322717] truncate">
                        AQI {weather.usAqi} ({lang === 'ar' ? weather.aqiLabel_ar : weather.aqiLabel_en})
                      </div>
                      <div className="text-[9.5px] text-[#6B5B44] truncate">
                        {lang === 'ar'
                          ? `غبار ${weather.dustUgm3} مكغ/م³ · PM10: ${weather.pm10}`
                          : `Dust ${weather.dustUgm3} μg/m³ · PM10 ${weather.pm10}`}
                      </div>
                    </div>
                  </div>

                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2">
                    <Sunrise className="w-4 h-4 text-[#C48224] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[10px] text-[#72634C] truncate">
                        {lang === 'ar' ? 'الشروق والغروب' : 'Sunrise & Sunset'}
                      </div>
                      <div className="text-xs font-bold text-[#322717] truncate tabular-nums">
                        {weather.sunriseTime} · {computeSafeExitCountdown(weather.sunsetIso, weather.nextSunsetIso, Date.now()).sunsetLabel}
                      </div>
                      <div className="text-[9.5px] text-[#6B5B44] truncate">
                        {lang === 'ar'
                          ? `هبّات الرياح ${weather.windGustsKmh} كم/س`
                          : `Gusts ${weather.windGustsKmh} km/h`}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2x3 Weather Metric Glass Tiles (Page 4) */}
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5">
                    <Cloud className="w-4 h-4 text-[#6C5E44]" />
                    <div>
                      <div className="text-[10.5px] text-[#72634C]">{copy.explore.skyCover}</div>
                      <div className="text-sm font-bold text-[#322717]">{weather.skyCoverPct}%</div>
                    </div>
                  </div>
                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5">
                    <CloudRain className="w-4 h-4 text-[#6C5E44]" />
                    <div>
                      <div className="text-[10.5px] text-[#72634C]">{copy.explore.rainChance}</div>
                      <div className="text-sm font-bold text-[#322717]">{weather.rainChancePct}%</div>
                    </div>
                  </div>
                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5">
                    <Eye className="w-4 h-4 text-[#6C5E44]" />
                    <div>
                      <div className="text-[10.5px] text-[#72634C]">{copy.explore.visibility}</div>
                      <div className="text-sm font-bold text-[#322717]">{weather.visibilityKm} km</div>
                    </div>
                  </div>
                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5">
                    <Droplets className="w-4 h-4 text-[#6C5E44]" />
                    <div>
                      <div className="text-[10.5px] text-[#72634C]">{copy.explore.humidity}</div>
                      <div className="text-sm font-bold text-[#322717]">{weather.humidityPct}%</div>
                    </div>
                  </div>
                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5">
                    <Sun className="w-4 h-4 text-[#6C5E44]" />
                    <div>
                      <div className="text-[10.5px] text-[#72634C]">{copy.explore.uvIndex}</div>
                      <div className="text-sm font-bold text-[#322717]">
                        {weather.uvIndex} ({lang === 'ar' ? weather.uvLabel_ar : weather.uvLabel_en})
                      </div>
                    </div>
                  </div>
                  <div className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5">
                    <Wind className="w-4 h-4 text-[#6C5E44]" />
                    <div>
                      <div className="text-[10.5px] text-[#72634C]">{copy.explore.wind}</div>
                      <div className="text-sm font-bold text-[#322717]">{weather.windKmh} km/h</div>
                    </div>
                  </div>
                </div>

                {/* Hourly Weather Strip (Page 4) */}
                <div className="glass-tile rounded-[18px] p-1.5 mt-3 grid grid-cols-6 gap-1">
                  {weather.hourly.map((h, idx) => (
                    <div
                      key={`${h.label_en}-${idx}`}
                      className={`rounded-[14px] py-2 flex flex-col items-center gap-1 ${
                        idx === 0
                          ? 'bg-gradient-to-b from-[#FCF1CE]/90 via-[#F5DA92]/75 to-[#ECC568]/65 border border-white/80 shadow-[0_4px_12px_rgba(222,174,64,0.28)]'
                          : ''
                      }`}
                    >
                      <span className="text-[10px] font-semibold text-[#5B4D37]">
                        {lang === 'ar' ? h.label_ar : h.label_en}
                      </span>
                      {h.icon === 'sun' && <Sun className="w-4 h-4 text-[#D69628]" />}
                      {h.icon === 'partly' && <CloudSun className="w-4 h-4 text-[#B78430]" />}
                      {h.icon === 'moon' && <Moon className="w-4 h-4 text-[#6F624D]" />}
                      <span className="text-xs font-bold text-[#322717]">{h.tempC}°</span>
                    </div>
                  ))}
                </div>

                {/* Best time outdoors + Live Dark-Sky Stargazing & Ticking Pre-Sunset Safe-Exit Countdown */}
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#473A26]">
                    <Calendar className="w-3.5 h-3.5 text-[#8A6728]" />
                    <span>{lang === 'ar' ? weather.bestOutdoors_ar : weather.bestOutdoors_en}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div
                      id="stargazing-score-card"
                      className="rounded-[15px] bg-[#2D2A3E]/90 text-[#F8EED8] px-3 py-2 flex items-center gap-2"
                    >
                      <Sparkles className="w-4 h-4 text-[#F3C86A] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[9.5px] uppercase tracking-wider text-[#D9C7A3] truncate">
                          {copy.explore.stargazingIndex}
                        </div>
                        <div className="text-xs font-bold truncate">
                          {weather.stargazingScore}/10 · Bortle {weather.bortleClass}
                        </div>
                        <div className="text-[9.5px] text-[#D9C7A3] truncate">
                          {lang === 'ar' ? weather.stargazingLabel_ar : weather.stargazingLabel_en}
                        </div>
                      </div>
                    </div>

                    <SafeExitCountdownTile
                      sunsetIso={weather.sunsetIso}
                      nextSunsetIso={weather.nextSunsetIso}
                      lang={lang}
                      defaultTitle={copy.explore.safeExitTitle}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Interactive MapLibre Section right inside Explore (Page 7) */}
            <section className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-[18px] font-bold text-[#322717] flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-[#A97822]" />
                  <span>{copy.explore.exploreMapTitle}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setExploreView('map')}
                  className="text-xs font-semibold text-[#7A5B26] inline-flex items-center gap-0.5"
                >
                  <span>{copy.explore.seeAll}</span>
                  <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              </div>
              <ExploreMap heightClass="h-[295px]" />
            </section>

            {/* Discover Nearby Horizontal Cards (Page 7) with Live Provenance & Interactive Crowd Pills */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-[19px] font-bold text-[#322717]">{copy.explore.discoverNearby}</h2>
                <button
                  type="button"
                  onClick={() => setExploreView('places')}
                  className="text-xs font-semibold text-[#6F5834] inline-flex items-center gap-0.5"
                >
                  <span>{copy.explore.seeAll}</span>
                  <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              </div>

              <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                {townPois.slice(0, 6).map((poi) => {
                  const kind = poi.category === 'Food' || poi.category === 'Cafe' ? 'restaurant' : 'place';
                  const saved = isSaved(`${kind}:${poi.slug}`);
                  const dist = haversineKm(origin.lat, origin.lng, poi.lat, poi.lng);
                  return (
                    <div
                      key={poi.slug}
                      onClick={() => setSelectedPoi(poi)}
                      className="shrink-0 w-[216px] glass-panel rounded-[22px] overflow-hidden cursor-pointer transition active:scale-[0.98]"
                    >
                      <div className="relative h-28">
                        <img
                          src={poi.image_url}
                          alt={lang === 'ar' ? poi.name_ar : poi.name_en}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src =
                              poi.category === 'Food' || poi.category === 'Cafe' ? IMAGES.courtyard : IMAGES.fort;
                          }}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSavePoi(poi);
                          }}
                          className="absolute top-2 end-2 w-7 h-7 rounded-full bg-white/80 backdrop-blur flex items-center justify-center"
                          aria-label="Save place"
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${
                              saved ? 'fill-[#D4972F] text-[#D4972F]' : 'text-[#4B3F2B]'
                            }`}
                          />
                        </button>
                        <div className="absolute bottom-2 start-2">
                          <VehicleTierPill tier={poi.vehicle_tier} lang={lang} />
                        </div>
                      </div>
                      <div className="p-2.5 space-y-1.5">
                        <h3 className="font-bold text-[13.5px] text-[#312616] truncate">
                          {lang === 'ar' ? poi.name_ar : poi.name_en}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1">
                          <DataSourcePill source={poi.data_source} lang={lang} fetchedAt={poi.fetched_at} bundled={poi.from_bundled_snapshot} />
                        {poi.whatsapp_number && <WhatsAppPill lang={lang} />}
                          <ProvenancePill badge={poi.provenance_badge} lang={lang} />
                          <CrowdPill
                            status={poi.crowd_status}
                            lang={lang}
                            onToggle={() => cyclePoiCrowdStatus(poi.slug)}
                          />
                        </div>
                        <div className="flex items-center justify-between pt-0.5 text-[11px] font-semibold text-[#5C4D36]">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#9B6F26]" />
                            {formatDistance(dist, lang)}
                          </span>
                          {poi.step_free && <Accessibility className="w-3.5 h-3.5 text-[#1D6A87]" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* ================================================================ */}
        {/* SUB-VIEW 2: PLACES — DISCOVER NEARBY LIST (Page 5)               */}
        {/* ================================================================ */}
        {exploreView === 'places' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-[22px] font-bold text-[#322717]">{copy.explore.discoverNearby}</h1>
              <button
                type="button"
                onClick={() => setPodOnly((p) => !p)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold inline-flex items-center gap-1 transition ${
                  podOnly ? 'bg-[#1D6A87] text-white' : 'glass-tile text-[#4C3F2C]'
                }`}
              >
                <Accessibility className="w-3.5 h-3.5" />
                <span>{podOnly ? copy.explore.podFilterActive : copy.explore.podFilter}</span>
              </button>
            </div>

            {/* Interactive Crowd Filter Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(['all', 'Quiet', 'Moderate', 'Busy'] as const).map((status) => {
                const count = status === 'all' ? null : crowdCounts[status];
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setCrowdFilter(status)}
                    aria-pressed={crowdFilter === status}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      crowdFilter === status ? 'gold-pill font-bold' : 'glass-tile text-[#4D3F2A]'
                    } ${count === 0 ? 'opacity-60' : ''}`}
                  >
                    {status === 'all' ? copy.explore.allCrowdLevels : copy.badges[status]}
                    {count !== null && <span className="tabular-nums"> · {count}</span>}
                  </button>
                );
              })}
            </div>

            {townPois.length === 0 && (
              // Most Google places have no crowd report yet, so a crowd filter can legitimately match nothing
              <div className="glass-panel rounded-[22px] p-4 text-center">
                <p className="text-[13px] font-semibold text-[#3F3220]">
                  {crowdFilter !== 'all' ? copy.explore.noCrowdMatches : copy.explore.noPlacesMatch}
                </p>
                {crowdFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCrowdFilter('all')}
                    className="mt-2.5 gold-pill rounded-full px-3.5 py-1.5 text-[12px] font-bold"
                  >
                    {copy.explore.showAllPlaces}
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              {(showAllNearby ? townPois : townPois.slice(0, 6)).map((poi, idx) => {
                const dist = haversineKm(origin.lat, origin.lng, poi.lat, poi.lng);
                return (
                  <div
                    key={poi.slug}
                    onClick={() => setSelectedPoi(poi)}
                    className={`w-full text-start rounded-[22px] p-2.5 flex items-center gap-3 cursor-pointer transition active:scale-[0.99] ${
                      idx === 1 ? 'glass-card-highlight' : 'glass-panel'
                    }`}
                  >
                    <div className="flex-1 min-w-0 ps-1">
                      <h3 className="font-bold text-[15px] text-[#312615] leading-snug truncate">
                        {lang === 'ar' ? poi.name_ar : poi.name_en}
                      </h3>
                      <p className="text-[11.5px] text-[#64553F] line-clamp-2 mt-0.5 leading-snug">
                        {lang === 'ar' ? poi.short_description_ar : poi.short_description_en}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#5A4B35]">
                          <MapPin className="w-3 h-3 text-[#9B6E24]" />
                          {formatDistance(dist, lang)}
                        </span>
                        <DataSourcePill source={poi.data_source} lang={lang} fetchedAt={poi.fetched_at} bundled={poi.from_bundled_snapshot} />
                        {poi.whatsapp_number && <WhatsAppPill lang={lang} />}
                        <OpenStatusPill openNow={poi.open_now} lang={lang} />
                        <ProvenancePill badge={poi.provenance_badge} lang={lang} />
                        <CrowdPill
                          status={poi.crowd_status}
                          lang={lang}
                          onToggle={() => cyclePoiCrowdStatus(poi.slug)}
                        />
                        <VehicleTierPill tier={poi.vehicle_tier} lang={lang} />
                        {poi.step_free && <PodPill lang={lang} />}
                      </div>
                    </div>

                    <div className="w-[104px] h-[84px] rounded-[16px] overflow-hidden shrink-0 shadow-sm border border-white/70">
                      <img
                        src={poi.image_url}
                        alt={lang === 'ar' ? poi.name_ar : poi.name_en}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src =
                            poi.category === 'Food' || poi.category === 'Cafe' ? IMAGES.courtyard : IMAGES.fort;
                        }}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {townPois.length > 6 && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowAllNearby((s) => !s)}
                  className="gold-pill rounded-full px-8 py-2.5 text-sm font-bold"
                >
                  {showAllNearby ? copy.explore.showLess : `${copy.explore.viewMore} (${townPois.length})`}
                </button>
              </div>
            )}
          </section>
        )}

        {/* ================================================================ */}
        {/* SUB-VIEW 3: FULL INTERACTIVE MAP (Page 7)                        */}
        {/* ================================================================ */}
        {exploreView === 'map' && (
          <section className="space-y-3">
            <ExploreMap heightClass="h-[430px]" />
          </section>
        )}

        {/* ================================================================ */}
        {/* SUB-VIEW 4: HERITAGE — "ROOTS" STORY CAROUSEL (Page 12)          */}
        {/* ================================================================ */}
        {exploreView === 'heritage' && currentStory && (
          <section className="space-y-3">
            <div>
              <h1 className="text-[28px] font-extrabold text-[#312615] leading-tight">
                {copy.explore.roots}
              </h1>
              <p className="text-xs text-[#6B5B44] font-medium mt-0.5">{copy.explore.rootsSub}</p>
            </div>

            <div className="relative overflow-hidden -mx-4 px-7 py-1">
              {/* Peeking left & right sibling story cards matching Page 12 */}
              {heritageStories.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous story preview"
                    onClick={() => {
                      setExpandedStory(false);
                      setStoryIdx((i) => (i - 1 + heritageStories.length) % heritageStories.length);
                    }}
                    className="block absolute start-0 top-7 bottom-14 w-8 rounded-e-[24px] overflow-hidden opacity-75 border border-white/80 shadow-md"
                  >
                    <img
                      src={heritageStories[(storyIdx - 1 + heritageStories.length) % heritageStories.length].image_url}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    aria-label="Next story preview"
                    onClick={() => {
                      setExpandedStory(false);
                      setStoryIdx((i) => (i + 1) % heritageStories.length);
                    }}
                    className="block absolute end-0 top-7 bottom-14 w-8 rounded-s-[24px] overflow-hidden opacity-75 border border-white/80 shadow-md"
                  >
                    <img
                      src={heritageStories[(storyIdx + 1) % heritageStories.length].image_url}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </button>
                </>
              )}

              <div className="relative z-10 glass-panel rounded-[28px] overflow-hidden p-2.5">
                <div className="relative h-[300px] rounded-[22px] overflow-hidden">
                  <img
                    src={currentStory.image_url}
                    alt={lang === 'ar' ? currentStory.name_ar : currentStory.name_en}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#F4EAD6] via-[#F4EAD6]/35 to-transparent" />
                  <div className="absolute top-3 start-3">
                    <ProvenancePill badge={currentStory.provenance_badge} lang={lang} />
                  </div>
                </div>

                <div className="-mt-16 relative z-10 px-3 pb-3">
                  <h2 className="text-[23px] font-bold text-[#322716] leading-tight">
                    {lang === 'ar'
                      ? currentStory.heritage_story_title_ar || currentStory.name_ar
                      : currentStory.heritage_story_title_en || currentStory.name_en}
                  </h2>

                  {!expandedStory ? (
                    <p className="text-[13px] text-[#4C3F2C] mt-1.5 leading-relaxed line-clamp-2">
                      {lang === 'ar'
                        ? currentStory.heritage_story_ar || currentStory.short_description_ar
                        : currentStory.heritage_story_en || currentStory.short_description_en}
                    </p>
                  ) : (
                    <div
                      id="heritage-story-expanded"
                      className="mt-2.5 space-y-3 border-t border-[#5B4728]/15 pt-3"
                    >
                      <p className="text-[13.5px] text-[#3B2F1D] leading-relaxed font-medium">
                        {lang === 'ar'
                          ? currentStory.heritage_story_ar || currentStory.description_ar
                          : currentStory.heritage_story_en || currentStory.description_en}
                      </p>

                      {((lang === 'ar' && currentStory.description_ar !== currentStory.heritage_story_ar) ||
                        (lang === 'en' && currentStory.description_en !== currentStory.heritage_story_en)) && (
                        <p className="text-[12.5px] text-[#584934] leading-relaxed">
                          {lang === 'ar' ? currentStory.description_ar : currentStory.description_en}
                        </p>
                      )}

                      {(currentStory.provenance_note_en || currentStory.provenance_note_ar) && (
                        <div className="glass-tile rounded-[16px] px-3 py-2 text-[11.5px] text-[#465623] font-medium">
                          {lang === 'ar' ? currentStory.provenance_note_ar : currentStory.provenance_note_en}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="glass-tile rounded-full px-2.5 py-1 text-[10.5px] font-semibold text-[#4A3C26] inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#8E6524]" />
                          {lang === 'ar' ? currentStory.hours_ar : currentStory.hours}
                        </span>
                        <VehicleTierPill tier={currentStory.vehicle_tier} lang={lang} />
                        {currentStory.step_free && <PodPill lang={lang} />}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <a
                          href={googleMapsDirectionsUrl(currentStory.lat, currentStory.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="glass-tile rounded-full py-2 px-3 text-xs font-bold text-[#352A18] inline-flex items-center justify-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5 text-[#8E6524]" />
                          <span>{copy.explore.getDirections}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            askAthar(
                              lang === 'ar'
                                ? `احكِ لي المزيد عن تاريخ ${currentStory.name_ar} في ${currentStory.town_ar}`
                                : `Tell me the full heritage history of ${currentStory.name_en} in ${currentStory.town}`
                            )
                          }
                          className="glass-tile rounded-full py-2 px-3 text-xs font-bold text-[#352A18] inline-flex items-center justify-center gap-1.5"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#B17C24]" />
                          <span>{lang === 'ar' ? 'اسأل أثر' : 'Ask Athar'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 mt-4">
                    <button
                      id="heritage-read-story-btn"
                      type="button"
                      onClick={() => setExpandedStory((e) => !e)}
                      className="gold-pill flex-1 rounded-full py-2.5 px-4 text-sm font-bold inline-flex items-center justify-center gap-2"
                    >
                      <span>{expandedStory ? copy.explore.closeStory : copy.explore.readStory}</span>
                      {!expandedStory &&
                        (isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPoi(currentStory)}
                      className="glass-tile rounded-full py-2.5 px-4 text-xs font-bold text-[#3D311E]"
                    >
                      {lang === 'ar' ? 'الموقع' : 'Visit'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Story Carousel Dots & Controls matching Page 12 */}
              <div className="flex items-center justify-center gap-3 mt-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setExpandedStory(false);
                    setStoryIdx((i) => (i - 1 + heritageStories.length) % heritageStories.length);
                  }}
                  className="glass-tile w-8 h-8 rounded-full flex items-center justify-center text-[#4D3F2A]"
                  aria-label="Previous story"
                >
                  <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
                <div className="flex items-center gap-1.5">
                  {heritageStories.map((st, idx) => (
                    <button
                      key={st.slug}
                      type="button"
                      onClick={() => {
                        setExpandedStory(false);
                        setStoryIdx(idx);
                      }}
                      className={`h-2 rounded-full transition-all ${
                        idx === storyIdx % heritageStories.length
                          ? 'w-7 bg-[#D69E39]'
                          : 'w-2 bg-[#7A8450]/45'
                      }`}
                      aria-label={`Story ${idx + 1}`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setExpandedStory(false);
                    setStoryIdx((i) => (i + 1) % heritageStories.length);
                  }}
                  className="glass-tile w-8 h-8 rounded-full flex items-center justify-center text-[#4D3F2A]"
                  aria-label="Next story"
                >
                  <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ================================================================ */}
        {/* SUB-VIEW 5: FOOD — "TABLES WORTH TRYING" (Page 8)                */}
        {/* ================================================================ */}
        {exploreView === 'food' && (
          <section className="space-y-3">
            <div>
              <h1 className="text-[24px] font-bold text-[#312615]">
                {copy.explore.exploreTown} {townLabel}
              </h1>
              <p className="text-xs text-[#6B5B44]">{copy.explore.exploreSubtitle}</p>
            </div>

            <div className="glass-panel rounded-[26px] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[19px] font-bold text-[#322716]">
                    {copy.explore.tablesWorthTrying}
                  </h2>
                  <p className="text-xs text-[#6B5C45]">
                    {copy.explore.localFavourites} · {foodSpots.length}{' '}
                    {lang === 'ar' ? 'مطعم ومقهى' : 'restaurants & cafes'}
                  </p>
                </div>
                <span className="glass-tile rounded-full px-2.5 py-1 text-[11px] font-bold text-[#5A4B34]">
                  {foodSpots.length}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {foodSpots.map((spot) => {
                  const saved = isSaved(`restaurant:${spot.slug}`);
                  const dist = haversineKm(origin.lat, origin.lng, spot.lat, spot.lng);
                  return (
                    <div
                      key={spot.slug}
                      onClick={() => setSelectedPoi(spot)}
                      className="glass-tile athar-card-lift rounded-[20px] overflow-hidden cursor-pointer"
                    >
                      <div className="relative h-28">
                        <img
                          src={spot.image_url}
                          alt={lang === 'ar' ? spot.name_ar : spot.name_en}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src = spot.category === 'Cafe' ? IMAGES.qahwa : IMAGES.courtyard;
                          }}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-2 start-2 flex items-center gap-1">
                          <OpenStatusPill openNow={spot.open_now} lang={lang} />
                          {(spot.data_source === 'google_places' || spot.data_source === 'serpapi_google_maps') &&
                            spot.open_now == null && (
                              <span className="rounded-full bg-[#1D593A]/90 text-white text-[9px] font-bold px-2 py-0.5">
                                Google
                              </span>
                            )}
                        </div>
                        {spot.menu_photos && spot.menu_photos.length > 0 ? (
                          <span className="absolute bottom-2 start-2 rounded-full bg-black/60 backdrop-blur-sm text-[#FFF5DC] text-[9px] font-bold px-2 py-0.5">
                            {lang === 'ar'
                              ? `صور القائمة (${spot.menu_photos.length})`
                              : `Menu Photos · ${spot.menu_photos.length}`}
                          </span>
                        ) : spot.menu && spot.menu.length > 0 ? (
                          <span className="absolute bottom-2 start-2 rounded-full bg-black/55 backdrop-blur-sm text-[#FFF5DC] text-[9px] font-bold px-2 py-0.5">
                            {lang === 'ar' ? `قائمة (${spot.menu.length})` : `Menu · ${spot.menu.length}`}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSavePoi(spot);
                          }}
                          className="absolute top-2 end-2 w-7 h-7 rounded-full bg-white/80 backdrop-blur flex items-center justify-center"
                          aria-label="Save restaurant"
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${
                              saved ? 'fill-[#D4972F] text-[#D4972F]' : 'text-[#4B3F2B]'
                            }`}
                          />
                        </button>
                      </div>
                      <div className="p-2.5">
                        <h3 className="font-bold text-[13px] text-[#312615] truncate">
                          {lang === 'ar' ? spot.name_ar : spot.name_en}
                        </h3>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="rounded-full bg-[#E8EDDA] text-[#455622] px-2 py-0.5 text-[10px] font-semibold truncate">
                            {lang === 'ar' ? spot.cuisine_ar || spot.category_ar : spot.cuisine_en || spot.category}
                          </span>
                          {spot.price_level && (
                            <span className="text-[10px] font-bold text-[#6C5D44]">
                              {spot.price_level}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between mt-2 text-[10.5px] text-[#5D4E38] font-semibold">
                          <span className="inline-flex items-center gap-0.5">
                            <MapPin className="w-3 h-3 text-[#9B6E24]" />
                            {formatDistance(dist, lang)}
                          </span>
                          {spot.rating != null && (
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="w-3 h-3 fill-[#DE9E2D] text-[#DE9E2D]" />
                              {spot.rating.toFixed(1)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* ================================================================ */}
        {/* SUB-VIEW 6: LIVE ACTIVITIES — "HAPPENING NOW" (Page 9)           */}
        {/* ================================================================ */}
        {exploreView === 'live' && (
          <section className="space-y-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#D99B2E] ring-4 ring-[#F3D185]/60" />
                <h1 className="text-[24px] font-bold text-[#312615]">{copy.explore.happeningNow}</h1>
              </div>
              <p className="text-xs text-[#6B5B44] mt-0.5">
                {lang === 'ar' ? `مباشر في ${townLabel}، ${copy.explore.liveUpdated}` : `Live in ${townLabel}, ${copy.explore.liveUpdated}`}
              </p>
            </div>

            <div className="space-y-3">
              {happeningNow.map((act, idx) => {
                const dist = haversineKm(origin.lat, origin.lng, act.lat, act.lng);
                return (
                  <div key={act.slug} className="glass-panel rounded-[24px] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="w-6 h-6 rounded-full bg-[#F4DCA1] text-[#5B4112] text-xs font-extrabold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <CrowdPill
                        status={act.crowd_status}
                        lang={lang}
                        onToggle={() => cyclePoiCrowdStatus(act.slug)}
                      />
                    </div>

                    <div className="flex gap-3 items-start">
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-[15.5px] text-[#312615] leading-snug">
                          {lang === 'ar'
                            ? act.activity_title_ar || act.name_ar
                            : act.activity_title_en || act.name_en}
                        </h3>
                        <p className="text-[11.5px] text-[#5E503B] leading-relaxed mt-1 line-clamp-3">
                          {lang === 'ar' ? act.short_description_ar : act.short_description_en}
                        </p>
                      </div>
                      <div
                        onClick={() => setSelectedPoi(act)}
                        className="w-[112px] h-[84px] rounded-[16px] overflow-hidden shrink-0 border border-white/75 shadow-sm cursor-pointer"
                      >
                        <img
                          src={act.image_url}
                          alt={lang === 'ar' ? act.name_ar : act.name_en}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#4B3B22]/10 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#5B4C35]">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[#8A6728]" />
                          {lang === 'ar' ? act.activity_time_ar || 'اليوم' : act.activity_time_en || 'Today'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#8A6728]" />
                          {formatDistance(dist, lang)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          askAthar(
                            lang === 'ar'
                              ? `أضف ${act.activity_title_ar || act.name_ar} إلى جدول رحلتي في ${townLabel}`
                              : `Plan a trip around ${act.activity_title_en || act.name_en} in ${townLabel}`
                          )
                        }
                        className="glass-tile rounded-full px-3 py-1 text-xs font-bold text-[#3D311E] inline-flex items-center gap-0.5 hover:bg-white/80"
                      >
                        <span>{copy.explore.planIt}</span>
                        <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
