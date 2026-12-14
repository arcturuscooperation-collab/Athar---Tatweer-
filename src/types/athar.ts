export type Language = 'en' | 'ar';
export type Town =
  | 'Liwa'
  | 'Al Ain'
  | 'Abu Dhabi'
  | 'Dubai'
  | 'Sharjah'
  | 'Fujairah'
  | 'Ras Al Khaimah'
  | 'Ajman'
  | 'Umm Al Quwain';
export type TabId = 'trips' | 'souq' | 'explore' | 'guide' | 'sos';
export type ExploreSubView = 'overview' | 'places' | 'map' | 'heritage' | 'food' | 'live';
export type ProvenanceBadge = 'Verified' | 'Private Farm Boundary' | 'Unconfirmed';
/** 'Unknown' = no crowd report yet; never shown as a real level. */
export type CrowdStatus = 'Unknown' | 'Quiet' | 'Moderate' | 'Busy';
/** 0 = road access not yet surveyed. Never treat 0 as sedan-safe. */
export type VehicleTier = 0 | 1 | 2 | 3 | 4;

export interface PlaceMetadata {
  id?: string;
  osm_id: string | null;
  place_slug: string;
  name_en: string;
  name_ar: string;
  town: Town;
  town_ar: string;
  category: string;
  provenance_badge: ProvenanceBadge;
  provenance_note_en: string | null;
  provenance_note_ar: string | null;
  vehicle_tier: VehicleTier;
  crowd_status: CrowdStatus;
  step_free: boolean;
  ramp_slope: string;
  ramp_slope_ar: string;
  terrain_type: string;
  terrain_type_ar: string;
  shaded_retreat: boolean;
  accessibility_notes_en: string | null;
  accessibility_notes_ar: string | null;
  lat: number | null;
  lng: number | null;
}

export interface RestaurantMenuItem {
  name_en: string;
  name_ar: string;
  desc_en?: string;
  desc_ar?: string;
  price_aed: number;
  category?: string;
}

export interface PlacePhoto {
  url: string;
  attribution?: string | null;
  category?: string | null;
  photoName?: string | null;
}

export interface PlaceReview {
  author: string;
  rating: number | null;
  text: string;
  relativeTime?: string | null;
}

export type PoiDataSource =
  | 'google_places'
  | 'serpapi_google_maps'
  | 'osm'
  | 'supabase'
  | 'fallback';

export interface Poi {
  id?: string;
  osm_id?: string | null;
  google_place_id?: string | null;
  serpapi_data_id?: string | null;
  slug: string;
  data_source?: PoiDataSource;
  name_en: string;
  name_ar: string;
  town: Town;
  town_ar: string;
  category: string;
  category_ar: string;
  short_description_en: string;
  short_description_ar: string;
  description_en: string;
  description_ar: string;
  editorial_summary?: string | null;
  address_en?: string | null;
  address_ar?: string | null;
  google_maps_url?: string | null;
  website_url?: string | null;
  menu_url?: string | null;
  menu?: RestaurantMenuItem[];
  photos?: PlacePhoto[];
  menu_photos?: PlacePhoto[];
  reviews?: PlaceReview[];
  open_now?: boolean | null;
  opening_hours_weekdays?: string[];
  photo_attribution?: string | null;
  fetched_at?: string | null;
  /** True when the place comes from the snapshot built into the app rather than a live fetch. */
  from_bundled_snapshot?: boolean;
  provenance_badge: ProvenanceBadge;
  provenance_note_en: string | null;
  provenance_note_ar: string | null;
  vehicle_tier: VehicleTier;
  vehicle_tier_label_en: string;
  vehicle_tier_label_ar: string;
  crowd_status: CrowdStatus;
  entry_fee: string;
  entry_fee_ar: string;
  entry_fee_aed: number;
  hours: string;
  hours_ar: string;
  best_time_to_visit: string;
  best_time_to_visit_ar: string;
  lat: number;
  lng: number;
  step_free: boolean;
  ramp_slope: string;
  ramp_slope_ar: string;
  terrain_type: string;
  terrain_type_ar: string;
  shaded_retreat: boolean;
  accessibility_notes_en: string | null;
  accessibility_notes_ar: string | null;
  rating: number | null;
  review_count: number;
  price_level: string | null;
  cuisine_en: string | null;
  cuisine_ar: string | null;
  whatsapp_number: string | null;
  phone_number: string | null;
  image_url: string;
  family_friendly: boolean;
  near_rail_station: boolean;
  is_heritage_story: boolean;
  heritage_story_title_en: string | null;
  heritage_story_title_ar: string | null;
  heritage_story_en: string | null;
  heritage_story_ar: string | null;
  is_happening_now: boolean;
  activity_title_en: string | null;
  activity_title_ar: string | null;
  activity_time_en: string | null;
  activity_time_ar: string | null;
  is_stargazing_spot: boolean;
  bortle_class: number | null;
  recommended_sunset_exit_mins: number;
  tags: string[];
}

