import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Bus,
  Calendar,
  Check,
  CheckCheck,
  ChevronRight,
  Info,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Tent,
  TrainFront,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TOWN_COORDS, UAE_TOWNS } from '../data/dataset';
import { IMAGES } from '../data/images';
import { useVoiceInput } from '../hooks/useVoiceInput';
import { compareWhatsAppFirst } from '../lib/whatsapp';
import { getCopy } from '../i18n/translations';
import {
  queryGroundedGuideData,
  type DataSourceMode,
  type GroundedGuideQueryResult,
} from '../services/atharDataService';
import { AtharBrandHeader, AtharDuneMark } from '../components/AtharBrandHeader';
import { VehicleTierPill } from '../components/Badges';
import {
  askGuideAgent,
  ownPhone,
  buildGuideContext,
  isGuideAgentConfigured,
  type GuideHistoryTurn,
} from '../services/guideAgentService';
import type { DesertUtility, Language, Poi, Town, TransitRoute } from '../types/athar';
import { activateProps } from '../lib/activate';

interface ItineraryStop {
  slot_en: string;
  slot_ar: string;
  title_en: string;
  title_ar: string;
  desc_en: string;
  desc_ar: string;
  image_url: string;
  poi?: Poi;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'athar';
  text: string;
  time: string;
  source?: DataSourceMode | 'ai';
  itinerary?: ItineraryStop[];
  transitPick?: TransitRoute | null;
  followUps?: string[];
  // Set when the AI guide was tried but couldn't answer, so the visitor knows this is the built-in reply
  fallbackReason?: 'offline' | 'unavailable';
}

/**
 * Offline answers for questions that aren't asking for a day plan. Returns null when the question
 * should get the itinerary (the original behaviour), so "i need help" no longer gets a sightseeing plan.
 */
