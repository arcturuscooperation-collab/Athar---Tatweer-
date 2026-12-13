import seedRaw from './atharSeed.json';
import { resolveImage } from './images';
import type {
  DesertUtility,
  Poi,
  SouqItem,
  SouqStore,
  Town,
  TransitRoute,
} from '../types/athar';

interface SeedBundle {
  pois: Poi[];
  desert_utilities: DesertUtility[];
  souq_stores: SouqStore[];
  souq_items: SouqItem[];
  transit_routes: TransitRoute[];
}

const seed = seedRaw as unknown as SeedBundle;

// Real UAE intercity & desert feeder routes (aligned with supabase/setup.sql)
const REAL_UAE_TRANSIT_SEED: TransitRoute[] = [
  {
    slug: 'darb-bus-652-mezairaa-al-mariyah',
    town: 'Liwa',
    town_ar: 'ليوا',
    route_type: 'Feeder Bus',
    route_type_ar: 'حافلة مغذية',
    route_code: '652',
    title_en: "Abu Dhabi DARB Bus 652 — Mezaira'a to Al Mariyah",
    title_ar: 'حافلة درب 652 — مزيرعة إلى المارية',
    operator_en: 'Abu Dhabi Mobility (DARB / ITC)',
    operator_ar: 'أبوظبي للتنقل (درب)',
    origin_en: "Mezaira'a Bus Station, Liwa",
    origin_ar: 'محطة حافلات مزيرعة، ليوا',
    destination_en: 'Al Mariyah & Eastern Liwa Crescent',
    destination_ar: 'المارية والهلال الشرقي لليوا',
    departure_time: '07:00',
    arrival_time: '07:40',
    duration_en: '40m',
    duration_ar: '40 دقيقة',
    frequency_en: 'Every 60–90 min (06:00 – 22:00)',
    frequency_ar: 'كل 60–90 دقيقة (06:00 – 22:00)',
    connections_en: 'Connects at Mezaira’a with DARB 660, 664 & Etihad Rail Al Dhafra corridor.',
    connections_ar: 'ترتبط في مزيرعة بحافلات درب 660 و664 وممر قطار الاتحاد.',
    price_aed: 5,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 23.1365,
    lng: 53.7848,
    whatsapp_number: null,
    booking_notes_en: 'Hafilat card accepted; low-floor wheelchair ramp.',
    booking_notes_ar: 'تقبل بطاقة حافلات؛ حافلة منخفضة الأرضية لأصحاب الهمم.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'darb-bus-660-madinat-zayed-liwa',
    town: 'Liwa',
    town_ar: 'ليوا',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة إقليمية',
    route_code: '660',
    title_en: "Abu Dhabi DARB Bus 660 — Madinat Zayed to Liwa (Mezaira'a)",
    title_ar: 'حافلة درب 660 — مدينة زايد إلى ليوا (مزيرعة)',
    operator_en: 'Abu Dhabi Mobility (DARB / ITC)',
    operator_ar: 'أبوظبي للتنقل (درب)',
    origin_en: 'Madinat Zayed Central Bus Station',
    origin_ar: 'محطة حافلات مدينة زايد المركزية',
    destination_en: "Mezaira'a Bus Station, Liwa",
    destination_ar: 'محطة حافلات مزيرعة، ليوا',
    departure_time: '08:00',
    arrival_time: '08:50',
    duration_en: '50m',
    duration_ar: '50 دقيقة',
    frequency_en: 'Every 60 min (06:00 – 22:30)',
    frequency_ar: 'كل 60 دقيقة (06:00 – 22:30)',
    connections_en: 'Primary Al Dhafra corridor linking Etihad Rail & Abu Dhabi buses into Liwa.',
    connections_ar: 'الخط الرئيسي في الظفرة لربط قطار الاتحاد وحافلات أبوظبي بواحة ليوا.',
    price_aed: 10,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 23.6522,
    lng: 53.7052,
    whatsapp_number: null,
    booking_notes_en: 'Hafilat card accepted; zero 4x4 required.',
    booking_notes_ar: 'تقبل بطاقة حافلات؛ لا حاجة لسيارة دفع رباعي.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'darb-bus-664-madinat-zayed-al-dhafra-festival',
    town: 'Liwa',
    town_ar: 'ليوا',
    route_type: 'Feeder Bus',
    route_type_ar: 'حافلة مهرجان مغذية',
    route_code: '664',
    title_en: 'Abu Dhabi DARB Bus 664 — Madinat Zayed to Al Dhafra Festival',
    title_ar: 'حافلة درب 664 — مدينة زايد إلى مهرجان الظفرة',
    operator_en: 'Abu Dhabi Mobility (DARB / ITC)',
    operator_ar: 'أبوظبي للتنقل (درب)',
    origin_en: 'Madinat Zayed Bus Station',
    origin_ar: 'محطة حافلات مدينة زايد',
    destination_en: 'Al Dhafra Festival Grounds & Liwa Souq',
    destination_ar: 'موقع مهرجان الظفرة وسوق ليوا',
    departure_time: '08:30',
    arrival_time: '09:05',
    duration_en: '35m',
    duration_ar: '35 دقيقة',
    frequency_en: 'Every 30–45 min (08:00 – 23:00)',
    frequency_ar: 'كل 30–45 دقيقة (08:00 – 23:00)',
    connections_en: 'Direct festival link from Madinat Zayed & Bus 660.',
    connections_ar: 'ربط مباشر من مدينة زايد والحافلة 660 إلى بوابات المهرجان.',
    price_aed: 5,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 23.621,
    lng: 53.6815,
    whatsapp_number: null,
    booking_notes_en: 'Low-floor wheelchair-accessible DARB coach.',
    booking_notes_ar: 'حافلة درب منخفضة الأرضية مهيأة للكراسي المتحركة.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'rta-bus-e100-dubai-abu-dhabi',
    town: 'Abu Dhabi',
    town_ar: 'أبوظبي',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة بين الإمارات',
    route_code: 'E100',
    title_en: 'Dubai RTA Bus E100 — Al Ghubaiba (Dubai) to Abu Dhabi',
    title_ar: 'حافلة هيئة الطرق E100 — الغبيبة (دبي) إلى أبوظبي',
    operator_en: 'RTA Dubai',
    operator_ar: 'هيئة الطرق والمواصلات – دبي',
    origin_en: 'Al Ghubaiba Bus Station, Dubai',
    origin_ar: 'محطة الغبيبة، دبي',
    destination_en: 'Abu Dhabi Central Bus Station',
    destination_ar: 'محطة حافلات أبوظبي المركزية',
    departure_time: '06:30',
    arrival_time: '08:30',
    duration_en: '2h 00m',
    duration_ar: 'ساعتان',
    frequency_en: 'Every 20 min (04:30 – 00:00)',
    frequency_ar: 'كل 20 دقيقة (04:30 – 00:00)',
    connections_en: 'Links Dubai Metro to Abu Dhabi Central for X90 (Al Ain) & Liwa buses.',
    connections_ar: 'تربط مترو دبي بمحطة أبوظبي المركزية للانطلاق نحو العين وليوا.',
    price_aed: 25,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 24.4706,
    lng: 54.3773,
    whatsapp_number: null,
    booking_notes_en: 'Nol card accepted; priority PoD seating.',
    booking_notes_ar: 'تقبل بطاقة نول؛ مقاعد مخصصة لأصحاب الهمم.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'rta-bus-e101-ibn-battuta-abu-dhabi',
    town: 'Dubai',
    town_ar: 'دبي',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة بين الإمارات',
    route_code: 'E101',
    title_en: 'Dubai RTA Bus E101 — Ibn Battuta (Dubai) to Abu Dhabi',
    title_ar: 'حافلة هيئة الطرق E101 — ابن بطوطة (دبي) إلى أبوظبي',
    operator_en: 'RTA Dubai',
    operator_ar: 'هيئة الطرق والمواصلات – دبي',
    origin_en: 'Ibn Battuta Metro, Dubai',
    origin_ar: 'محطة مترو ابن بطوطة، دبي',
    destination_en: 'Abu Dhabi Central Bus Station',
    destination_ar: 'محطة حافلات أبوظبي المركزية',
    departure_time: '07:00',
    arrival_time: '08:25',
    duration_en: '1h 25m',
    duration_ar: 'ساعة و25 دقيقة',
    frequency_en: 'Every 20–30 min (04:45 – 23:15)',
    frequency_ar: 'كل 20–30 دقيقة (04:45 – 23:15)',
    connections_en: 'Direct Red Line Metro link into Abu Dhabi & Al Dhafra/Al Ain buses.',
    connections_ar: 'ربط مباشر من الخط الأحمر لمترو دبي نحو أبوظبي والعين وليوا.',
    price_aed: 25,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 25.0419,
    lng: 55.1173,
    whatsapp_number: null,
    booking_notes_en: 'Nol card accepted; wheelchair ramp equipped.',
    booking_notes_ar: 'تقبل بطاقة نول؛ مزودة بمنحدر لأصحاب الهمم.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'rta-bus-e303-dubai-sharjah',
    town: 'Sharjah',
    town_ar: 'الشارقة',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة بين الإمارات',
    route_code: 'E303',
    title_en: 'RTA Intercity Bus E303 — Union (Dubai) to Al Jubail (Sharjah)',
    title_ar: 'حافلة E303 — الاتحاد (دبي) إلى الجبيل (الشارقة)',
    operator_en: 'RTA Dubai / SRTA',
    operator_ar: 'هيئة الطرق والمواصلات / مواصلات الشارقة',
    origin_en: 'Union Square, Dubai',
    origin_ar: 'ميدان الاتحاد، دبي',
    destination_en: 'Al Jubail Bus Station, Sharjah',
    destination_ar: 'محطة الجبيل، الشارقة',
    departure_time: '07:15',
    arrival_time: '08:00',
    duration_en: '45m',
    duration_ar: '45 دقيقة',
    frequency_en: 'Every 15–20 min',
    frequency_ar: 'كل 15–20 دقيقة',
    connections_en: 'Walking distance to Heart of Sharjah & Souq Al Arsah.',
    connections_ar: 'على مسافة مشي من قلب الشارقة وسوق العرصة.',
    price_aed: 12,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 25.351,
    lng: 55.3802,
    whatsapp_number: null,
    booking_notes_en: 'Nol card accepted.',
    booking_notes_ar: 'تقبل بطاقة نول.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'rta-bus-e700-dubai-fujairah',
    town: 'Fujairah',
    town_ar: 'الفجيرة',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة بين الإمارات',
    route_code: 'E700',
    title_en: 'RTA Intercity Bus E700 — Union (Dubai) to Fujairah',
    title_ar: 'حافلة E700 — الاتحاد (دبي) إلى الفجيرة',
    operator_en: 'RTA Dubai',
    operator_ar: 'هيئة الطرق والمواصلات – دبي',
    origin_en: 'Union Square, Dubai',
    origin_ar: 'ميدان الاتحاد، دبي',
    destination_en: 'Fujairah Central Bus Station',
    destination_ar: 'محطة الفجيرة المركزية',
    departure_time: '07:30',
    arrival_time: '09:30',
    duration_en: '2h 00m',
    duration_ar: 'ساعتان',
    frequency_en: 'Every 60 min',
    frequency_ar: 'كل 60 دقيقة',
    connections_en: 'Direct mountain crossing to Fujairah Fort & Corniche.',
    connections_ar: 'رحلة مباشرة عبر الجبال إلى قلعة الفجيرة والكورنيش.',
    price_aed: 25,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 25.1288,
    lng: 56.3265,
    whatsapp_number: null,
    booking_notes_en: 'Nol card accepted.',
    booking_notes_ar: 'تقبل بطاقة نول.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'rakta-bus-dubai-ras-al-khaimah',
    town: 'Ras Al Khaimah',
    town_ar: 'رأس الخيمة',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة بين الإمارات',
    route_code: 'RAK-DXB',
    title_en: 'RAKTA Intercity Coach — Union (Dubai) to Ras Al Khaimah',
    title_ar: 'حافلة هيئة رأس الخيمة — دبي إلى رأس الخيمة',
    operator_en: 'RAK Transport Authority (RAKTA)',
    operator_ar: 'هيئة رأس الخيمة للمواصلات',
    origin_en: 'Union Station, Dubai',
    origin_ar: 'محطة الاتحاد، دبي',
    destination_en: 'Al Hamra Bus Station, RAK',
    destination_ar: 'محطة الحمراء، رأس الخيمة',
    departure_time: '08:00',
    arrival_time: '09:30',
    duration_en: '1h 30m',
    duration_ar: 'ساعة و30 دقيقة',
    frequency_en: 'Every 60 min',
    frequency_ar: 'كل 60 دقيقة',
    connections_en: 'Connects to Dhayah Fort & Jebel Jais shuttle.',
    connections_ar: 'ترتبط بقلعة ضاية وحافلة جبل جيس.',
    price_aed: 27,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 25.7953,
    lng: 55.9432,
    whatsapp_number: null,
    booking_notes_en: 'Sayr app or card payment.',
    booking_notes_ar: 'تطبيق سَير أو الدفع بالبطاقة.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'rta-bus-e400-dubai-ajman',
    town: 'Ajman',
    town_ar: 'عجمان',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة بين الإمارات',
    route_code: 'E400',
    title_en: 'RTA Intercity Bus E400 — Union (Dubai) to Al Musalla (Ajman)',
    title_ar: 'حافلة E400 — الاتحاد (دبي) إلى المصلى (عجمان)',
    operator_en: 'RTA Dubai / Ajman Transport',
    operator_ar: 'هيئة الطرق / مواصلات عجمان',
    origin_en: 'Union Square, Dubai',
    origin_ar: 'ميدان الاتحاد، دبي',
    destination_en: 'Al Musalla Bus Station, Ajman',
    destination_ar: 'محطة المصلى، عجمان',
    departure_time: '07:30',
    arrival_time: '08:20',
    duration_en: '50m',
    duration_ar: '50 دقيقة',
    frequency_en: 'Every 20–30 min',
    frequency_ar: 'كل 20–30 دقيقة',
    connections_en: 'Minutes from Ajman Museum & Corniche.',
    connections_ar: 'دقائق من متحف عجمان والكورنيش.',
    price_aed: 12,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 25.4052,
    lng: 55.4469,
    whatsapp_number: null,
    booking_notes_en: 'Nol card accepted.',
    booking_notes_ar: 'تقبل بطاقة نول.',
    image_url: resolveImage('/images/bus.jpg'),
  },
  {
    slug: 'srta-bus-115-sharjah-umm-al-quwain',
    town: 'Umm Al Quwain',
    town_ar: 'أم القيوين',
    route_type: 'Intercity Bus',
    route_type_ar: 'حافلة بين الإمارات',
    route_code: '115',
    title_en: 'Intercity Bus 115 — Al Jubail (Sharjah) to Umm Al Quwain',
    title_ar: 'الحافلة الإقليمية 115 — الشارقة إلى أم القيوين',
    operator_en: 'SRTA Sharjah',
    operator_ar: 'مواصلات الشارقة',
    origin_en: 'Al Jubail Station, Sharjah',
    origin_ar: 'محطة الجبيل، الشارقة',
    destination_en: 'Umm Al Quwain Central Station',
    destination_ar: 'محطة أم القيوين المركزية',
    departure_time: '08:00',
    arrival_time: '08:50',
    duration_en: '50m',
    duration_ar: '50 دقيقة',
    frequency_en: 'Every 60 min',
    frequency_ar: 'كل 60 دقيقة',
    connections_en: 'Links from Dubai E303 to UAQ Fort & Mangroves.',
    connections_ar: 'ترتبط بحافلة E303 وصولاً لحصن أم القيوين وأشجار القرم.',
    price_aed: 15,
    price_unit_en: 'per trip',
    price_unit_ar: 'للرحلة',
    wheelchair_accessible: true,
    no_4x4_required: true,
    stay_category_en: null,
    stay_category_ar: null,
    rating: null,
    review_count: 0,
    family_friendly: true,
    distance_to_landmark_en: null,
    distance_to_landmark_ar: null,
    lat: 25.5647,
    lng: 55.5552,
    whatsapp_number: null,
    booking_notes_en: 'Sayer card or cash accepted.',
    booking_notes_ar: 'بطاقة ساير أو الدفع النقدي.',
    image_url: resolveImage('/images/bus.jpg'),
  },
];

