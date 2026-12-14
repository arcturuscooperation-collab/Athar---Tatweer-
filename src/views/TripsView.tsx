import React, { useMemo, useState } from 'react';
import {
  Accessibility,
  ArrowRight,
  BedDouble,
  Bus,
  Calendar,
  CalendarPlus,
  Car,
  Check,
  ChevronRight,
  Clock,
  MapPin,
  Minus,
  Plus,
  Sparkles,
  Star,
  TrainFront,
  Users,
  CalendarCheck,
  ExternalLink,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TOWN_COORDS, UAE_TOWNS } from '../data/dataset';
import { IMAGES } from '../data/images';
import { getCopy } from '../i18n/translations';
import { AtharBrandHeader } from '../components/AtharBrandHeader';
import type { TransitRoute, TripBooking } from '../types/athar';
import { googleMapsPlaceUrl } from '../lib/googleBooking';

function DeterministicQr({ code }: { code: string }) {
  // Crisp olive-gold deterministic QR matrix matching Page 19
  const size = 13;
  const cells: { r: number; c: number }[] = [];
  let hash = 2166136261;
  for (let i = 0; i < code.length; i++) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const isFinder = (r: number, c: number) =>
    (r < 4 && c < 4) || (r < 4 && c >= size - 4) || (r >= size - 4 && c < 4);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isFinder(r, c)) {
        const localR = r < 4 ? r : r - (size - 4);
        const localC = c < 4 ? c : c - (size - 4);
        const border = localR === 0 || localR === 3 || localC === 0 || localC === 3;
        const center = localR >= 1 && localR <= 2 && localC >= 1 && localC <= 2;
        if (border || center) cells.push({ r, c });
      } else {
        const bit = ((hash >>> ((r * size + c) % 24)) ^ (r * 7 + c * 13)) & 1;
        if (bit) cells.push({ r, c });
      }
    }
  }

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="w-28 h-28" aria-label={`QR Code ${code}`}>
      <rect width={size} height={size} fill="transparent" />
      {cells.map(({ r, c }, idx) => (
        <rect key={idx} x={c + 0.08} y={r + 0.08} width={0.84} height={0.84} rx={0.18} fill="#666E36" />
      ))}
    </svg>
  );
}