export type UtilityType =
  | 'ADNOC Fuel'
  | 'Tyre Inflation Bay'
  | 'SEHA Hospital'
  | 'Civil Defence'
  | 'Police Station';

export interface DesertUtility {
  slug: string;
  data_source?: PoiDataSource;
  google_place_id?: string | null;
  google_maps_url?: string | null;
  open_now?: boolean | null;
  name_en: string;
  name_ar: string;
  town: Town;
  town_ar: string;
  utility_type: UtilityType;
  utility_type_ar: string;
  address_en: string;
  address_ar: string;
  lat: number;
  lng: number;
  phone_number: string;
  emergency_number: string | null;
  open_24h: boolean;
  hours_en: string;
  hours_ar: string;
  has_tyre_air: boolean;
  has_ev_charger: boolean;
  has_trauma_er: boolean;
  notes_en: string | null;
  notes_ar: string | null;
  vehicle_tier: VehicleTier;
}

export interface SouqStore {
  slug: string;
  /** When this listing was fetched from Google (absent for curated stores). */
  fetched_at?: string | null;
  /** True when the listing comes from the snapshot built into the app rather than a live fetch. */
  from_bundled_snapshot?: boolean;
  poi_id: string | null;
  data_source?: PoiDataSource;
  google_place_id?: string | null;
  google_maps_url?: string | null;
  website_url?: string | null;
  photos?: PlacePhoto[];
  open_now?: boolean | null;
  name_en: string;
  name_ar: string;
  town: Town;
  town_ar: string;
  category: 'Crafts' | 'Dates and Sweets' | 'Perfume' | 'Clothing' | 'Food';
  category_ar: string;
  description_en: string;
  description_ar: string;
  phone_number: string | null;
  whatsapp_number: string | null;
  whatsapp_prefill_en: string;
  whatsapp_prefill_ar: string;
  provenance_badge: ProvenanceBadge;
  crowd_status: CrowdStatus;
  rating: number | null;
  review_count: number;
  hours: string;
  hours_ar: string;
  is_open: boolean;
  lat: number;
  lng: number;
  image_url: string;
}

export interface SouqItem {
  store_slug: string;
  slug: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  price_aed: number;
  unit_en: string;
  unit_ar: string;
  in_stock: boolean;
  is_featured: boolean;
  whatsapp_order_text_en: string;
  whatsapp_order_text_ar: string;
  image_url: string;
}

export interface TransitRoute {
  slug: string;
  data_source?: PoiDataSource;
  google_place_id?: string | null;
  google_maps_url?: string | null;
  website_url?: string | null;
  photos?: PlacePhoto[];
  town: Town;
  town_ar: string;
  route_type: 'Etihad Rail' | 'Intercity Bus' | 'Feeder Bus' | 'Shuttle' | 'Taxi' | 'Stay';
  route_type_ar: string;
  route_code: string | null;
  title_en: string;
  title_ar: string;
  operator_en: string;
  operator_ar: string;
  origin_en: string | null;
  origin_ar: string | null;
  destination_en: string;
  destination_ar: string;
  departure_time: string | null;
  arrival_time: string | null;
  duration_en: string | null;
  duration_ar: string | null;
  frequency_en: string | null;
  frequency_ar: string | null;
  connections_en: string | null;
  connections_ar: string | null;
  price_aed: number;
  price_unit_en: string;
  price_unit_ar: string;
  wheelchair_accessible: boolean;
  no_4x4_required: boolean;
  stay_category_en: string | null;
  stay_category_ar: string | null;
  rating: number | null;
  review_count: number;
  family_friendly: boolean;
  distance_to_landmark_en: string | null;
  distance_to_landmark_ar: string | null;
  lat: number | null;
  lng: number | null;
  whatsapp_number: string | null;
  booking_notes_en: string | null;
  booking_notes_ar: string | null;
  image_url: string;
}

export interface SavedItem {
  id: string;
  kind: 'store' | 'place' | 'restaurant';
  slug: string;
  title_en: string;
  title_ar: string;
  subtitle_en: string;
  subtitle_ar: string;
  location_en: string;
  location_ar: string;
  image_url: string;
  whatsapp_number?: string | null;
  lat?: number;
  lng?: number;
  savedAt: number;
}

export interface TripBooking {
  reference: string;
  destination_en: string;
  destination_ar: string;
  dates_en: string;
  dates_ar: string;
  travellers_en: string;
  travellers_ar: string;
  stay_en: string;
  stay_ar: string;
  transport_en: string;
  transport_ar: string;
  totalAed: number;
  createdAt: number;
  /** Google Maps page where the stay can actually be booked (Athar itself books nothing). */
  stay_google_url?: string | null;
}