export const POIS: Poi[] = seed.pois.map((p) => ({ ...p, image_url: resolveImage(p.image_url) }));
export const DESERT_UTILITIES: DesertUtility[] = seed.desert_utilities;
export const SOUQ_STORES: SouqStore[] = seed.souq_stores.map((s) => ({
  ...s,
  image_url: resolveImage(s.image_url),
}));
export const SOUQ_ITEMS: SouqItem[] = seed.souq_items.map((i) => ({
  ...i,
  image_url: resolveImage(i.image_url),
}));

const seedTransitNormalized: TransitRoute[] = seed.transit_routes.map((r) => ({
  ...r,
  image_url: resolveImage(r.image_url),
}));

export const TRANSIT_ROUTES: TransitRoute[] = [
  ...REAL_UAE_TRANSIT_SEED,
  ...seedTransitNormalized.filter(
    (r) => !REAL_UAE_TRANSIT_SEED.some((x) => x.slug === r.slug || (x.route_code && x.route_code === r.route_code && x.town === r.town))
  ),
];

export interface TownMeta {
  id: Town;
  lat: number;
  lng: number;
  zoom: number;
  searchRadiusM: number;
  label_en: string;
  label_ar: string;
  emirate_en: string;
  emirate_ar: string;
  bortleClass: number;
  isDesert: boolean;
}