export const TripsView: React.FC = () => {
  const { lang, isRtl, town, setTown, bookings, addBooking, askAthar, transitRoutes, townBannerUrl } = useApp();
  const copy = getCopy(lang);

  const [mode, setMode] = useState<'travel' | 'stay'>('travel');
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(1);
  const [datesIdx, setDatesIdx] = useState(0);
  const [familyFilter, setFamilyFilter] = useState(false);
  const [chosenTransport, setChosenTransport] = useState<TransitRoute | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<TripBooking | null>(null);
  const [calendarToast, setCalendarToast] = useState(false);

  const dateOptions = [
    { en: '12 Dec to 14 Dec', ar: '12 ديسمبر إلى 14 ديسمبر' },
    { en: '19 Dec to 21 Dec', ar: '19 ديسمبر إلى 21 ديسمبر' },
    { en: '24 Jan to 26 Jan', ar: '24 يناير إلى 26 يناير' },
  ];

  const travelOptions = useMemo(
    () => transitRoutes.filter((r) => r.town === town && r.route_type !== 'Stay'),
    [transitRoutes, town]
  );

  const stayOptions = useMemo(
    () =>
      transitRoutes.filter(
        (r) => r.town === town && r.route_type === 'Stay' && (!familyFilter || r.family_friendly)
      ),
    [transitRoutes, town, familyFilter]
  );

  const totalTravellers = adults + children;
  const travellersEn = `${adults} ${adults === 1 ? 'adult' : 'adults'}${
    children > 0 ? `, ${children} ${children === 1 ? 'child' : 'children'}` : ''
  }`;
  const travellersAr = `${adults} ${adults === 1 ? 'بالغ' : 'بالغين'}${
    children > 0 ? `، ${children} ${children === 1 ? 'طفل' : 'أطفال'}` : ''
  }`;

  const confirmTrip = (transport: TransitRoute | null, stay: TransitRoute | null) => {
    const tr = transport || travelOptions[0];
    const st = stay || stayOptions[0];
    const townMeta = UAE_TOWNS.find((t) => t.id === town);
    const prefix = town.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
    const ref = `ATH-${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
    const booking: TripBooking = {
      reference: ref,
      destination_en: `${townMeta?.label_en ?? town}, ${townMeta?.emirate_en ?? 'UAE'}`,
      destination_ar: `${townMeta?.label_ar ?? town}، ${townMeta?.emirate_ar ?? 'الإمارات'}`,
      dates_en: dateOptions[datesIdx].en,
      dates_ar: dateOptions[datesIdx].ar,
      travellers_en: travellersEn,
      travellers_ar: travellersAr,
      stay_en: st ? st.title_en : 'Day Trip',
      stay_ar: st ? st.title_ar : 'رحلة يوم واحد',
      transport_en: tr ? tr.title_en : 'Intercity Bus',
      transport_ar: tr ? tr.title_ar : 'حافلة بين المدن',
      totalAed: (tr?.price_aed || 0) * totalTravellers + (st ? st.price_aed * 2 : 0),
      createdAt: Date.now(),
      stay_google_url: st ? googleMapsPlaceUrl({ ...st, town }) : null,
    };
    addBooking(booking);
    setConfirmedBooking(booking);
  };

  const downloadCalendar = (booking: TripBooking) => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Athar UAE//PWA//EN',
      'BEGIN:VEVENT',
      `SUMMARY:Athar Trip — ${booking.destination_en} (${booking.reference})`,
      `DESCRIPTION:Stay: ${booking.stay_en}\\nTransport: ${booking.transport_en}\\nTravellers: ${booking.travellers_en}`,
      'DTSTART:20261212T080000Z',
      'DTEND:20261214T180000Z',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${booking.reference}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    setCalendarToast(true);
    setTimeout(() => setCalendarToast(false), 2600);
  };

  // =========================================================================
  // BOOKING CONFIRMED SCREEN (Page 19 — "You're all set")
  // =========================================================================
  if (confirmedBooking) {
    const rows = [
      {
        icon: MapPin,
        label: copy.trips.destination,
        val: lang === 'ar' ? confirmedBooking.destination_ar : confirmedBooking.destination_en,
      },
      {
        icon: Calendar,
        label: copy.trips.dates,
        val: lang === 'ar' ? confirmedBooking.dates_ar : confirmedBooking.dates_en,
      },
      {
        icon: Users,
        label: copy.trips.travellers,
        val: lang === 'ar' ? confirmedBooking.travellers_ar : confirmedBooking.travellers_en,
      },
      {
        icon: BedDouble,
        label: copy.trips.stay,
        val: lang === 'ar' ? confirmedBooking.stay_ar : confirmedBooking.stay_en,
      },
      {
        icon: Car,
        label: copy.trips.travel,
        val: lang === 'ar' ? confirmedBooking.transport_ar : confirmedBooking.transport_en,
      },
    ];

    return (
      <div className="pb-28">
        <AtharBrandHeader subtitleMode="tagline" />

        <div className="px-4">
          <div className="glass-panel rounded-[30px] p-5 text-center space-y-4">
            {/* Glowing Check Circle matching Page 19 */}
            <div className="w-16 h-16 rounded-full bg-gradient-to-b from-[#F9EDC7] to-[#E9D79F] border-2 border-white shadow-[0_0_24px_rgba(229,192,102,0.55)] mx-auto flex items-center justify-center">
              <Check className="w-8 h-8 text-[#566127] stroke-[2.5]" />
            </div>

            <div>
              <h1 className="text-[28px] font-extrabold text-[#312615] leading-tight">
                {copy.trips.allSet}
              </h1>
              <p className="text-xs text-[#6B5B44] mt-1">{copy.trips.bookingConfirmed}</p>
            </div>

            {confirmedBooking.stay_google_url && (
              <a
                id="trip-book-stay-google"
                href={confirmedBooking.stay_google_url}
                target="_blank"
                rel="noopener noreferrer"
                className="whatsapp-olive-pill w-full rounded-full py-3 px-4 text-[13px] font-bold flex items-center justify-center gap-2"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>{copy.trips.bookStayOnGoogle}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-70" />
              </a>
            )}

            {/* Summary glass rows */}
            <div className="space-y-2 text-start">
              {rows.map((r) => {
                const Icon = r.icon;
                return (
                  <div
                    key={r.label}
                    className="glass-tile rounded-[18px] px-3.5 py-2.5 flex items-center gap-3"
                  >
                    <Icon className="w-4 h-4 text-[#6B5B37] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[10.5px] text-[#7D6C52]">{r.label}</div>
                      <div className="text-[13px] font-bold text-[#312615] truncate">{r.val}</div>
                    </div>
                    <ChevronRight className={`w-4 h-4 text-[#8C7B60] shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                  </div>
                );
              })}
            </div>

            {/* Olive QR Code + Booking Reference (Page 19) */}
            <div className="flex flex-col items-center pt-1">
              <div className="bg-[#FBF6EA] rounded-[20px] p-3 border border-white/85 shadow-sm">
                <DeterministicQr code={confirmedBooking.reference} />
              </div>
              <div className="text-[11px] text-[#75654D] mt-2">{copy.trips.bookingRef}</div>
              <div className="text-sm font-extrabold tracking-wider text-[#332716]">
                {confirmedBooking.reference}
              </div>
            </div>

            {/* Actions matching Page 19 */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => downloadCalendar(confirmedBooking)}
                className="glass-tile w-full rounded-full py-3 px-4 text-sm font-bold text-[#352A18] inline-flex items-center justify-center gap-2 active:scale-[0.98]"
              >
                <CalendarPlus className="w-4 h-4 text-[#6B6E36]" />
                <span>{calendarToast ? copy.trips.calendarAdded : copy.trips.addToCalendar}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  askAthar(
                    lang === 'ar'
                      ? `أعطني نصائح لرحلتي المؤكدة إلى ${confirmedBooking.destination_ar}`
                      : `Give me insider tips for my confirmed trip to ${confirmedBooking.destination_en}`
                  )
                }
                className="gold-pill w-full rounded-full py-3 px-4 text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                <span>{copy.trips.askAtharTips}</span>
              </button>

              <button
                type="button"
                onClick={() => setConfirmedBooking(null)}
                className="text-xs font-semibold text-[#6E5E46] underline underline-offset-4 pt-1"
              >
                {copy.trips.backToTrips}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TRIPS MAIN SCREEN (Pages 17 & 18 — Multimodal Travel + Stays)
  // =========================================================================
  return (
    <div className="pb-28">
      <AtharBrandHeader subtitleMode="tagline" />

      <div className="px-4 space-y-4">
        {/* Hero Title + Scenic Fort Backdrop matching Page 17 */}
        <div className="relative rounded-[26px] overflow-hidden p-4 border border-white/75 shadow-glass">
          <img
            src={townBannerUrl || (town === 'Liwa' ? IMAGES.dunes : IMAGES.fort)}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#F5ECDC]/85 via-[#F3E7D1]/70 to-[#EFE2C8]/95" />

          <div className="relative z-10">
            <h1 className="text-[28px] font-extrabold text-[#312615] leading-tight">
              {copy.trips.title}
            </h1>
            <p className="text-xs text-[#64553E] font-medium mt-0.5">{copy.trips.subtitle}</p>

            {/* Planner Glass Inputs matching Page 17 */}
            <div className="glass-panel rounded-[22px] p-2.5 mt-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  const idx = UAE_TOWNS.findIndex((t) => t.id === town);
                  const next = UAE_TOWNS[(idx + 1) % UAE_TOWNS.length];
                  setTown(next.id);
                }}
                className="w-full glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5 text-start"
              >
                <MapPin className="w-4 h-4 text-[#8B6628] shrink-0" />
                <div className="flex-1">
                  <div className="text-[10px] text-[#7A6A52]">{copy.trips.destination}</div>
                  <div className="text-[13.5px] font-bold text-[#312615]">
                    {lang === 'ar'
                      ? `${TOWN_COORDS[town].label_ar} · ${TOWN_COORDS[town].emirate_ar}`
                      : `${TOWN_COORDS[town].label_en} · ${TOWN_COORDS[town].emirate_en}`}
                  </div>
                </div>
                <span className="text-[10px] font-bold text-[#8A6728] bg-white/70 rounded-full px-2 py-0.5">
                  {lang === 'ar' ? 'تغيير' : 'Switch'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDatesIdx((i) => (i + 1) % dateOptions.length)}
                className="w-full glass-tile rounded-[16px] px-3 py-2 flex items-center gap-2.5 text-start"
              >
                <Calendar className="w-4 h-4 text-[#8B6628] shrink-0" />
                <div className="flex-1">
                  <div className="text-[10px] text-[#7A6A52]">{copy.trips.dates}</div>
                  <div className="text-[13.5px] font-bold text-[#312615]">
                    {lang === 'ar' ? dateOptions[datesIdx].ar : dateOptions[datesIdx].en}
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-[#7D6C52] ${isRtl ? 'rotate-180' : ''}`} />
              </button>

              <div className="glass-tile rounded-[16px] px-3 py-2.5 space-y-2">
                <div className="flex items-center gap-2.5">
                  <Users className="w-4 h-4 text-[#8B6628] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] text-[#7A6A52]">{copy.trips.travellers}</div>
                    <div id="trips-travellers-summary" className="text-[13px] font-bold text-[#312615]">
                      {lang === 'ar' ? travellersAr : travellersEn}
                    </div>
                  </div>
                  <span className="rounded-full bg-[#F5DBA0]/85 px-2.5 py-0.5 text-[11px] font-extrabold text-[#473414]">
                    {totalTravellers}
                  </span>
                </div>

                {/* Separate Adults & Children Steppers */}
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#5B4728]/10">
                  <div className="flex items-center justify-between bg-white/55 rounded-full px-2.5 py-1 border border-white/80">
                    <span className="text-[11px] font-semibold text-[#4A3C26]">
                      {lang === 'ar' ? 'بالغ' : 'Adults'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        id="trips-adults-dec"
                        type="button"
                        onClick={() => setAdults((a) => Math.max(1, a - 1))}
                        disabled={adults <= 1}
                        className="w-6 h-6 rounded-full bg-white/85 flex items-center justify-center text-[#4C3E2A] disabled:opacity-40 active:scale-95"
                        aria-label="Decrease adults"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span
                        id="trips-adults-count"
                        className="text-xs font-extrabold w-4 text-center text-[#312615] tabular-nums"
                      >
                        {adults}
                      </span>
                      <button
                        id="trips-adults-inc"
                        type="button"
                        onClick={() => setAdults((a) => Math.min(12, a + 1))}
                        className="w-6 h-6 rounded-full bg-white/85 flex items-center justify-center text-[#4C3E2A] active:scale-95"
                        aria-label="Increase adults"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between bg-white/55 rounded-full px-2.5 py-1 border border-white/80">
                    <span className="text-[11px] font-semibold text-[#4A3C26]">
                      {lang === 'ar' ? 'أطفال' : 'Children'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        id="trips-children-dec"
                        type="button"
                        onClick={() => setChildren((c) => Math.max(0, c - 1))}
                        disabled={children <= 0}
                        className="w-6 h-6 rounded-full bg-white/85 flex items-center justify-center text-[#4C3E2A] disabled:opacity-40 active:scale-95"
                        aria-label="Decrease children"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span
                        id="trips-children-count"
                        className="text-xs font-extrabold w-4 text-center text-[#312615] tabular-nums"
                      >
                        {children}
                      </span>
                      <button
                        id="trips-children-inc"
                        type="button"
                        onClick={() => setChildren((c) => Math.min(10, c + 1))}
                        className="w-6 h-6 rounded-full bg-white/85 flex items-center justify-center text-[#4C3E2A] active:scale-95"
                        aria-label="Increase children"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Travel | Stay Segmented Toggle matching Page 17 */}
        <div className="glass-tile rounded-full p-1 grid grid-cols-2 gap-1">
          <button
            id="trips-mode-travel"
            type="button"
            onClick={() => setMode('travel')}
            className={`rounded-full py-2.5 text-sm font-bold flex items-center justify-center gap-2 transition ${
              mode === 'travel' ? 'gold-pill' : 'text-[#5A4B34]'
            }`}
          >
            <Bus className="w-4 h-4" />
            <span>{copy.trips.travel}</span>
          </button>
          <button
            id="trips-mode-stay"
            type="button"
            onClick={() => setMode('stay')}
            className={`rounded-full py-2.5 text-sm font-bold flex items-center justify-center gap-2 transition ${
              mode === 'stay' ? 'gold-pill' : 'text-[#5A4B34]'
            }`}
          >
            <BedDouble className="w-4 h-4" />
            <span>{copy.trips.stay}</span>
          </button>
        </div>

        {/* ================================================================ */}
        {/* TRAVEL MODE (Page 17 + Multimodal Etihad Rail / Bus 652 & 664)   */}
        {/* ================================================================ */}
        {mode === 'travel' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-0.5">
              <div>
                <h2 className="text-[19px] font-bold text-[#312615]">
                  {copy.trips.getTo}{' '}
                  {lang === 'ar' ? TOWN_COORDS[town].label_ar : TOWN_COORDS[town].label_en}
                </h2>
                <p className="text-[11.5px] font-semibold text-[#5E6D35]">{copy.trips.without4x4}</p>
              </div>
            </div>

            <div className="space-y-2.5">
              {travelOptions.map((route) => {
                const isRail = route.route_type === 'Etihad Rail';
                const isTaxi = route.route_type === 'Taxi';
                return (
                  <div key={route.slug} className="glass-panel rounded-[22px] p-2.5 flex items-center gap-3">
                    <div className="w-[96px] h-[84px] rounded-[16px] overflow-hidden shrink-0 border border-white/75 shadow-sm relative">
                      <img
                        src={route.image_url}
                        alt={lang === 'ar' ? route.title_ar : route.title_en}
                        className="w-full h-full object-cover"
                      />
                      {route.route_code && (
                        <span className="absolute top-1.5 start-1.5 rounded-full bg-[#352B1D]/85 text-[#F6DE9C] text-[9.5px] font-extrabold px-2 py-0.5">
                          {route.route_code}
                        </span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {isRail ? (
                              <TrainFront className="w-4 h-4 text-[#8E6524] shrink-0" />
                            ) : isTaxi ? (
                              <Car className="w-4 h-4 text-[#8E6524] shrink-0" />
                            ) : (
                              <Bus className="w-4 h-4 text-[#8E6524] shrink-0" />
                            )}
                            <span className="font-bold text-[13.5px] text-[#312615] truncate">
                              {lang === 'ar' ? route.route_type_ar : route.route_type}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#64553F] line-clamp-1 mt-0.5">
                            {lang === 'ar' ? route.title_ar : route.title_en}
                          </p>
                        </div>
                        {route.duration_en && (
                          <span className="shrink-0 text-[10.5px] font-semibold text-[#6C5D45] inline-flex items-center gap-0.5">
                            <Clock className="w-3 h-3" />
                            {lang === 'ar' ? route.duration_ar : route.duration_en}
                          </span>
                        )}
                      </div>

                      {route.connections_en && (
                        <p className="text-[10px] text-[#556B27] font-medium line-clamp-1 mt-1">
                          {lang === 'ar' ? route.connections_ar : route.connections_en}
                        </p>
                      )}

                      <div className="flex items-end justify-between gap-2 mt-2">
                        <div>
                          {route.departure_time && route.arrival_time ? (
                            <div className="flex items-center gap-1.5 text-[12px] font-extrabold text-[#312615]">
                              <span>{route.departure_time}</span>
                              <ArrowRight className={`w-3 h-3 text-[#8E6524] ${isRtl ? 'rotate-180' : ''}`} />
                              <span>{route.arrival_time}</span>
                            </div>
                          ) : (
                            <div className="text-[11px] font-semibold text-[#5E4F39]">
                              {lang === 'ar' ? route.frequency_ar : route.frequency_en}
                            </div>
                          )}
                          <div className="text-[10px] text-[#73634B] flex items-center gap-1.5">
                            <span>{lang === 'ar' ? route.origin_ar : route.origin_en}</span>
                            {route.wheelchair_accessible && (
                              <Accessibility className="w-3 h-3 text-[#1D6A87]" />
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <span className="text-[14px] font-extrabold text-[#312615]">
                            AED {route.price_aed}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setChosenTransport(route);
                              confirmTrip(route, null);
                            }}
                            className="gold-pill rounded-full px-4 py-1 text-xs font-bold"
                          >
                            {copy.trips.select}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ================================================================ */}
        {/* STAY MODE (Page 18 — Family-friendly Desert Camps & Resorts)     */}
        {/* ================================================================ */}
        {mode === 'stay' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-0.5">
              <div>
                <h2 className="text-[20px] font-bold text-[#312615]">
                  {copy.trips.staysIn}{' '}
                  {lang === 'ar' ? TOWN_COORDS[town].label_ar : TOWN_COORDS[town].label_en}
                </h2>
                <p className="text-[11px] text-[#6A5A42]">
                  {lang === 'ar' ? dateOptions[datesIdx].ar : dateOptions[datesIdx].en} ·{' '}
                  {lang === 'ar' ? travellersAr : travellersEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFamilyFilter((f) => !f)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  familyFilter ? 'gold-pill font-bold' : 'glass-tile text-[#4C3E2A]'
                }`}
              >
                {copy.trips.familyFriendly}
              </button>
            </div>

            <div className="space-y-3">
              {stayOptions.map((stay) => (
                <div key={stay.slug} className="glass-panel rounded-[24px] p-2.5 flex items-center gap-3">
                  <div className="w-[110px] h-[112px] rounded-[18px] overflow-hidden shrink-0 border border-white/75 shadow-sm">
                    <img
                      src={stay.image_url}
                      alt={lang === 'ar' ? stay.title_ar : stay.title_en}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = IMAGES.resort;
                      }}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <h3 className="font-bold text-[15.5px] text-[#312615] leading-snug truncate">
                      {lang === 'ar' ? stay.title_ar : stay.title_en}
                    </h3>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {stay.stay_category_en && (
                        <span className="rounded-full bg-[#ECEAD8] text-[#4C5529] px-2 py-0.5 text-[10.5px] font-semibold">
                          {lang === 'ar' ? stay.stay_category_ar : stay.stay_category_en}
                        </span>
                      )}
                      {stay.family_friendly && (
                        <span className="rounded-full bg-[#EDF3E4] text-[#3C5022] px-2 py-0.5 text-[10.5px] font-semibold">
                          {copy.trips.familyFriendly}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5F503A]">
                      {stay.rating != null && (
                        <span className="inline-flex items-center gap-0.5 font-bold text-[#352A18]">
                          <Star className="w-3.5 h-3.5 fill-[#DF9F2C] text-[#DF9F2C]" />
                          {stay.rating.toFixed(1)}
                          {stay.review_count > 0 ? ` (${stay.review_count.toLocaleString()})` : ''}
                        </span>
                      )}
                      {stay.distance_to_landmark_en && (
                        <span className="inline-flex items-center gap-0.5 truncate">
                          <MapPin className="w-3 h-3 text-[#8E6524]" />
                          {lang === 'ar' ? stay.distance_to_landmark_ar : stay.distance_to_landmark_en}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="text-[14px] font-extrabold text-[#312615]">
                        {stay.price_aed > 0 ? (
                          <>
                            AED {stay.price_aed.toLocaleString()}{' '}
                            <span className="text-[11px] font-normal text-[#6C5D45]">
                              {copy.trips.perNight}
                            </span>
                          </>
                        ) : (
                          <span className="text-[11.5px] font-semibold text-[#6C5D45]">
                            {lang === 'ar' ? stay.price_unit_ar : stay.price_unit_en}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => confirmTrip(chosenTransport, stay)}
                        className="gold-pill rounded-full px-4 py-1 text-xs font-bold"
                      >
                        {copy.trips.view}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Recent Confirmed Trips Pill List */}
        {bookings.length > 0 && (
          <section className="space-y-2 pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A684C] px-1">
              {lang === 'ar' ? 'خطط رحلاتك' : 'Your Trip Plans'}
            </h3>
            {bookings.slice(0, 3).map((b) => (
              <button
                key={b.reference}
                type="button"
                onClick={() => setConfirmedBooking(b)}
                className="w-full glass-tile rounded-[18px] px-3.5 py-2.5 flex items-center justify-between text-start"
              >
                <div>
                  <div className="text-xs font-bold text-[#312615]">
                    {lang === 'ar' ? b.destination_ar : b.destination_en}
                  </div>
                  <div className="text-[11px] text-[#6C5D45]">
                    {b.reference} · {lang === 'ar' ? b.dates_ar : b.dates_en}
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-[#7D6C52] ${isRtl ? 'rotate-180' : ''}`} />
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  );
};
