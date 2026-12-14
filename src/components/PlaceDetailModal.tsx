import React, { useEffect, useMemo, useState } from 'react';
import {
  Accessibility,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Heart,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Sparkles,
  Star,
  Ticket,
  UtensilsCrossed,
  X,
  CalendarCheck,
} from 'lucide-react';
import { whatsappNumberFor } from '../lib/whatsapp';
import { googleMapsPlaceUrl } from '../lib/googleBooking';
import { useApp } from '../context/AppContext';
import { googleMapsDirectionsUrl, haversineKm, TOWN_COORDS } from '../data/dataset';
import { IMAGES } from '../data/images';
import { getCopy } from '../i18n/translations';
import {
  fetchGooglePlaceDetails,
  googleMapsMenuSearchUrl,
  googleMapsPlaceSearchUrl,
  pickTodayHours,
  type GooglePlaceLiveDetails,
} from '../services/googlePlacesService';
import {
  dispatchWhatsAppMessage,
  isWhatsAppCloudApiLive,
  type WhatsAppDispatchResult,
} from '../services/whatsappApiService';
import {
  CrowdPill,
  DataSourcePill,
  OpenStatusPill,
  ProvenancePill,
  VehicleTierPill,
} from './Badges';
import { AtharDuneMark } from './AtharBrandHeader';
import type { PlacePhoto, Poi } from '../types/athar';
import { activateProps } from '../lib/activate';

interface PlaceDetailModalProps {
  poi: Poi;
  onClose: () => void;
}