export const UAE_TOWNS: TownMeta[] = [
  { id: 'Liwa', lat: 23.1333, lng: 53.7833, zoom: 9.8, searchRadiusM: 22000, label_en: 'Liwa', label_ar: 'ليوا', emirate_en: 'Abu Dhabi', emirate_ar: 'أبوظبي', bortleClass: 2, isDesert: true },
  { id: 'Al Ain', lat: 24.212, lng: 55.755, zoom: 11.4, searchRadiusM: 12000, label_en: 'Al Ain', label_ar: 'العين', emirate_en: 'Abu Dhabi', emirate_ar: 'أبوظبي', bortleClass: 3, isDesert: true },
  { id: 'Abu Dhabi', lat: 24.4539, lng: 54.3773, zoom: 11.5, searchRadiusM: 9000, label_en: 'Abu Dhabi', label_ar: 'أبوظبي', emirate_en: 'Abu Dhabi', emirate_ar: 'أبوظبي', bortleClass: 6, isDesert: false },
  { id: 'Dubai', lat: 25.2048, lng: 55.2708, zoom: 11.5, searchRadiusM: 9000, label_en: 'Dubai', label_ar: 'دبي', emirate_en: 'Dubai', emirate_ar: 'دبي', bortleClass: 7, isDesert: false },
  { id: 'Sharjah', lat: 25.3463, lng: 55.4209, zoom: 12.0, searchRadiusM: 8000, label_en: 'Sharjah', label_ar: 'الشارقة', emirate_en: 'Sharjah', emirate_ar: 'الشارقة', bortleClass: 6, isDesert: false },
  { id: 'Fujairah', lat: 25.1288, lng: 56.3265, zoom: 11.8, searchRadiusM: 11000, label_en: 'Fujairah', label_ar: 'الفجيرة', emirate_en: 'Fujairah', emirate_ar: 'الفجيرة', bortleClass: 4, isDesert: false },
  { id: 'Ras Al Khaimah', lat: 25.7953, lng: 55.9432, zoom: 11.4, searchRadiusM: 12000, label_en: 'Ras Al Khaimah', label_ar: 'رأس الخيمة', emirate_en: 'Ras Al Khaimah', emirate_ar: 'رأس الخيمة', bortleClass: 4, isDesert: false },
  { id: 'Ajman', lat: 25.4052, lng: 55.4469, zoom: 12.4, searchRadiusM: 7000, label_en: 'Ajman', label_ar: 'عجمان', emirate_en: 'Ajman', emirate_ar: 'عجمان', bortleClass: 6, isDesert: false },
  { id: 'Umm Al Quwain', lat: 25.5647, lng: 55.5552, zoom: 12.0, searchRadiusM: 9000, label_en: 'Umm Al Quwain', label_ar: 'أم القيوين', emirate_en: 'Umm Al Quwain', emirate_ar: 'أم القيوين', bortleClass: 4, isDesert: false },
];

