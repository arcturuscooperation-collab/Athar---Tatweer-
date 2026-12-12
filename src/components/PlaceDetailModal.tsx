import React, { useState } from 'react';
import {
  Accessibility,
  Calendar,
  Check,
  Clock,
  ExternalLink,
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
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { googleMapsUrl, haversineKm, TOWN_COORDS } from '../data/dataset';
import { IMAGES } from '../data/images';
import { getCopy } from '../i18n/translations';
import {
  dispatchWhatsAppMessage,
  isWhatsAppCloudApiLive,
  type WhatsAppDispatchResult,
} from '../services/whatsappApiService';
import { CrowdPill, ProvenancePill, VehicleTierPill } from './Badges';
import { AtharDuneMark } from './AtharBrandHeader';
import type { Poi } from '../types/athar';

interface PlaceDetailModalProps {
  poi: Poi;
  onClose: () => void;
}

export const PlaceDetailModal: React.FC<PlaceDetailModalProps> = ({ poi, onClose }) => {
  const { lang, isSaved, toggleSavePoi, askAthar, cyclePoiCrowdStatus } = useApp();
  const copy = getCopy(lang);

  const [selectedDishIndices, setSelectedDishIndices] = useState<number[]>([]);
  const [waSending, setWaSending] = useState(false);
  const [waResult, setWaResult] = useState<WhatsAppDispatchResult | null>(null);

  const isDining = poi.category === 'Food' || poi.category === 'Cafe';
  const kind = isDining ? 'restaurant' : 'place';
  const saved = isSaved(`${kind}:${poi.slug}`);
  const origin = TOWN_COORDS[poi.town];
  const distKm = Math.max(0.8, haversineKm(origin.lat, origin.lng, poi.lat, poi.lng));
  const driveMins = Math.max(4, Math.round(distKm * 1.35));

  const fallbackImg = isDining ? IMAGES.courtyard : IMAGES.fort;
  const gallery = isDining
    ? [poi.image_url, IMAGES.courtyard, IMAGES.seafood, IMAGES.qahwa]
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .slice(0, 3)
    : [poi.image_url, poi.category === 'Fort' ? IMAGES.palace : IMAGES.fort, IMAGES.dates];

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
    const phone = poi.whatsapp_number || poi.phone_number || '';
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
        ? `مرحباً ${poi.name_ar}، وجدتكم عبر تطبيق أثر في ${poi.town_ar} وأود الاستفسار عن حجز طاولة أو طلب.${dishList}`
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2A2013]/45 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? poi.name_ar : poi.name_en}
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

          {/* Hero image with close & heart overlay */}
          <div className="relative h-52 rounded-[22px] overflow-hidden shadow-md">
            <img
              src={poi.image_url}
              alt={lang === 'ar' ? poi.name_ar : poi.name_en}
              onError={(e) => {
                e.currentTarget.src = fallbackImg;
              }}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/15" />

            <button
              id="place-detail-close"
              type="button"
              onClick={onClose}
              className="absolute top-3 start-3 w-9 h-9 rounded-full bg-[#FCF8EF]/80 backdrop-blur-md border border-white/80 flex items-center justify-center text-[#352B1D] shadow-sm active:scale-95"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>

            <button
              id="place-detail-save"
              type="button"
              onClick={() => toggleSavePoi(poi)}
              className="absolute top-3 end-3 w-9 h-9 rounded-full bg-[#FCF8EF]/80 backdrop-blur-md border border-white/80 flex items-center justify-center shadow-sm active:scale-95"
              aria-label="Save place"
            >
              <Heart
                className={`w-4 h-4 transition ${
                  saved ? 'fill-[#D4972F] text-[#D4972F]' : 'text-[#4B3F2B]'
                }`}
              />
            </button>
          </div>

          {/* Title & Pills */}
          <div className="mt-3.5">
            <h2 className="text-[22px] font-bold text-[#312615] leading-tight">
              {lang === 'ar' ? poi.name_ar : poi.name_en}
            </h2>

            {(poi.address_en || poi.address_ar) && (
              <p className="text-[11.5px] text-[#6B5B44] font-medium mt-1 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#9B6E22] shrink-0" />
                <span>{lang === 'ar' ? poi.address_ar || poi.address_en : poi.address_en}</span>
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span className="glass-tile rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#453823]">
                {lang === 'ar' ? poi.cuisine_ar || poi.category_ar : poi.cuisine_en || poi.category}
              </span>
              <span className="glass-tile rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#453823] inline-flex items-center gap-1">
                <Ticket className="w-3 h-3 text-[#8E6524]" />
                {poi.price_level || (lang === 'ar' ? poi.entry_fee_ar : poi.entry_fee)}
              </span>
              {poi.rating && (
                <span className="glass-tile rounded-full px-2.5 py-1 text-[11.5px] font-bold text-[#453823] inline-flex items-center gap-1">
                  <Star className="w-3 h-3 fill-[#DE9E2D] text-[#DE9E2D]" />
                  {poi.rating.toFixed(1)}
                  {poi.review_count > 0 && (
                    <span className="font-normal text-[#6C5D45]">({poi.review_count})</span>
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

            <p className="text-[13px] leading-relaxed text-[#4C3F2D] mt-3">
              {lang === 'ar' ? poi.description_ar : poi.description_en}
            </p>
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
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#3E321F]">{copy.explore.openingHours}</div>
                <div className="text-[11px] text-[#63543E] leading-snug mt-0.5">
                  {lang === 'ar' ? poi.hours_ar : poi.hours}
                </div>
              </div>
            </div>

            <div className="glass-tile rounded-[18px] p-2.5 flex items-start gap-2">
              {poi.phone_number ? (
                <Phone className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              ) : (
                <Calendar className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#3E321F]">
                  {poi.phone_number
                    ? lang === 'ar'
                      ? 'الهاتف'
                      : 'Phone'
                    : copy.explore.bestTime}
                </div>
                {poi.phone_number ? (
                  <a
                    href={`tel:${poi.phone_number}`}
                    className="text-[11px] font-semibold text-[#5E6D35] underline underline-offset-2 leading-snug mt-0.5 block"
                    dir="ltr"
                  >
                    {poi.phone_number}
                  </a>
                ) : (
                  <div className="text-[11px] text-[#63543E] leading-snug mt-0.5">
                    {lang === 'ar' ? poi.best_time_to_visit_ar : poi.best_time_to_visit}
                  </div>
                )}
              </div>
            </div>

            <div className="glass-tile rounded-[18px] p-2.5 flex items-start gap-2">
              <Ticket className="w-4 h-4 text-[#7D663C] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#3E321F]">
                  {isDining
                    ? lang === 'ar'
                      ? 'متوسط الأسعار'
                      : 'Price Range'
                    : copy.explore.ticketPrice}
                </div>
                <div className="text-[11px] text-[#63543E] leading-snug mt-0.5">
                  {poi.price_level || (lang === 'ar' ? poi.entry_fee_ar : poi.entry_fee)}
                </div>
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

          {/* Verified UAE Restaurant Signature Menu (AED) + WhatsApp API Booking */}
          {menuItems.length > 0 && (
            <div
              id="place-detail-menu"
              className="mt-3.5 rounded-[22px] bg-[#FBF4E5]/85 border border-[#E7CFA0]/80 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#3D2E15]">
                  <UtensilsCrossed className="w-4 h-4 text-[#9B6E22]" />
                  <span>{lang === 'ar' ? 'قائمة الطعام الموثّقة (د.إ)' : 'Verified Signature Menu (AED)'}</span>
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
                          : 'glass-tile hover:bg-white/80'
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

              {/* Order / Reserve via WhatsApp API */}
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
                        ? 'احجز أو اطلب عبر واتساب API'
                        : 'Reserve / Order via WhatsApp Cloud API'
                      : lang === 'ar'
                        ? 'تواصل واحجز عبر واتساب'
                        : 'Reserve / Order on WhatsApp'}
                </span>
              </button>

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

          {/* Action Buttons matching Page 6 */}
          <div className="grid grid-cols-2 gap-2.5 mt-3.5">
            <a
              id="place-detail-directions"
              href={poi.google_maps_url || googleMapsUrl(poi.lat, poi.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="gold-pill rounded-full py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{copy.explore.getDirections}</span>
              <ExternalLink className="w-3 h-3 opacity-65" />
            </a>

            <button
              id="place-detail-ask-athar"
              type="button"
              onClick={() =>
                askAthar(
                  lang === 'ar'
                    ? `أخبرني المزيد عن ${poi.name_ar} في ${poi.town_ar} وأفضل طريقة لزيارته`
                    : `Tell me about ${poi.name_en} in ${poi.town}, vehicle access, and tips for visiting`
                )
              }
              className="glass-tile rounded-full py-2.5 px-3 text-xs font-bold text-[#3D311E] flex items-center justify-center gap-1.5 active:scale-95"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#A97722]" />
              <span className="truncate">{copy.explore.askAtharAbout}</span>
            </button>
          </div>

          {/* 3-photo gallery strip matching Page 6 */}
          <div className="grid grid-cols-3 gap-2 mt-3.5">
            {gallery.map((src, i) => (
              <div key={i} className="h-20 rounded-[14px] overflow-hidden border border-white/75 shadow-sm">
                <img
                  src={src}
                  alt=""
                  onError={(e) => {
                    e.currentTarget.src = fallbackImg;
                  }}
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