function buildOfflineIntentReply(
  prompt: string,
  targetTown: Town,
  lang: Language,
  grounded: GroundedGuideQueryResult,
  utilities: DesertUtility[],
  townPois: Poi[]
): { text: string; transitPick: TransitRoute | null; followUps: string[]; stops?: ItineraryStop[] } | null {
  const q = prompt.toLowerCase().trim();
  const meta = TOWN_COORDS[targetTown];
  const townName = lang === 'ar' ? meta.label_ar : meta.label_en;
  const ar = lang === 'ar';

  const emergency =
    /emergenc|accident|injur|hurt|bleed|lost|stuck|stranded|sos|ambulance|police|fire|help me|طوارئ|حادث|إصاب|نزيف|ضائع|تائه|عالق|إسعاف|شرطة|حريق|أنقذ/.test(q);
  if (emergency) {
    const hospital =
      utilities.find((u) => u.town === targetTown && u.utility_type === 'SEHA Hospital' && u.has_trauma_er) ||
      utilities.find((u) => u.town === targetTown && u.utility_type === 'SEHA Hospital');
    const hospitalLine = hospital
      ? ar
        ? `\nأقرب مستشفى في بياناتنا: ${hospital.name_ar}${hospital.phone_number ? ` (${hospital.phone_number})` : ''}.`
        : `\nNearest hospital in our data: ${hospital.name_en}${hospital.phone_number ? ` (${hospital.phone_number})` : ''}.`
      : '';
    return {
      text: ar
        ? `إذا كانت حالة طارئة، اتصل الآن: 999 للشرطة، 998 للإسعاف، 997 للدفاع المدني. افتح تبويب SOS لمشاركة موقعك.${hospitalLine}`
        : `If this is an emergency, call now: 999 police, 998 ambulance, 997 civil defence. Open the SOS tab to share your location.${hospitalLine}`,
      transitPick: null,
      followUps: ar ? ['أين أقرب محطة وقود؟', 'كيف أشارك موقعي؟'] : ['Where is the nearest fuel station?', 'How do I share my location?'],
    };
  }

  const wordCount = q.split(/\s+/).filter(Boolean).length;
  const help =
    /^(hi|hello|hey|salam|help|i need help|can you help|what can you do|how does this work|مرحبا|أهلا|اهلا|السلام عليكم|مساعدة|ساعدني|أحتاج مساعدة|ماذا تستطيع)\b/.test(q) &&
    wordCount <= 6;
  if (help) {
    return {
      text: ar
        ? `أهلاً! أنا دليل أثر في ${townName}. أستطيع اقتراح أماكن ومطاعم قريبة، وتخطيط يوم كامل، وشرح كيف تصل بالحافلة أو القطار بدون دفع رباعي، وإخبارك بما هو مفتوح الآن. في حالة الطوارئ اتصل بـ 999 أو افتح تبويب SOS. بماذا أساعدك؟`
        : `Hi! I'm Athar's guide for ${townName}. I can suggest places and restaurants nearby, plan a full day, explain how to get around by bus or train without a 4x4, and tell you what's open now. In an emergency, call 999 or open the SOS tab. What would you like to do?`,
      transitPick: null,
      followUps: ar
        ? [`خطط لي يوماً في ${townName}`, 'أين آكل بالقرب مني؟', 'كيف أصل بدون دفع رباعي؟']
        : [`Plan a day in ${townName}`, 'Where can I eat nearby?', 'How do I get there without a 4x4?'],
    };
  }

  const transitAsk = /\bbus\b|train|rail|taxi|metro|transport|how (do|can) i get|getting there|حافلة|باص|قطار|تاكسي|مترو|مواصلات|كيف أصل/.test(q);
  if (transitAsk) {
    const routes = grounded.transit.filter((r) => r.route_type !== 'Stay').slice(0, 3);
    if (routes.length === 0) {
      return {
        text: ar
          ? `لا تتوفر لدينا مسارات نقل عام لـ ${townName} بعد. يمكنك استخدام سيارات الأجرة أو تطبيقات النقل المحلية.`
          : `We don't have public transport routes for ${townName} yet. Taxis and local ride-hailing apps are the usual option.`,
        transitPick: null,
        followUps: [],
      };
    }
    const lines = routes
      .map((r) =>
        ar
          ? `• ${r.title_ar}: ${r.frequency_ar || r.duration_ar || ''} · ${r.price_aed} د.إ`
          : `• ${r.title_en}: ${r.frequency_en || r.duration_en || ''} · AED ${r.price_aed}`
      )
      .join('\n');
    return {
      text: ar ? `خيارات النقل إلى ${townName}:\n${lines}` : `Ways to get to ${townName}:\n${lines}`,
      transitPick: routes[0],
      followUps: ar ? ['ما هي أماكن الإقامة القريبة؟'] : ['Where can I stay nearby?'],
    };
  }
  const townUtilities = utilities.filter((u) => u.town === targetTown);
  const hoursLabel = (u: DesertUtility) =>
    u.open_24h ? (ar ? 'مفتوح 24 ساعة' : 'open 24 hours') : (ar ? u.hours_ar : u.hours_en) || (ar ? 'ساعات العمل غير معروفة' : 'hours not listed');

  const healthAsk =
    /\b(clinics?|hospitals?|doctors?|medical|pharmac(y|ies)|chemist|medicine|nurse|health ?cent(er|re))\b|مستشفى|مستشفيات|عيادة|عيادات|طبيب|دكتور|صيدلية|صيدليات|دواء|مركز صحي/.test(q);
  if (healthAsk) {
    const sites = townUtilities
      .filter((u) => u.utility_type === 'SEHA Hospital')
      .sort((a, b) => Number(b.open_24h) - Number(a.open_24h) || Number(b.has_trauma_er) - Number(a.has_trauma_er))
      .slice(0, 4);
    const lines = sites
      .map((u) => {
        const phone = ownPhone(u.phone_number);
        const phoneText = phone ? ` · \u2066${phone}\u2069` : '';
        return `• ${ar ? u.name_ar : u.name_en}: ${hoursLabel(u)}${phoneText}`;
      })
      .join('\n');
    const pharmacyNote = /pharmac|chemist|medicine|صيدلي|دواء/.test(q)
      ? ar
        ? '\nلا تتوفر لدينا قائمة بالصيدليات؛ ابحث عنها في خرائط جوجل.'
        : "\nWe don't list pharmacies yet; search Google Maps for one nearby."
      : '';
    return {
      text:
        (sites.length > 0
          ? ar
            ? `المرافق الطبية في ${townName} حسب بياناتنا:\n${lines}`
            : `Medical facilities in ${townName} in our data:\n${lines}`
          : ar
            ? `لا تتوفر لدينا مرافق طبية مسجّلة في ${townName} بعد.`
            : `We don't have medical facilities listed for ${townName} yet.`) +
        pharmacyNote +
        (ar ? '\nفي حالة الطوارئ اتصل بالإسعاف على 998.' : '\nIn an emergency, call 998 for an ambulance.'),
      transitPick: null,
      followUps: ar ? ['أين أقرب محطة وقود؟', 'كيف أشارك موقعي؟'] : ['Where is the nearest fuel station?', 'How do I share my location?'],
    };
  }

  const fuelAsk =
    /\b(petrol|fuel|gas station|diesel|refuel|fill up|adnoc|tyres?|tires?|air pump)\b|بنزين|وقود|محطة وقود|محطة بترول|ديزل|أدنوك|إطار|إطارات|هواء الإطارات/.test(q);
  if (fuelAsk) {
    const stations = townUtilities
      .filter((u) => u.utility_type === 'ADNOC Fuel' || u.utility_type === 'Tyre Inflation Bay')
      .sort((a, b) => Number(b.open_24h) - Number(a.open_24h) || Number(b.has_tyre_air) - Number(a.has_tyre_air))
      .slice(0, 4);
    const lines = stations
      .map(
        (u) =>
          `• ${ar ? u.name_ar : u.name_en}: ${hoursLabel(u)}${u.has_tyre_air ? (ar ? ' · هواء للإطارات' : ' · tyre air') : ''}`
      )
      .join('\n');
    return {
      text:
        stations.length > 0
          ? (ar ? `محطات الوقود في ${townName} حسب بياناتنا:\n${lines}` : `Fuel stations in ${townName} in our data:\n${lines}`) +
            (ar
              ? '\nاملأ الخزان قبل القيادة إلى الكثبان، فالمحطات قليلة خارج المدن.'
              : '\nFill up before driving out to the dunes: stations are few outside town.')
          : ar
            ? `لا تتوفر لدينا محطات وقود مسجّلة في ${townName} بعد. ابحث عن أدنوك في خرائط جوجل.`
            : `We don't have fuel stations listed for ${townName} yet. Search Google Maps for ADNOC.`,
      transitPick: null,
      followUps: ar ? ['هل يمكن الوصول بسيارة صالون؟', 'أين أقرب مستشفى؟'] : ['Can a sedan get there?', 'Where is the nearest hospital?'],
    };
  }

  // Asking for a plan ("plan a day with food stops") keeps the itinerary; a plain food question gets places to eat
  const planAsk = /\bplan\b|itinerar|\bday trip\b|\bschedule\b|خطط|خطة|جدول|برنامج/.test(q);
  const foodAsk =
    /\b(lunch|dinner|breakfast|brunch|eat|eating|food|hungry|restaurants?|menus?|meal|cafes?|café|coffee|karak|dessert)\b|مطعم|مطاعم|غداء|غدا|عشاء|فطور|إفطار|تغد|تعش|أفطر|آكل|نأكل|ناكل|أكل|جائع|جوعان|قائمة الطعام|منيو|مقهى|مقاهي|قهوة|كرك|حلويات/.test(q);
  if (foodAsk && !planAsk) {
    const wantsCafe = /\b(cafes?|café|coffee|karak|dessert)\b|مقهى|مقاهي|قهوة|كرك|حلويات/.test(q);
    const wantsMenu = /\bmenus?\b|قائمة الطعام|منيو/.test(q);
    const openRank = (p: Poi) => (p.open_now === true ? 0 : p.open_now == null ? 1 : 2);
    const eateries = townPois
      .filter((p) => p.town === targetTown && (p.category === 'Food' || p.category === 'Cafe'))
      .sort(
        (a, b) =>
          Number(wantsCafe ? b.category === 'Cafe' : b.category === 'Food') -
            Number(wantsCafe ? a.category === 'Cafe' : a.category === 'Food') ||
          openRank(a) - openRank(b) ||
          compareWhatsAppFirst(a, b) ||
          (b.rating ?? 0) - (a.rating ?? 0)
      )
      .slice(0, 4);
    if (eateries.length === 0) {
      return {
        text: ar
          ? `لا توجد لدينا مطاعم مسجّلة في ${townName} بعد. جرّب البحث في خرائط جوجل.`
          : `We don't have restaurants listed for ${townName} yet. Try searching on Google Maps.`,
        transitPick: null,
        followUps: [],
      };
    }
    const status = (p: Poi) =>
      p.open_now === true
        ? ar ? 'مفتوح الآن' : 'open now'
        : p.open_now === false
          ? ar ? 'مغلق الآن' : 'closed now'
          : ar ? 'ساعات العمل غير معروفة' : 'hours not listed';
    // Keep a price such as "AED 55–125" on one line
    const unbreakable = (text: string) => text.replace(/ /g, '\u00A0').replace(/[–-]/g, '\u2060$&\u2060');
    const lines = eateries
      .map((p) =>
        ar
          ? // Isolate the Latin price so right-to-left text doesn't reorder "AED 55–125"
            `• ${p.name_ar}: ${status(p)}${p.price_level ? ` · \u2066${unbreakable(p.price_level)}\u2069` : ''}`
          : `• ${p.name_en}: ${status(p)}${p.price_level ? ` · ${p.price_level}` : ''}`
      )
      .join('\n');
    const withMenuPhotos = eateries.filter((p) => (p.menu_photos?.length ?? 0) > 0);
    const menuLine = wantsMenu
      ? withMenuPhotos.length > 0
        ? ar
          ? `\nصور القائمة متوفرة في بطاقة ${withMenuPhotos.map((p) => p.name_ar).join(' و')}. للأسعار الكاملة افتح المكان في خرائط جوجل.`
          : `\nMenu photos are in the card for ${withMenuPhotos.map((p) => p.name_en).join(' and ')}. For full menus and prices, open the place on Google Maps.`
        : ar
          ? '\nلا تتوفر لدينا قوائم طعام لهذه الأماكن؛ افتح المكان في خرائط جوجل لرؤية القائمة والأسعار.'
          : "\nWe don't have menus for these places; open one on Google Maps to see its menu and prices."
      : '';
    return {
      text:
        (ar ? `أماكن للأكل في ${townName}:\n${lines}` : `Places to eat in ${townName}:\n${lines}`) + menuLine,
      transitPick: null,
      followUps: ar ? ['ما المفتوح الآن؟', `خطط لي يوماً في ${townName}`] : ["What's open now?", `Plan a day in ${townName}`],
      stops: eateries.map((p) => ({
        slot_en: p.category,
        slot_ar: p.category_ar,
        title_en: p.name_en,
        title_ar: p.name_ar,
        desc_en: p.short_description_en,
        desc_ar: p.short_description_ar,
        image_url: p.image_url,
        poi: p,
      })),
    };
  }

  return null;
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function buildGroundedItinerary(
  prompt: string,
  targetTown: Town,
  lang: Language,
  grounded: GroundedGuideQueryResult,
  opts?: { familyOnly?: boolean; extraFood?: boolean }
): { text: string; itinerary: ItineraryStop[]; transitPick: TransitRoute | null } {
  const q = prompt.toLowerCase();
  const meta = TOWN_COORDS[targetTown];
  const townName = lang === 'ar' ? meta.label_ar : meta.label_en;

  const townPois = grounded.pois;
  const foodPois = townPois.filter((p) => p.category === 'Food' || p.category === 'Cafe');
  const sedanPois = townPois.filter(
    (p) => p.vehicle_tier === 1 && (!opts?.familyOnly || p.family_friendly)
  );
  const transitOnly = grounded.transit.filter((r) => r.route_type !== 'Stay');
  const railRoute = transitOnly.find((r) => r.route_type === 'Etihad Rail');
  const feederRoute = transitOnly.find((r) => r.route_type === 'Feeder Bus');
  const transitPick = railRoute || feederRoute || transitOnly[0] || null;

  // Pick structured Morning / Midday / Afternoon / Sunset stops grounded in Supabase `pois`
  const pickDistinct = (candidates: (Poi | undefined)[], used: Set<string>): Poi | undefined => {
    for (const c of candidates) {
      if (c && !used.has(c.slug)) {
        used.add(c.slug);
        return c;
      }
    }
    const fallback = townPois.find((p) => !used.has(p.slug));
    if (fallback) used.add(fallback.slug);
    return fallback;
  };

  const used = new Set<string>();
  const morning = pickDistinct(
    [
      townPois.find((p) => p.category === 'Oasis' || p.category === 'Farm'),
      sedanPois[0],
      townPois[0],
    ],
    used
  );
  const midday = pickDistinct(
    [
      foodPois[0],
      townPois.find((p) => p.category === 'Market' || p.category === 'Cafe'),
      sedanPois[1],
    ],
    used
  );
  const afternoon = pickDistinct(
    [
      townPois.find((p) => p.category === 'Fort' || p.category === 'Museum' || p.category === 'Heritage'),
      sedanPois[2],
      townPois[2],
    ],
    used
  );
  const sunset = pickDistinct(
    [
      opts?.familyOnly
        ? townPois.find((p) => (p.category === 'Viewpoint' || p.is_stargazing_spot) && p.vehicle_tier >= 1 && p.vehicle_tier <= 2)
        : townPois.find((p) => p.category === 'Viewpoint' || p.category === 'Desert' || p.is_stargazing_spot),
      townPois.find((p) => p.category === 'Viewpoint' || p.category === 'Desert'),
      townPois[townPois.length - 1],
    ],
    used
  );

  const stops: ItineraryStop[] = [];
  if (morning) {
    stops.push({
      slot_en: 'Morning',
      slot_ar: 'الصباح',
      title_en: morning.name_en,
      title_ar: morning.name_ar,
      desc_en: morning.short_description_en,
      desc_ar: morning.short_description_ar,
      image_url: morning.image_url,
      poi: morning,
    });
  }
  if (midday) {
    stops.push({
      slot_en: 'Midday',
      slot_ar: 'الظهيرة',
      title_en: midday.name_en,
      title_ar: midday.name_ar,
      desc_en: `${midday.short_description_en}${midday.price_level ? ` (${midday.price_level})` : ''}`,
      desc_ar: `${midday.short_description_ar}${midday.price_level ? ` (${midday.price_level})` : ''}`,
      image_url: midday.image_url,
      poi: midday,
    });
  }
  if (opts?.extraFood && foodPois[1] && !used.has(foodPois[1].slug)) {
    used.add(foodPois[1].slug);
    stops.push({
      slot_en: 'Midday · Coffee & Dates',
      slot_ar: 'الظهيرة · قهوة وتمور',
      title_en: foodPois[1].name_en,
      title_ar: foodPois[1].name_ar,
      desc_en: foodPois[1].short_description_en,
      desc_ar: foodPois[1].short_description_ar,
      image_url: foodPois[1].image_url,
      poi: foodPois[1],
    });
  }
  if (afternoon) {
    stops.push({
      slot_en: 'Afternoon',
      slot_ar: 'العصر',
      title_en: afternoon.name_en,
      title_ar: afternoon.name_ar,
      desc_en: afternoon.short_description_en,
      desc_ar: afternoon.short_description_ar,
      image_url: afternoon.image_url,
      poi: afternoon,
    });
  }
  if (sunset) {
    stops.push({
      slot_en: 'Sunset',
      slot_ar: 'الغروب',
      title_en: sunset.name_en,
      title_ar: sunset.name_ar,
      desc_en: `${sunset.short_description_en} · ${sunset.vehicle_tier_label_en}`,
      desc_ar: `${sunset.short_description_ar} · ${sunset.vehicle_tier_label_ar}`,
      image_url: sunset.image_url,
      poi: sunset,
    });
  }

  // Tailor opening copy for food / festival / sedan / PoD prompts while always delivering structured slots
  if (q.includes('food') || q.includes('eat') || q.includes('طعام') || q.includes('مأكولات') || q.includes('price') || q.includes('أسعار')) {
    const sampleItems = grounded.items
      .filter((i) => grounded.stores.some((s) => s.slug === i.store_slug))
      .slice(0, 3);
    const pricesEn = sampleItems.map((i) => `${i.name_en} (AED ${i.price_aed})`).join(', ');
    const pricesAr = sampleItems.map((i) => `${i.name_ar} (${i.price_aed} د.إ)`).join('، ');

    return {
      text:
        lang === 'ar'
          ? `استناداً إلى بيانات أثر في ${townName}، تتراوح أسعار المأكولات المحلية بين 25 و95 د.إ (${pricesAr || 'تمور وقهوة عربية ومجبوس'}). إليك جدول يوم كامل يتخلله أبرز الموائد الموثّقة:`
          : `Based on Athar's data for ${townName}, local dishes average AED 25–95 (${pricesEn || 'dates, qahwa & Emirati machboos'}). Here is a full Morning-to-Sunset plan weaving in top local stops:`,
      itinerary: stops,
      transitPick,
    };
  }

  if (q.includes('sedan') || q.includes('station') || q.includes('rail') || q.includes('صالون') || q.includes('محطة')) {
    return {
      text:
        lang === 'ar'
          ? `جميع محطات هذا الجدول في ${townName} آمنة لسيارات الصالون (المستوى 1) بدون الحاجة لدفع رباعي، مع ربط مباشر عبر ${transitPick ? transitPick.title_ar : 'المواصلات العامة'}:`
          : `Every stop in this ${townName} Morning-to-Sunset itinerary is verified Tier 1 Normal Sedan accessible (no 4×4 needed), paired with ${transitPick ? transitPick.title_en : 'public transit'}:`,
      itinerary: stops,
      transitPick,
    };
  }

  return {
    text:
      lang === 'ar'
        ? `إليك خطة يوم منظّمة في ${townName} (الصباح، الظهيرة، العصر، الغروب) مستمدة من بيانات أماكن أثر${
            opts?.familyOnly ? ' ومخصّصة للعائلات' : ''
          }:`
        : `Here is a structured Morning-to-Sunset itinerary for ${townName}, built from Athar's place and transit data${
            opts?.familyOnly ? ' (family-friendly & sedan-safe)' : ''
          }:`,
    itinerary: stops,
    transitPick,
  };
}

export const GuideView: React.FC = () => {
  const {
    lang,
    isRtl,
    town,
    guideSeedPrompt,
    clearGuideSeedPrompt,
    setSelectedPoi,
    addBooking,
    setActiveTab,
    dataBundle,
    townBannerUrl,
    pois,
    utilities,
    transitRoutes,
  } = useApp();
  const copy = getCopy(lang);
  const currentMeta = TOWN_COORDS[town];
  const townLabel = lang === 'ar' ? currentMeta.label_ar : currentMeta.label_en;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isQuerying, setIsQuerying] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const sendMessage = async (
    text: string,
    opts?: { familyOnly?: boolean; extraFood?: boolean }
  ) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const t = nowTime();
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      time: t,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSavedNotice(false);
    setIsQuerying(true);

    const q = trimmed.toLowerCase();
    const matchedTown = UAE_TOWNS.find(
      (ut) => q.includes(ut.label_en.toLowerCase()) || q.includes(ut.label_ar)
    );
    const targetTown: Town = matchedTown ? matchedTown.id : town;
    const sedanOnly = q.includes('sedan') || q.includes('صالون') || Boolean(opts?.familyOnly);
    const podOnly = q.includes('wheelchair') || q.includes('pod') || q.includes('أصحاب الهمم');

    const grounded = await queryGroundedGuideData(targetTown, dataBundle, {
      familyOnly: opts?.familyOnly,
      sedanOnly,
      podOnly,
    });

    // 1. Real agent (Gemini via the guide-agent Edge Function), grounded in this town's data
    let fallbackReason: ChatMessage['fallbackReason'];
    if (isGuideAgentConfigured()) {
      fallbackReason = navigator.onLine === false ? 'offline' : 'unavailable';
      const history: GuideHistoryTurn[] = messages.slice(-8).map((m) => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        text: m.text,
      }));
      const answer = await askGuideAgent({
        message: trimmed,
        lang,
        town: targetTown,
        history,
        context: buildGuideContext(targetTown, pois, transitRoutes, utilities),
      });
      if (answer) {
        const bySlug = new Map(pois.map((p) => [p.slug, p]));
        const stops: ItineraryStop[] = answer.placeSlugs
          .map((slug) => bySlug.get(slug))
          .filter((p): p is Poi => Boolean(p))
          .map((p) => ({
            slot_en: p.category,
            slot_ar: p.category_ar,
            title_en: p.name_en,
            title_ar: p.name_ar,
            desc_en: p.short_description_en,
            desc_ar: p.short_description_ar,
            image_url: p.image_url,
            poi: p,
          }));
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now() + 1}`,
            sender: 'athar',
            text: answer.reply,
            time: nowTime(),
            source: 'ai',
            itinerary: stops,
            followUps: answer.followUps,
          },
        ]);
        setIsQuerying(false);
        return;
      }
    }

    // 2. Offline / fallback: answer help, emergency and transport questions directly, otherwise plan a day
    const intent = buildOfflineIntentReply(trimmed, targetTown, lang, grounded, utilities, pois);
    const reply = intent
      ? { text: intent.text, itinerary: intent.stops ?? [], transitPick: intent.transitPick, followUps: intent.followUps }
      : { ...buildGroundedItinerary(trimmed, targetTown, lang, grounded, opts), followUps: [] as string[] };
    const botMsg: ChatMessage = {
      id: `a-${Date.now() + 1}`,
      sender: 'athar',
      text: reply.text,
      time: nowTime(),
      source: grounded.source,
      itinerary: reply.itinerary,
      transitPick: reply.transitPick,
      followUps: reply.followUps,
      fallbackReason,
    };
    setMessages((prev) => [...prev, botMsg]);
    setIsQuerying(false);
  };

  const voice = useVoiceInput({
    lang,
    onTranscript: (text) => setInput(text),
    onFinalTranscript: (text) => {
      if (text.trim()) {
        void sendMessage(text.trim());
      }
    },
  });

  const renderVoiceboxBanner = () => {
    if (!voice.isListening && !voice.error) return null;
    return (
      <div className="mb-2 athar-fade-up">
        {voice.isListening && (
          <div
            id="guide-voicebox-active"
            className="glass-card-highlight rounded-[20px] px-3.5 py-2.5 flex items-center gap-3"
          >
            <div className="flex items-end gap-0.5 h-6 shrink-0" aria-hidden="true">
              {voice.levels.map((lvl, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-gradient-to-t from-[#B87D1D] to-[#E6B148] transition-all duration-75"
                  style={{ height: `${Math.round(lvl * 22)}px` }}
                />
              ))}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-bold text-[#6E4D14] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#C9512C] animate-pulse" />
                <span>
                  {lang === 'ar'
                    ? 'الاستماع عبر الميكروفون (العربية / الإنجليزية)...'
                    : 'Voicebox Listening (Mic Active)...'}
                </span>
              </div>
              <p className="text-[12px] text-[#352B1D] font-medium truncate mt-0.5">
                {voice.interimTranscript ||
                  (lang === 'ar'
                    ? `تحدث الآن: مثلاً «خطّط لي يوماً في ${townLabel}»`
                    : `Speak now: e.g. "Plan a relaxed day in ${town}"`)}
              </p>
            </div>
            <button
              id="guide-voicebox-stop"
              type="button"
              onClick={voice.stopListening}
              className="sos-pill w-8 h-8 rounded-full flex items-center justify-center shrink-0"
              aria-label="Stop listening"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          </div>
        )}

        {voice.error && !voice.isListening && (
          <div
            id="guide-voicebox-error"
            className="glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2 text-[11.5px] text-[#6E4418] border border-[#E2BA76]/70"
          >
            <MicOff className="w-3.5 h-3.5 text-[#B4631E] shrink-0" />
            <span className="flex-1 leading-snug">{voice.error}</span>
            <button
              type="button"
              onClick={voice.clearError}
              className="p-0.5 text-[#7A6343] hover:text-[#352B1D]"
              aria-label="Dismiss voice message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  useEffect(() => {
    if (guideSeedPrompt) {
      void sendMessage(guideSeedPrompt);
      clearGuideSeedPrompt();
    }
  }, [guideSeedPrompt]);

  const handleSaveItineraryToTrips = () => {
    const refCode = `ATH-${town === 'Liwa' ? 'LIW' : 'ALN'}-${Math.floor(1000 + Math.random() * 9000)}`;
    addBooking({
      reference: refCode,
      destination_en: `${town}, UAE (Athar Guide Plan)`,
      destination_ar: `${town === 'Liwa' ? 'ليوا' : 'العين'}، الإمارات (خطة دليل أثر)`,
      dates_en: 'This Weekend · 1-Day Itinerary',
      dates_ar: 'نهاية الأسبوع · جدول يوم واحد',
      travellers_en: '2 Adults',
      travellers_ar: 'بالغان (2)',
      stay_en: town === 'Liwa' ? 'Liwa Desert Camp' : 'Al Ain Rotana Hotel',
      stay_ar: town === 'Liwa' ? 'مخيم صحراء ليوا' : 'فندق روتانا العين',
      transport_en: town === 'Liwa' ? 'Etihad Rail + Feeder Bus 652' : 'Intercity Bus X90',
      transport_ar: town === 'Liwa' ? 'قطار الاتحاد + حافلة 652' : 'حافلة بين المدن X90',
      totalAed: town === 'Liwa' ? 120 : 65,
      createdAt: Date.now(),
    });
    setSavedNotice(true);
    setTimeout(() => setActiveTab('trips'), 900);
  };

  // =========================================================================
  // GUIDE HOME (Page 16 — "How can I help?") when no messages yet
  // =========================================================================
  if (messages.length === 0) {
    const promptIcons = [Calendar, Tent, Utensils, Sparkles];
    return (
      <div className="pb-28 min-h-[calc(100dvh-20px)] flex flex-col">
        <AtharBrandHeader subtitleMode="tagline" />

        <div className="relative flex-1 flex flex-col justify-between">
          <div className="relative px-4 pt-2 pb-4 text-center athar-fade-up">
            {/* Exact Page 16 4-point calligraphic golden star */}
            <svg viewBox="0 0 36 36" fill="none" className="w-9 h-9 mx-auto mb-1.5" aria-hidden="true">
              <path
                d="M18 3 C18.8 12.2, 23.8 17.2, 33 18 C23.8 18.8, 18.8 23.8, 18 33 C17.2 23.8, 12.2 18.8, 3 18 C12.2 17.2, 17.2 12.2, 18 3 Z"
                stroke="#C59234"
                strokeWidth="1.9"
                strokeLinejoin="round"
                fill="rgba(247, 224, 156, 0.25)"
              />
            </svg>
            <h1 className="text-[31px] font-extrabold text-[#363A1F] tracking-tight leading-tight">
              {copy.guide.howCanIHelp}
            </h1>
            <p className="text-sm text-[#66604A] font-medium mt-1">
              {copy.guide.askAnythingAbout} {townLabel}.
            </p>
          </div>

          <div className="relative px-4 space-y-2.5">
            <div className="absolute -top-16 inset-x-0 h-56 overflow-hidden pointer-events-none opacity-85">
              <img
                src={townBannerUrl || (town === 'Liwa' ? IMAGES.dunes : IMAGES.fort)}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                style={{
                  maskImage: 'linear-gradient(180deg, transparent 0%, black 35%, black 65%, transparent 100%)',
                  WebkitMaskImage:
                    'linear-gradient(180deg, transparent 0%, black 35%, black 65%, transparent 100%)',
                }}
              />
            </div>

            <div className="relative z-10 space-y-2.5 pt-10">
              {copy.guide.prompts.map((prompt, idx) => {
                const Icon = promptIcons[idx % promptIcons.length];
                return (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="w-full glass-panel athar-card-lift rounded-[24px] px-3.5 py-3 flex items-center gap-3 text-start hover:bg-white/80"
                  >
                    <span className="w-11 h-11 rounded-[15px] bg-gradient-to-br from-[#FFF9E4] via-[#F9E6B2] to-[#F0CE7E] border border-white/90 shadow-[0_4px_12px_rgba(222,176,74,0.3)] flex items-center justify-center text-[#3B3E22] shrink-0">
                      <Icon className="w-5 h-5 stroke-[1.6]" />
                    </span>
                    <span className="flex-1 text-[14.5px] font-semibold text-[#312615] leading-snug">
                      {prompt}
                    </span>
                    <ChevronRight className={`w-4 h-4 text-[#7D6C52] shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                  </button>
                );
              })}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="px-4 pt-4"
          >
            {renderVoiceboxBanner()}
            <div className="glass-panel rounded-full p-1.5 ps-4 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#C28D2E] shrink-0" />
              <input
                id="guide-home-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  voice.isListening
                    ? lang === 'ar'
                      ? 'جارٍ الاستماع...'
                      : 'Listening to your voice...'
                    : copy.guide.inputPlaceholder
                }
                className="flex-1 bg-transparent text-[13.5px] text-[#352B1D] placeholder:text-[#7E6E55] focus:outline-none"
              />
              <button
                id="guide-home-mic-btn"
                type="button"
                onClick={() => void voice.toggleListening()}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                  voice.isListening
                    ? 'gold-pill voice-listening-ring text-[#352A18]'
                    : 'glass-tile text-[#6A5A42] hover:text-[#352B1D]'
                }`}
                aria-label={voice.isListening ? 'Stop microphone' : 'Start microphone voicebox'}
                aria-pressed={voice.isListening}
              >
                {voice.isListening ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
              <button
                id="guide-home-send"
                type="submit"
                className="gold-pill w-10 h-10 rounded-full flex items-center justify-center text-[#352A18]"
                aria-label="Send message"
              >
                <Send className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ACTIVE CHAT & GROUNDED SUPABASE ITINERARY TIMELINE (Page 13)
  // =========================================================================
  return (
    <div className="pb-28 flex flex-col min-h-[calc(100dvh-20px)]">
      <AtharBrandHeader compact subtitleMode="tagline" />

      <div className="px-4 flex-1 flex flex-col space-y-3">
        <div className="glass-panel rounded-[22px] px-3.5 py-2.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMessages([])}
            className="glass-tile w-8 h-8 rounded-full flex items-center justify-center text-[#4C3E2A] shrink-0"
            aria-label="New conversation"
          >
            <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-sm text-[#312615] leading-tight">{copy.guide.guideTitle}</div>
            <div className="text-[11px] text-[#6B5B44] truncate">{copy.guide.groundedBadge}</div>
          </div>
        </div>

        <div className="flex-1 space-y-3">
          {messages.map((msg) =>
            msg.sender === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="gold-pill max-w-[84%] rounded-[22px] rounded-ee-md px-4 py-2.5 text-[13.5px] font-semibold text-[#312614]">
                  <p className="leading-snug">{msg.text}</p>
                  <div className="flex items-center justify-end gap-1 mt-1 text-[10px] text-[#6D5324]">
                    <span>{msg.time}</span>
                    <CheckCheck className="w-3 h-3" />
                  </div>
                </div>
              </div>
            ) : (
              <div key={msg.id} className="glass-panel rounded-[26px] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-full bg-[#FCF6E8] border border-white flex items-center justify-center">
                      <AtharDuneMark className="w-5 h-3" />
                    </span>
                    <span className="font-bold text-xs text-[#362B19]">Athar</span>
                    <span className="text-[10.5px] text-[#7D6C53]">{msg.time}</span>
                  </div>
                  <span className="rounded-full bg-[#EDF3E4] border border-[#C3D2A5] px-2 py-0.5 text-[9.5px] font-bold text-[#3C5022]">
                    {msg.source === 'ai'
                      ? lang === 'ar'
                        ? 'ذكاء اصطناعي · بيانات أثر'
                        : 'AI · Athar data'
                      : msg.source === 'supabase'
                        ? lang === 'ar'
                          ? 'بيانات مباشرة'
                          : 'Live data'
                        : lang === 'ar'
                          ? 'بيانات محفوظة'
                          : 'Saved data'}
                  </span>
                </div>

                {msg.fallbackReason && (
                  <p className="guide-fallback-note flex items-center gap-1.5 text-[11px] font-semibold text-[#7A5A1E]">
                    <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {msg.fallbackReason === 'offline' ? copy.guide.fallbackOffline : copy.guide.fallbackUnavailable}
                  </p>
                )}
                <p className="text-[13px] text-[#3F3320] leading-relaxed whitespace-pre-line">{msg.text}</p>

                {/* Structured Morning / Midday / Afternoon / Sunset Timeline Card matching Page 13 */}
                {msg.itinerary && msg.itinerary.length > 0 && (
                  <div className="glass-tile rounded-[22px] p-2.5 space-y-2 relative">
                    {/* Continuous vertical golden timeline rail connecting nodes (Page 13) */}
                    {msg.itinerary.length > 1 && (
                      <div
                        aria-hidden="true"
                        className="absolute start-[17px] top-9 bottom-9 w-[1.5px] bg-gradient-to-b from-[#C8963A] via-[#C8963A]/60 to-[#C8963A]/35 pointer-events-none"
                      />
                    )}
                    {msg.itinerary.map((stop, idx) => (
                      <div
                        key={`${msg.id}-${idx}`}
                        {...activateProps(() => stop.poi && setSelectedPoi(stop.poi))}
                        className="relative flex items-center gap-2.5 p-1.5 rounded-[16px] hover:bg-white/45 transition cursor-pointer"
                      >
                        <div className="relative z-10 flex flex-col items-center self-stretch justify-center w-4 shrink-0">
                          {idx === 0 ? (
                            <span className="w-3.5 h-3.5 rounded-full border-2 border-[#B38735] bg-[#FCF8EF] flex items-center justify-center shadow-sm">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#B38735]" />
                            </span>
                          ) : (
                            <span className="w-3 h-3 rounded-full border-[1.8px] border-[#B38735] bg-[#FCF8EF]" />
                          )}
                        </div>

                        <div className="w-16 h-14 rounded-[12px] overflow-hidden shrink-0 border border-white/80 shadow-sm">
                          <img
                            src={stop.image_url}
                            alt={lang === 'ar' ? stop.title_ar : stop.title_en}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10.5px] font-bold text-[#6E6034]">
                              {lang === 'ar' ? stop.slot_ar : stop.slot_en}
                            </span>
                            {stop.poi && <VehicleTierPill tier={stop.poi.vehicle_tier} lang={lang} />}
                          </div>
                          <div className="text-[13px] font-bold text-[#312615] truncate mt-0.5">
                            {lang === 'ar' ? stop.title_ar : stop.title_en}
                          </div>
                          <p className="text-[11px] text-[#64553F] line-clamp-2 leading-snug">
                            {lang === 'ar' ? stop.desc_ar : stop.desc_en}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Grounded Transit Route Card from Supabase `transit_routes` */}
                {msg.transitPick && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('trips')}
                    className="w-full text-start rounded-[18px] bg-[#EFE9D6]/85 border border-white/80 p-2.5 flex items-center gap-2.5 hover:bg-white/70 transition"
                  >
                    <span className="w-9 h-9 rounded-xl bg-[#F5DBA0] flex items-center justify-center text-[#5B4112] shrink-0">
                      {msg.transitPick.route_type === 'Etihad Rail' ? (
                        <TrainFront className="w-4 h-4" />
                      ) : (
                        <Bus className="w-4 h-4" />
                      )}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#6D5B34]">
                        {lang === 'ar' ? 'كيف تصل بدون دفع رباعي' : 'Getting There Without a 4×4'}
                      </div>
                      <div className="text-xs font-bold text-[#312615] truncate">
                        {lang === 'ar' ? msg.transitPick.title_ar : msg.transitPick.title_en}
                      </div>
                      <div className="text-[10.5px] text-[#5F503A] truncate">
                        {msg.transitPick.departure_time && msg.transitPick.arrival_time
                          ? `${msg.transitPick.departure_time} → ${msg.transitPick.arrival_time} · `
                          : ''}
                        AED {msg.transitPick.price_aed}
                        {msg.transitPick.connections_en
                          ? ` · ${lang === 'ar' ? msg.transitPick.connections_ar : msg.transitPick.connections_en}`
                          : ''}
                      </div>
                    </div>
                    <ChevronRight className={`w-4 h-4 text-[#7D6C52] shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                  </button>
                )}

                {msg.followUps && msg.followUps.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.followUps.map((f) => (
                      <button
                        key={f}
                        type="button"
                        disabled={isQuerying}
                        onClick={() => void sendMessage(f)}
                        className="glass-tile rounded-full px-3 py-1.5 text-[11.5px] font-semibold text-[#4D3F2A] text-start disabled:opacity-60"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          )}

          {isQuerying && (
            <div className="glass-panel rounded-[22px] p-3.5 flex items-center gap-2.5 text-xs font-semibold text-[#5E4F39]">
              <Loader2 className="w-4 h-4 animate-spin text-[#B68227]" />
              <span>
                {lang === 'ar'
                  ? 'جارٍ البحث في بيانات أثر...'
                  : 'Searching Athar places & transit routes...'}
              </span>
            </div>
          )}
        </div>

        {/* 3 Quick Refinement Chips matching Page 13 */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          <button
            type="button"
            onClick={() =>
              void sendMessage(
                lang === 'ar' ? `أضف محطات طعام في ${townLabel}` : `Add local food stops in ${townLabel}`,
                { extraFood: true }
              )
            }
            className="shrink-0 glass-tile rounded-full px-3 py-2 text-[11.5px] font-semibold text-[#3C301E] inline-flex items-center gap-1.5 active:scale-95"
          >
            <Utensils className="w-3.5 h-3.5 text-[#8A6728]" />
            <span>{copy.guide.addFoodStops}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void sendMessage(
                lang === 'ar'
                  ? `اجعل الجدول مناسباً للعائلات وسيارات الصالون في ${townLabel}`
                  : `Make it family-friendly and sedan-safe in ${townLabel}`,
                { familyOnly: true }
              )
            }
            className="shrink-0 glass-tile rounded-full px-3 py-2 text-[11.5px] font-semibold text-[#3C301E] inline-flex items-center gap-1.5 active:scale-95"
          >
            <Users className="w-3.5 h-3.5 text-[#8A6728]" />
            <span>{copy.guide.makeFamilyFriendly}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveItineraryToTrips}
            className="shrink-0 glass-tile rounded-full px-3 py-2 text-[11.5px] font-semibold text-[#3C301E] inline-flex items-center gap-1.5 active:scale-95"
          >
            {savedNotice ? (
              <Check className="w-3.5 h-3.5 text-[#4F6B28]" />
            ) : (
              <Bookmark className="w-3.5 h-3.5 text-[#8A6728]" />
            )}
            <span>{savedNotice ? copy.guide.savedToTrips : copy.guide.saveToTrips}</span>
          </button>
        </div>

        <div>
          {renderVoiceboxBanner()}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="glass-panel rounded-full p-1.5 ps-2 flex items-center gap-2"
          >
            <button
              id="guide-chat-mic-btn"
              type="button"
              onClick={() => void voice.toggleListening()}
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition ${
                voice.isListening
                  ? 'gold-pill voice-listening-ring text-[#352A18]'
                  : 'glass-tile text-[#7D6C52] hover:text-[#352B1D]'
              }`}
              aria-label={voice.isListening ? 'Stop microphone' : 'Start microphone voicebox'}
              aria-pressed={voice.isListening}
            >
              {voice.isListening ? (
                <Square className="w-3 h-3 fill-current" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                voice.isListening
                  ? lang === 'ar'
                    ? 'جارٍ الاستماع...'
                    : 'Listening to your voice...'
                  : copy.guide.inputPlaceholder
              }
              className="flex-1 bg-transparent text-[13px] text-[#352B1D] placeholder:text-[#7F6E56] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isQuerying}
              className="gold-pill w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-60"
              aria-label="Send"
            >
              <Send className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