export const TOWN_COORDS: Record<Town, TownMeta> = UAE_TOWNS.reduce(
  (acc, meta) => {
    acc[meta.id] = meta;
    return acc;
  },
  {} as Record<Town, TownMeta>
);

export interface TownWeather {
  tempC: number;
  feelsLikeC: number;
  condition_en: string;
  condition_ar: string;
  skyCoverPct: number;
  rainChancePct: number;
  visibilityKm: number;
  humidityPct: number;
  uvIndex: number;
  uvLabel_en: string;
  uvLabel_ar: string;
  windKmh: number;
  dustAlert_en: string | null;
  dustAlert_ar: string | null;
  bestOutdoors_en: string;
  bestOutdoors_ar: string;
  sunsetTime: string;
  safeExitMinutesLeft: number;
  stargazingScore: number;
  stargazingLabel_en: string;
  stargazingLabel_ar: string;
  bortleClass: number;
  hourly: { label_en: string; label_ar: string; tempC: number; icon: 'sun' | 'partly' | 'moon' }[];
}

function makeDefaultWeather(
  tempC: number,
  humidityPct: number,
  windKmh: number,
  bortleClass: number,
  sunsetTime: string
): TownWeather {
  const stargazingScore = bortleClass <= 2 ? 9.5 : bortleClass <= 4 ? 8.3 : 6.4;
  return {
    tempC,
    feelsLikeC: tempC + 2,
    condition_en: 'Clear Sky',
    condition_ar: 'سماء صافية',
    skyCoverPct: 8,
    rainChancePct: 0,
    visibilityKm: 12,
    humidityPct,
    uvIndex: 7,
    uvLabel_en: 'High',
    uvLabel_ar: 'مرتفع',
    windKmh,
    dustAlert_en: null,
    dustAlert_ar: null,
    bestOutdoors_en: 'Best time outdoors: after 4:30 PM',
    bestOutdoors_ar: 'أفضل وقت للخروج: بعد 4:30 مساءً',
    sunsetTime,
    safeExitMinutesLeft: 52,
    stargazingScore,
    stargazingLabel_en: bortleClass <= 3 ? 'Exceptional Dark Sky' : 'Clear Coastal Sky',
    stargazingLabel_ar: bortleClass <= 3 ? 'سماء مظلمة استثنائية' : 'سماء ساحلية صافية',
    bortleClass,
    hourly: [
      { label_en: 'Now', label_ar: 'الآن', tempC, icon: 'sun' },
      { label_en: '3 PM', label_ar: '3 م', tempC: tempC + 1, icon: 'sun' },
      { label_en: '4 PM', label_ar: '4 م', tempC, icon: 'sun' },
      { label_en: '5 PM', label_ar: '5 م', tempC: tempC - 2, icon: 'partly' },
      { label_en: '6 PM', label_ar: '6 م', tempC: tempC - 4, icon: 'moon' },
      { label_en: '7 PM', label_ar: '7 م', tempC: tempC - 6, icon: 'moon' },
    ],
  };
}