export const PlaceDetailModal: React.FC<PlaceDetailModalProps> = ({ poi, onClose }) => {
  const { lang, isSaved, toggleSavePoi, askAthar, cyclePoiCrowdStatus } = useApp();
  const copy = getCopy(lang);

  const [liveDetails, setLiveDetails] = useState<GooglePlaceLiveDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [lightboxPhoto, setLightboxPhoto] = useState<PlacePhoto | null>(null);
  const [showWeeklyHours, setShowWeeklyHours] = useState(false);
  const [selectedDishIndices, setSelectedDishIndices] = useState<number[]>([]);
  const [waSending, setWaSending] = useState(false);
  const [waResult, setWaResult] = useState<WhatsAppDispatchResult | null>(null);
  const [copiedDirections, setCopiedDirections] = useState(false);

  // Lazily enrich with live Google Place Details (photos, menu photos, open_now, weekly hours, reviews)
  useEffect(() => {
    let cancelled = false;
    setActivePhotoIdx(0);
    setLiveDetails(null);
    setLoadingDetails(true);
    void fetchGooglePlaceDetails(poi)
      .then((res) => {
        if (!cancelled && res) setLiveDetails(res);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });
    return () => {
      cancelled = true;
    };
  }, [poi.slug, poi.google_place_id]);

  const isDining = poi.category === 'Food' || poi.category === 'Cafe';
  const kind = isDining ? 'restaurant' : 'place';
  const saved = isSaved(`${kind}:${poi.slug}`);
  const origin = TOWN_COORDS[poi.town];
  const distKm = Math.max(0.4, haversineKm(origin.lat, origin.lng, poi.lat, poi.lng));
  const driveMins = Math.max(3, Math.round(distKm * 1.35));

  const fallbackImg = isDining ? IMAGES.courtyard : IMAGES.fort;

  // Merge initial POI fields with any freshly fetched live Google Details
  const displayNameAr = liveDetails?.name_ar || poi.name_ar;
  const displayPhone = liveDetails?.phone_number || poi.phone_number;
  // WhatsApp only for a curated WhatsApp number or a UAE mobile; landlines get a Call button instead
  const waNumber = poi.whatsapp_number || whatsappNumberFor({ phone_number: displayPhone });
  const displayWebsite = liveDetails?.website_url || poi.website_url;
  const displayMapsUrl =
    liveDetails?.google_maps_url ||
    poi.google_maps_url ||
    googleMapsPlaceSearchUrl(poi.name_en, poi.town, poi.lat, poi.lng);
  const displayMenuUrl = liveDetails?.menu_url || poi.menu_url;
  const displayOpenNow =
    liveDetails?.open_now !== undefined && liveDetails?.open_now !== null
      ? liveDetails.open_now
      : poi.open_now;
  const displayRating = liveDetails?.rating ?? poi.rating;
  const displayReviewCount = liveDetails?.review_count || poi.review_count || 0;
  const weekdayHours =
    (liveDetails?.weekday_descriptions?.length ? liveDetails.weekday_descriptions : poi.opening_hours_weekdays) ||
    [];
  const displayHours =
    pickTodayHours(weekdayHours) || (lang === 'ar' ? poi.hours_ar : poi.hours);
  const displayDescription =
    (lang === 'en' && (liveDetails?.editorial_summary || poi.editorial_summary)) ||
    (lang === 'ar' ? poi.description_ar : poi.description_en);
  const reviews = (liveDetails?.reviews?.length ? liveDetails.reviews : poi.reviews) || [];

  // Authentic photo gallery ONLY (never pad with unrelated AI stock imagery)
  const venuePhotos = useMemo<PlacePhoto[]>(() => {
    const merged: PlacePhoto[] = [];
    const seen = new Set<string>();
    const push = (ph?: PlacePhoto | null) => {
      if (!ph?.url || seen.has(ph.url)) return;
      seen.add(ph.url);
      merged.push(ph);
    };
    (liveDetails?.photos || []).forEach(push);
    (poi.photos || []).forEach(push);
    if (merged.length === 0 && poi.image_url) {
      push({
        url: poi.image_url,
        attribution: poi.photo_attribution || (poi.data_source === 'google_places' ? 'Google' : null),
      });
    }
    return merged;
  }, [liveDetails?.photos, poi.photos, poi.image_url, poi.photo_attribution, poi.data_source]);

  const menuPhotos = useMemo<PlacePhoto[]>(() => {
    const merged: PlacePhoto[] = [];
    const seen = new Set<string>();
    for (const ph of [...(liveDetails?.menu_photos || []), ...(poi.menu_photos || [])]) {
      if (!ph?.url || seen.has(ph.url)) continue;
      seen.add(ph.url);
      merged.push(ph);
    }
    return merged;
  }, [liveDetails?.menu_photos, poi.menu_photos]);

  const heroPhoto = venuePhotos[activePhotoIdx] || venuePhotos[0];
  const isGoogleBacked =
    poi.data_source === 'google_places' ||
    poi.data_source === 'serpapi_google_maps' ||
    Boolean(liveDetails);

  const menuItems = poi.menu || [];
  const selectedDishes = menuItems.filter((_, idx) => selectedDishIndices.includes(idx));
  const selectedTotalAed = selectedDishes.reduce((sum, item) => sum + item.price_aed, 0);

  const toggleDish = (idx: number) => {
    setSelectedDishIndices((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
    );
    setWaResult(null);
  };

  const handleWhatsAppBooking = async () => {
    const phone = waNumber || '';
    const dishList =
      selectedDishes.length > 0
        ? lang === 'ar'
          ? `\nالأطباق المختارة:\n${selectedDishes
              .map((d) => `• ${d.name_ar} (${d.price_aed} د.إ)`)
              .join('\n')}\nالمجموع التقديري: ${selectedTotalAed} د.إ`
          : `\nSelected dishes:\n${selectedDishes
              .map((d) => `• ${d.name_en} (AED ${d.price_aed})`)
              .join('\n')}\nEstimated total: AED ${selectedTotalAed}`
        : '';

    const message =
      lang === 'ar'
        ? `مرحباً ${displayNameAr}، وجدتكم عبر تطبيق أثر في ${poi.town_ar} وأود الاستفسار عن حجز طاولة أو طلب.${dishList}`
        : `Hello ${poi.name_en}, I found you on Athar in ${poi.town} and would like to reserve a table or place an order.${dishList}`;

    setWaSending(true);
    const result = await dispatchWhatsAppMessage({
      recipientPhone: phone,
      bodyText: message,
      context: 'restaurant_booking',
      recipientLabel: poi.name_en,
    });
    setWaSending(false);
    setWaResult(result);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#181109]/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? displayNameAr : poi.name_en}
    >
      <div className="relative w-full max-w-[430px] max-h-[94dvh] overflow-y-auto no-scrollbar athar-shell-bg rounded-t-[32px] sm:rounded-[32px] border border-white/80 shadow-2xl pb-8 athar-fade-up">
        {/* Compact top brand mark matching Page 6 */}
        <div className="flex flex-col items-center pt-3 pb-2">
          <AtharDuneMark className="w-12 h-4" />
          <span className="text-sm tracking-[0.34em] ps-[0.34em] text-[#3B3120] mt-0.5">
            {copy.brand}
          </span>
        </div>

        {/* Main Frosted Glass Card matching Page 6 */}
        <div className="mx-3 glass-panel rounded-[28px] p-3.5">
          {/* Drag pill */}
          <div className="w-10 h-1 rounded-full bg-[#8D7D63]/35 mx-auto mb-3" />

          {/* Hero image with close, heart & live status overlay */}
          <div className="relative h-56 rounded-[22px] overflow-hidden shadow-md">
            <img
              src={heroPhoto?.url || fallbackImg}
              alt={lang === 'ar' ? displayNameAr : poi.name_en}
              referrerPolicy="no-referrer"
              {...activateProps(() => heroPhoto && setLightboxPhoto(heroPhoto))}
              onError={(e) => {
                e.currentTarget.src = fallbackImg;
              }}
              className="w-full h-full object-cover cursor-zoom-in"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/20 pointer-events-none" />

            <button
              id="place-detail-close"
              type="button"
              onClick={onClose}
              className="absolute top-3 start-3 w-9 h-9 rounded-full bg-[#FCF8EF]/85 backdrop-blur-md border border-white/80 flex items-center justify-center text-[#352B1D] shadow-sm active:scale-95"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>

            <button
              id="place-detail-save"
              type="button"
              onClick={() => toggleSavePoi(poi)}
              className="absolute top-3 end-3 w-9 h-9 rounded-full bg-[#FCF8EF]/85 backdrop-blur-md border border-white/80 flex items-center justify-center shadow-sm active:scale-95"
              aria-label="Save place"
            >
              <Heart
                className={`w-4 h-4 transition ${
                  saved ? 'fill-[#D4972F] text-[#D4972F]' : 'text-[#4B3F2B]'
                }`}
              />
            </button>

            {/* Bottom photo meta strip: Open status + photo count / attribution */}
            <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <OpenStatusPill openNow={displayOpenNow} lang={lang} />
                {loadingDetails && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-sm text-[#FFF6DE] px-2 py-0.5 text-[10px] font-semibold">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {lang === 'ar' ? 'تحديث مباشر...' : 'Live sync...'}
                  </span>
                )}
              </div>
              {heroPhoto?.attribution && (
                <span className="rounded-full bg-black/55 backdrop-blur-sm text-[#FFF6DE] px-2 py-0.5 text-[9.5px] font-semibold truncate max-w-[165px]">
                  {lang === 'ar' ? `صورة: ${heroPhoto.attribution}` : `Photo · ${heroPhoto.attribution}`}
                </span>
              )}
            </div>
          </div>

          {/* Real multi-photo thumbnail strip (only when multiple authentic photos exist) */}
          {venuePhotos.length > 1 && (
            <div
              id="place-detail-photo-strip"
              className="flex gap-2 overflow-x-auto no-scrollbar mt-2.5 pb-0.5"
            >
              {venuePhotos.map((ph, idx) => (
                <button
                  key={`${ph.url}-${idx}`}
                  type="button"
                  onClick={() => setActivePhotoIdx(idx)}
                  className={`shrink-0 w-16 h-14 rounded-[12px] overflow-hidden border transition ${
                    idx === activePhotoIdx
                      ? 'border-[#D4972F] ring-2 ring-[#D4972F]/55 scale-[1.02]'
                      : 'border-white/70 opacity-80 hover:opacity-100'
                  }`}
                >
                  <img
                    src={ph.url}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = fallbackImg;
                    }}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Title & Pills */}
          <div className="mt-3.5">
            <h2 className="text-[22px] font-bold text-[#312615] leading-tight">
              {lang === 'ar' ? displayNameAr : poi.name_en}
            </h2>

            {(poi.address_en || poi.address_ar) && (
              <p className="text-[11.5px] text-[#6B5B44] font-medium mt-1 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#9B6E22] shrink-0" />
                <span>{lang === 'ar' ? poi.address_ar || poi.address_en : poi.address_en}</span>
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <DataSourcePill source={isGoogleBacked ? 'google_places' : poi.data_source} lang={lang} fetchedAt={poi.fetched_at} bundled={poi.from_bundled_snapshot} />
              <span className="glass-tile rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#453823]">
                {lang === 'ar' ? poi.cuisine_ar || poi.category_ar : poi.cuisine_en || poi.category}
              </span>
              {displayRating != null && (
                <span className="glass-tile rounded-full px-2.5 py-1 text-[11.5px] font-bold text-[#453823] inline-flex items-center gap-1">
                  <Star className="w-3 h-3 fill-[#DE9E2D] text-[#DE9E2D]" />
                  {displayRating.toFixed(1)}
                  {displayReviewCount > 0 && (
                    <span className="font-normal text-[#6C5D45]">({displayReviewCount})</span>
                  )}
                </span>
              )}
              <ProvenancePill badge={poi.provenance_badge} lang={lang} />
              <VehicleTierPill tier={poi.vehicle_tier} lang={lang} />
              <CrowdPill
                status={poi.crowd_status}
                lang={lang}
                onToggle={() => cyclePoiCrowdStatus(poi.slug)}
              />
            </div>

            <p className="text-[13px] leading-relaxed text-[#4C3F2D] mt-3">{displayDescription}</p>
            {(poi.provenance_note_en || poi.provenance_note_ar) && (
              <p className="text-[11px] text-[#5F6A3B] font-medium mt-1.5">
                {lang === 'ar' ? poi.provenance_note_ar : poi.provenance_note_en}
              </p>
            )}
          </div>

          {/* 2x2 Info Grid matching Page 6 */}
          <div className="grid grid-cols-2 gap-2 mt-3.5">
            <div className="glass-tile rounded-[18px] p-2.5 flex items-start gap-2">
              <Clock className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold text-[#3E321F] flex items-center justify-between gap-1">
                  <span>{copy.explore.openingHours}</span>
                  {weekdayHours.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowWeeklyHours((v) => !v)}
                      className="text-[10px] text-[#9B6E22] inline-flex items-center"
                      aria-label="Toggle weekly hours"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${showWeeklyHours ? 'rotate-180' : ''}`}
                      />
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-[#63543E] leading-snug mt-0.5">{displayHours}</div>
              </div>
            </div>

            <div className="glass-tile rounded-[18px] p-2.5 flex items-start gap-2">
              {displayPhone ? (
                <Phone className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              ) : (
                <Calendar className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#3E321F]">
                  {displayPhone
                    ? lang === 'ar'
                      ? 'رقم الهاتف'
                      : 'Phone'
                    : copy.explore.bestTime}
                </div>
                {displayPhone ? (
                  <a
                    href={`tel:${displayPhone}`}
                    className="text-[11px] font-semibold text-[#5E6D35] underline underline-offset-2 leading-snug mt-0.5 block"
                    dir="ltr"
                  >
                    {displayPhone}
                  </a>
                ) : (
                  <div className="text-[11px] text-[#63543E] leading-snug mt-0.5">
                    {lang === 'ar' ? poi.best_time_to_visit_ar : poi.best_time_to_visit}
                  </div>
                )}
              </div>
            </div>

            <div className="glass-tile rounded-[18px] p-2.5 flex items-start gap-2">
              {displayWebsite ? (
                <Globe className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              ) : (
                <Ticket className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#3E321F]">
                  {displayWebsite
                    ? lang === 'ar'
                      ? 'الموقع الرسمي'
                      : 'Website'
                    : isDining
                      ? lang === 'ar'
                        ? 'متوسط الأسعار'
                        : 'Price Range'
                      : copy.explore.ticketPrice}
                </div>
                {displayWebsite ? (
                  <a
                    href={displayWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-semibold text-[#5E6D35] underline underline-offset-2 leading-snug mt-0.5 block truncate"
                  >
                    {displayWebsite.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0]}
                  </a>
                ) : (
                  <div className="text-[11px] text-[#63543E] leading-snug mt-0.5">
                    {poi.price_level || (lang === 'ar' ? poi.entry_fee_ar : poi.entry_fee)}
                  </div>
                )}
              </div>
            </div>

            <div className="glass-tile rounded-[18px] p-2.5 flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#3E321F]">{copy.explore.distanceFromYou}</div>
                <div className="text-[11px] text-[#63543E] leading-snug mt-0.5">
                  {distKm.toFixed(1)} km ({driveMins} {lang === 'ar' ? 'د' : 'min'})
                </div>
              </div>
            </div>
          </div>

          {/* Expandable Full Weekly Google Hours */}
          {showWeeklyHours && weekdayHours.length > 0 && (
            <div className="mt-2 glass-tile rounded-[16px] p-2.5 space-y-1 text-[11px] text-[#584934]">
              {weekdayHours.map((line, i) => (
                <div key={i} className="leading-snug">
                  {line}
                </div>
              ))}
            </div>
          )}

          {/* Direct Google Maps Live Photos & Menu Bar */}
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              id="place-detail-google-maps-link"
              href={isDining ? googleMapsMenuSearchUrl(poi.name_en, poi.town) : displayMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-w-[160px] glass-tile rounded-full py-2 px-3 text-[11.5px] font-bold text-[#352A18] inline-flex items-center justify-center gap-1.5 hover:brightness-[1.03]"
            >
              <Camera className="w-3.5 h-3.5 text-[#9B6E22]" />
              <span className="truncate">
                {isDining
                  ? lang === 'ar'
                    ? 'صور القائمة والمطعم على Google'
                    : 'Google Photos & Menu'
                  : lang === 'ar'
                    ? 'الصور والتقييمات على Google'
                    : 'Google Photos & Reviews'}
              </span>
              <ExternalLink className="w-3 h-3 opacity-65 shrink-0" />
            </a>

            {displayMenuUrl && (
              <a
                id="place-detail-official-menu-link"
                href={displayMenuUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="glass-tile rounded-full py-2 px-3 text-[11.5px] font-bold text-[#3C5022] inline-flex items-center justify-center gap-1.5"
              >
                <UtensilsCrossed className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'القائمة الرسمية' : 'Official Menu'}</span>
                <ExternalLink className="w-3 h-3 opacity-65" />
              </a>
            )}
          </div>

          {/* Real Google Maps Menu Photos Gallery (from SerpApi Google Maps Photos / Places API) */}
          {menuPhotos.length > 0 && (
            <div
              id="place-detail-google-menu-photos"
              className="mt-3 rounded-[22px] bg-[#FBF4E5]/85 border border-[#E7CFA0]/80 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#3D2E15]">
                  <UtensilsCrossed className="w-4 h-4 text-[#9B6E22]" />
                  <span>
                    {lang === 'ar' ? 'صور قائمة الطعام من Google' : 'Menu Photos from Google'}
                  </span>
                </div>
                <span className="text-[10px] font-semibold text-[#7A633C]">
                  {lang === 'ar' ? `${menuPhotos.length} صور · اضغط للتكبير` : `${menuPhotos.length} photos · Tap to zoom`}
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {menuPhotos.map((mp, idx) => (
                  <button
                    key={`${mp.url}-${idx}`}
                    type="button"
                    onClick={() => setLightboxPhoto(mp)}
                    className="shrink-0 w-24 h-28 rounded-[14px] overflow-hidden border border-white/80 shadow-sm hover:brightness-105 active:scale-95 transition"
                  >
                    <img
                      src={mp.url}
                      alt={`Menu photo ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Verified UAE Restaurant Signature Menu (AED) + WhatsApp API Booking */}
          {menuItems.length > 0 && (
            <div
              id="place-detail-menu"
              className="mt-3.5 rounded-[22px] bg-[#FBF4E5]/85 border border-[#E7CFA0]/80 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#3D2E15]">
                  <UtensilsCrossed className="w-4 h-4 text-[#9B6E22]" />
                  <span>{lang === 'ar' ? 'أبرز الأطباق والأسعار (د.إ)' : 'Reference Menu Highlights (AED)'}</span>
                </div>
                <span className="text-[10px] font-semibold text-[#7A633C]">
                  {selectedDishes.length > 0
                    ? `${selectedDishes.length} · AED ${selectedTotalAed}`
                    : lang === 'ar'
                      ? 'اضغط للاختيار'
                      : 'Tap dishes'}
                </span>
              </div>

              <div className="space-y-1.5">
                {menuItems.map((dish, idx) => {
                  const active = selectedDishIndices.includes(idx);
                  return (
                    <button
                      key={`${dish.name_en}-${idx}`}
                      type="button"
                      onClick={() => toggleDish(idx)}
                      className={`w-full text-start rounded-[14px] px-2.5 py-2 flex items-center justify-between gap-2 transition ${
                        active
                          ? 'glass-card-highlight ring-1 ring-[#D4972F]'
                          : 'glass-tile hover:brightness-95'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-bold text-[#312615] flex items-center gap-1.5">
                          {active && <Check className="w-3.5 h-3.5 text-[#587028] shrink-0" />}
                          <span className="truncate">{lang === 'ar' ? dish.name_ar : dish.name_en}</span>
                        </div>
                        {(dish.desc_en || dish.desc_ar) && (
                          <div className="text-[10.5px] text-[#6B5B44] truncate mt-0.5">
                            {lang === 'ar' ? dish.desc_ar || dish.desc_en : dish.desc_en}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 rounded-full bg-[#F5DBA0] border border-[#E5BF68] px-2 py-0.5 text-[10.5px] font-extrabold text-[#3E2E11]">
                        AED {dish.price_aed}
                      </span>
                    </button>
                  );
                })}
              </div>

              {waNumber && (
                <button
                  id="place-detail-whatsapp-btn"
                  type="button"
                  disabled={waSending}
                  onClick={() => void handleWhatsAppBooking()}
                  className="whatsapp-olive-pill w-full rounded-full py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-70"
                >
                  {waSending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <MessageCircle className="w-4 h-4" />
                  )}
                  <span>
                    {selectedDishes.length > 0
                      ? lang === 'ar'
                        ? `أرسل الطلب عبر واتساب API · ${selectedTotalAed} د.إ`
                        : `Send Order via WhatsApp API · AED ${selectedTotalAed}`
                      : isWhatsAppCloudApiLive()
                        ? lang === 'ar'
                          ? 'اطلب أو استفسر عبر واتساب API'
                          : 'Order / ask via WhatsApp Cloud API'
                        : lang === 'ar'
                          ? 'اطلب أو استفسر عبر واتساب'
                          : 'Order / ask on WhatsApp'}
                  </span>
                </button>
              )}

              {waResult && (
                <div className="rounded-[14px] glass-tile px-3 py-2 text-[11px] space-y-1.5">
                  <div className="font-semibold text-[#3C5022]">
                    {lang === 'ar' ? waResult.statusNote_ar : waResult.statusNote_en}
                  </div>
                  {!waResult.ok && (
                    <a
                      href={waResult.fallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[#5E6D35] underline underline-offset-2"
                    >
                      <span>{lang === 'ar' ? 'افتح المحادثة في واتساب' : 'Open WhatsApp chat now'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Real WhatsApp booking button for Google-sourced dining spots without static menuItems */}
          {menuItems.length === 0 && isDining && !waNumber && displayPhone && (
            <a
              href={`tel:${displayPhone}`}
              className="mt-3 gold-pill w-full rounded-full py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-2"
            >
              <Phone className="w-4 h-4" />
              <span>{lang === 'ar' ? 'اتصل بالمكان (لا يوجد واتساب)' : 'Call the venue (no WhatsApp)'}</span>
            </a>
          )}

          {menuItems.length === 0 && isDining && waNumber && (
            <div className="mt-3">
              <button
                id="place-detail-whatsapp-btn"
                type="button"
                disabled={waSending}
                onClick={() => void handleWhatsAppBooking()}
                className="whatsapp-olive-pill w-full rounded-full py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-70"
              >
                {waSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />}
                <span>
                  {lang === 'ar'
                    ? 'تواصل أو استفسر عبر واتساب'
                    : 'Message / ask on WhatsApp'}
                </span>
              </button>
              {waResult && (
                <div className="mt-2 rounded-[14px] glass-tile px-3 py-2 text-[11px] space-y-1">
                  <div className="font-semibold text-[#3C5022]">
                    {lang === 'ar' ? waResult.statusNote_ar : waResult.statusNote_en}
                  </div>
                  {!waResult.ok && (
                    <a
                      href={waResult.fallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[#5E6D35] underline underline-offset-2"
                    >
                      <span>{lang === 'ar' ? 'افتح واتساب الآن' : 'Open WhatsApp now'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Real Google User Reviews */}
          {reviews.length > 0 && (
            <div id="place-detail-google-reviews" className="mt-3.5 space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-xs font-bold text-[#3D2E15]">
                  {lang === 'ar' ? 'تقييمات الزوار من Google' : 'Recent Google Reviews'}
                </span>
                <span className="text-[10px] font-semibold text-[#7A633C]">© Google</span>
              </div>
              <div className="space-y-1.5">
                {reviews.slice(0, 3).map((rev, i) => (
                  <div key={i} className="glass-tile rounded-[16px] p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#312615] truncate">{rev.author}</span>
                      <span className="shrink-0 inline-flex items-center gap-1 text-[#6C5D45]">
                        {rev.rating != null && (
                          <span className="inline-flex items-center gap-0.5 font-bold text-[#3A2E1B]">
                            <Star className="w-3 h-3 fill-[#DE9E2D] text-[#DE9E2D]" />
                            {rev.rating.toFixed(1)}
                          </span>
                        )}
                        {rev.relativeTime && <span>· {rev.relativeTime}</span>}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#584934] leading-relaxed line-clamp-3">
                      {rev.text}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Universal Accessibility (PoD) Passport Card (Handoff Feature 8) */}
          <div className="mt-3 rounded-[20px] bg-[#E8F2F6]/70 border border-[#B9D7E3]/80 p-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#1B4F66]">
              <Accessibility className="w-4 h-4" />
              <span>{copy.explore.podPassport}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 mt-2 text-[11px] text-[#284C5C]">
              <div>
                <span className="opacity-75">{copy.explore.stepFree}: </span>
                <strong>{poi.step_free ? copy.explore.yes : copy.explore.no}</strong>
              </div>
              <div>
                <span className="opacity-75">{copy.explore.shadedRetreat}: </span>
                <strong>{poi.shaded_retreat ? copy.explore.yes : copy.explore.no}</strong>
              </div>
              <div>
                <span className="opacity-75">{copy.explore.rampSlope}: </span>
                <strong>{lang === 'ar' ? poi.ramp_slope_ar : poi.ramp_slope}</strong>
              </div>
              <div>
                <span className="opacity-75">{copy.explore.terrain}: </span>
                <strong>{lang === 'ar' ? poi.terrain_type_ar : poi.terrain_type}</strong>
              </div>
            </div>
            {(poi.accessibility_notes_en || poi.accessibility_notes_ar) && (
              <p className="text-[11px] text-[#355A6B] mt-1.5 leading-snug">
                {lang === 'ar' ? poi.accessibility_notes_ar : poi.accessibility_notes_en}
              </p>
            )}
          </div>

          {/* Bookings happen on Google: its place page shows Reserve / Book / tickets where the venue supports them */}
          <a
            id="place-detail-book-google"
            href={googleMapsPlaceUrl(poi)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3.5 whatsapp-olive-pill w-full rounded-full py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-2"
          >
            <CalendarCheck className="w-4 h-4 shrink-0" />
            <span>
              {isDining
                ? lang === 'ar'
                  ? 'احجز طاولة على Google'
                  : 'Reserve a table on Google'
                : lang === 'ar'
                  ? 'احجز أو اشترِ التذاكر على Google'
                  : 'Book or get tickets on Google'}
            </span>
            <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
          </a>

          {/* Action Buttons matching Page 6 */}
          <div className="flex items-center gap-2 mt-2.5">
            <a
              id="place-detail-directions"
              href={googleMapsDirectionsUrl(poi.lat, poi.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="gold-pill flex-1 rounded-full py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{copy.explore.getDirections}</span>
              <ExternalLink className="w-3 h-3 opacity-65 shrink-0" />
            </a>

            <button
              id="place-detail-copy-directions"
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(googleMapsDirectionsUrl(poi.lat, poi.lng));
                } catch {
                  // ignore clipboard errors
                }
                setCopiedDirections(true);
                window.setTimeout(() => setCopiedDirections(false), 2000);
              }}
              title={lang === 'ar' ? 'نسخ رابط Google Maps' : 'Copy Google Maps route link'}
              className="glass-tile w-10 h-10 rounded-full flex items-center justify-center text-[#3D311E] shrink-0 active:scale-95"
              aria-label="Copy Google Maps link"
            >
              {copiedDirections ? (
                <Check className="w-4 h-4 text-[#3F6B28]" />
              ) : (
                <Copy className="w-4 h-4 text-[#8E6524]" />
              )}
            </button>

            <button
              id="place-detail-ask-athar"
              type="button"
              onClick={() =>
                askAthar(
                  lang === 'ar'
                    ? `أخبرني المزيد عن ${displayNameAr} في ${poi.town_ar} وأفضل طريقة لزيارته`
                    : `Tell me about ${poi.name_en} in ${poi.town}, vehicle access, and tips for visiting`
                )
              }
              className="glass-tile flex-1 rounded-full py-2.5 px-3 text-xs font-bold text-[#3D311E] flex items-center justify-center gap-1.5 active:scale-95"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#A97722] shrink-0" />
              <span className="truncate">{copy.explore.askAtharAbout}</span>
            </button>
          </div>

          {/* Required Google Attribution footer when Google data is displayed */}
          {isGoogleBacked && (
            <div className="mt-3 text-center text-[10px] font-medium text-[#7A684C]">
              {lang === 'ar'
                ? 'البيانات والصور والتقييمات المباشرة مقدمة عبر © Google'
                : 'Live business data, photos & reviews powered by © Google'}
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Lightbox for zooming real Google venue & menu photographs */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxPhoto(null)}
            className="absolute top-6 end-5 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center border border-white/25"
            aria-label="Close photo zoom"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxPhoto.url}
            alt="Full resolution photo"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[82dvh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
          {lightboxPhoto.attribution && (
            <div className="mt-3 text-xs text-white/80 font-medium">
              {/menu/i.test(lightboxPhoto.category || '') && !/menu/i.test(lightboxPhoto.attribution) ? 'Menu · ' : ''}
              {lightboxPhoto.attribution}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