export const TOWN_WEATHER: Record<Town, TownWeather> = {
  Liwa: makeDefaultWeather(29, 28, 16, 2, '5:42 PM'),
  'Al Ain': makeDefaultWeather(32, 36, 14, 3, '5:34 PM'),
  'Abu Dhabi': makeDefaultWeather(27, 54, 15, 6, '5:38 PM'),
  Dubai: makeDefaultWeather(27, 56, 14, 7, '5:34 PM'),
  Sharjah: makeDefaultWeather(27, 58, 14, 6, '5:33 PM'),
  Fujairah: makeDefaultWeather(26, 62, 13, 4, '5:30 PM'),
  'Ras Al Khaimah': makeDefaultWeather(26, 55, 14, 4, '5:31 PM'),
  Ajman: makeDefaultWeather(27, 57, 14, 6, '5:33 PM'),
  'Umm Al Quwain': makeDefaultWeather(26, 58, 13, 4, '5:32 PM'),
};

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function googleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

export function googleMapsDirectionsUrl(
  destLat: number,
  destLng: number,
  originLat?: number | null,
  originLng?: number | null
): string {
  const params = new URLSearchParams({
    api: '1',
    destination: `${destLat.toFixed(6)},${destLng.toFixed(6)}`,
    travelmode: 'driving',
  });
  if (originLat != null && originLng != null && Number.isFinite(originLat) && Number.isFinite(originLng)) {
    params.set('origin', `${originLat.toFixed(6)},${originLng.toFixed(6)}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function whatsappUrl(phone: string, text: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
