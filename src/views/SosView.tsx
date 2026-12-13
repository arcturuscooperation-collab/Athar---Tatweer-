import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  Flame,
  Fuel,
  HardHat,
  HeartPulse,
  Landmark,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  PlusSquare,
  Shield,
  Siren,
  Users,
  WifiOff,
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
import { AtharBrandHeader } from '../components/AtharBrandHeader';
import type { DesertUtility } from '../types/athar';

const SOS_OFFLINE_SNAPSHOT_KEY = 'athar_offline_sos_snapshot_v1';
const SOS_CONTACT_KEY = 'athar_sos_whatsapp_contact_v1';

interface Coords {
  lat: number;
  lng: number;
  accuracy?: number;
  source: 'gps' | 'cached' | 'town';
  updatedAt: number;
}

interface CachedUtilityRef {
  name_en: string;
  name_ar: string;
  phone_number: string;
  emergency_number: string | null;
  lat: number;
  lng: number;
  distKm: number;
}

interface OfflineSosSnapshot {
  coords: Coords;
  nearestLandmark: { name_en: string; name_ar: string; distKm: number } | null;
  nearestSeha: CachedUtilityRef | null;
  nearestAdnoc: CachedUtilityRef | null;
  cachedAt: number;
}

function readOfflineSnapshot(): OfflineSosSnapshot | null {
  try {
    const raw = localStorage.getItem(SOS_OFFLINE_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineSosSnapshot;
    if (typeof parsed?.coords?.lat === 'number' && typeof parsed?.coords?.lng === 'number') {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeOfflineSnapshot(snapshot: OfflineSosSnapshot) {
  try {
    localStorage.setItem(SOS_OFFLINE_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore quota errors
  }
}

export const SosView: React.FC = () => {
  const { lang, town, pois, utilities, isOnline, townBannerUrl } = useApp();
  const copy = getCopy(lang);
  const townCoord = TOWN_COORDS[town];

  const [cachedSnapshot, setCachedSnapshot] = useState<OfflineSosSnapshot | null>(() =>
    readOfflineSnapshot()
  );

  const [coords, setCoords] = useState<Coords>(() => {
    const snap = readOfflineSnapshot();
    if (snap?.coords) {
      return { ...snap.coords, source: 'cached' };
    }
    return {
      lat: townCoord.lat,
      lng: townCoord.lng,
      source: 'town',
      updatedAt: Date.now(),
    };
  });

  // Update fallback coordinates when town switches if we don't have a live GPS fix
  useEffect(() => {
    if (coords.source !== 'gps') {
      setCoords({
        lat: townCoord.lat,
        lng: townCoord.lng,
        source: 'town',
        updatedAt: Date.now(),
      });
    }
  }, [town, townCoord.lat, townCoord.lng, coords.source]);

  const requestGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          source: 'gps',
          updatedAt: Date.now(),
        });
      },
      () => {
        // Keep cached or town coordinates seamlessly for offline desert resilience
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
  }, []);

  useEffect(() => {
    requestGps();
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          source: 'gps',
          updatedAt: Date.now(),
        });
      },
      () => {
        // Gracefully ignore permission denial / offline GPS unavailability
      },
      { enableHighAccuracy: true, maximumAge: 30000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [requestGps]);

  // Nearest landmark from verified POIs
  const nearestLandmark = useMemo(() => {
    const townPois = pois.filter((p) => p.town === town);
    const list = townPois.length > 0 ? townPois : pois;
    if (list.length === 0) return cachedSnapshot?.nearestLandmark || null;
    const sorted = [...list].sort(
      (a, b) =>
        haversineKm(coords.lat, coords.lng, a.lat, a.lng) -
        haversineKm(coords.lat, coords.lng, b.lat, b.lng)
    );
    const best = sorted[0];
    return {
      name_en: best.name_en,
      name_ar: best.name_ar,
      distKm: Math.max(0.2, haversineKm(coords.lat, coords.lng, best.lat, best.lng)),
    };
  }, [pois, coords.lat, coords.lng, town, cachedSnapshot]);

  // Compute nearest SEHA Hospital & nearest ADNOC Station across live/cached utilities
  const { nearestSeha, nearestAdnoc, nearbyHelp } = useMemo(() => {
    const townUtils = utilities.filter((u) => u.town === town);
    const pool = townUtils.length > 0 ? townUtils : utilities;

    const findNearestByType = (type: DesertUtility['utility_type']): CachedUtilityRef | null => {
      const matches = pool.filter((u) => u.utility_type === type);
      if (matches.length === 0) return null;
      const best = [...matches].sort(
        (a, b) =>
          haversineKm(coords.lat, coords.lng, a.lat, a.lng) -
          haversineKm(coords.lat, coords.lng, b.lat, b.lng)
      )[0];
      return {
        name_en: best.name_en,
        name_ar: best.name_ar,
        phone_number: best.phone_number,
        emergency_number: best.emergency_number,
        lat: best.lat,
        lng: best.lng,
        distKm: Math.max(0.5, haversineKm(coords.lat, coords.lng, best.lat, best.lng)),
      };
    };

    const seha = findNearestByType('SEHA Hospital') || cachedSnapshot?.nearestSeha || null;
    const adnoc = findNearestByType('ADNOC Fuel') || cachedSnapshot?.nearestAdnoc || null;

    const prioritized = [...pool].sort((a, b) => {
      const rank = (t: string) =>
        t === 'SEHA Hospital'
          ? 0
          : t === 'ADNOC Fuel'
            ? 1
            : t === 'Police Station'
              ? 2
              : t === 'Civil Defence'
                ? 3
                : 4;
      if (rank(a.utility_type) !== rank(b.utility_type)) {
        return rank(a.utility_type) - rank(b.utility_type);
      }
      return (
        haversineKm(coords.lat, coords.lng, a.lat, a.lng) -
        haversineKm(coords.lat, coords.lng, b.lat, b.lng)
      );
    });

    return {
      nearestSeha: seha,
      nearestAdnoc: adnoc,
      nearbyHelp: prioritized.slice(0, 4),
    };
  }, [utilities, coords.lat, coords.lng, town, cachedSnapshot]);

  // Persist complete Offline SOS Recovery Snapshot (coords + nearest SEHA + nearest ADNOC + landmark) to localStorage
  useEffect(() => {
    const snap: OfflineSosSnapshot = {
      coords,
      nearestLandmark,
      nearestSeha,
      nearestAdnoc,
      cachedAt: Date.now(),
    };
    writeOfflineSnapshot(snap);
    setCachedSnapshot(snap);
  }, [coords, nearestLandmark?.name_en, nearestSeha?.name_en, nearestAdnoc?.name_en]);

  // Hold-for-3-seconds SOS Orb logic (Page 10 -> Page 11)
  const [holdProgress, setHoldProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [sendingMode, setSendingMode] = useState(false);
  const [countdown, setCountdown] = useState(28);
  const [copied, setCopied] = useState(false);
  const [emergencyContact, setEmergencyContact] = useState<string>(() => {
    try {
      return localStorage.getItem(SOS_CONTACT_KEY) || '';
    } catch {
      return '';
    }
  });
  const [sosWaSending, setSosWaSending] = useState(false);
  const [sosWaResult, setSosWaResult] = useState<WhatsAppDispatchResult | null>(null);
  const rafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem(SOS_CONTACT_KEY, emergencyContact);
    } catch {
      // ignore
    }
  }, [emergencyContact]);

  const startHold = () => {
    setHolding(true);
    holdStartRef.current = performance.now();
    const tick = (now: number) => {
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(1, elapsed / 3000);
      setHoldProgress(pct);
      if (pct >= 1) {
        setHolding(false);
        setHoldProgress(0);
        setCountdown(28);
        setSendingMode(true);
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const cancelHold = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setHolding(false);
    setHoldProgress(0);
  };

  useEffect(() => {
    if (!sendingMode) return;
    const id = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sendingMode]);

  const coordString = `${coords.lat.toFixed(4)} N, ${coords.lng.toFixed(4)} E`;
  const whatsappSosText =
    lang === 'ar'
      ? `🚨 نداء طوارئ عبر تطبيق أثر (Athar SOS)\nموقعي المباشر: ${coordString}\nأقرب معلم: ${
          nearestLandmark?.name_ar || town
        }\nأقرب مستشفى صحة: ${nearestSeha?.name_ar || 'مستشفى صحة'} (${
          nearestSeha ? `${nearestSeha.distKm.toFixed(1)} كم` : ''
        })\nأقرب محطة أدنوك: ${nearestAdnoc?.name_ar || 'محطة أدنوك'} (${
          nearestAdnoc ? `${nearestAdnoc.distKm.toFixed(1)} كم` : ''
        })\nرابط الخريطة: ${googleMapsUrl(coords.lat, coords.lng)}`
      : `🚨 ATHAR DESERT SOS EMERGENCY\nMy GPS: ${coordString}\nNearest landmark: ${
          nearestLandmark?.name_en || town
        }\nNearest SEHA Hospital: ${nearestSeha?.name_en || 'SEHA Hospital'} (${
          nearestSeha ? `${nearestSeha.distKm.toFixed(1)} km` : ''
        })\nNearest ADNOC Station: ${nearestAdnoc?.name_en || 'ADNOC'} (${
          nearestAdnoc ? `${nearestAdnoc.distKm.toFixed(1)} km` : ''
        })\nGoogle Maps pin: ${googleMapsUrl(coords.lat, coords.lng)}`;

  const cleanEmergencyDigits = emergencyContact.replace(/[^0-9]/g, '');
  const whatsappSosHref = cleanEmergencyDigits
    ? `https://wa.me/${cleanEmergencyDigits}?text=${encodeURIComponent(whatsappSosText)}`
    : `https://wa.me/?text=${encodeURIComponent(whatsappSosText)}`;

  const handleDispatchSosWhatsApp = async () => {
    setSosWaSending(true);
    const res = await dispatchWhatsAppMessage({
      recipientPhone: emergencyContact,
      bodyText: whatsappSosText,
      context: 'sos_pin',
      recipientLabel: 'Emergency Contact',
    });
    setSosWaSending(false);
    setSosWaResult(res);
  };

  const handleCopyCoords = async () => {
    try {
      await navigator.clipboard.writeText(whatsappSosText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // =========================================================================
  // SOS SENDING OVERLAY (Page 11 — "Sharing your location...")
  // =========================================================================
  if (sendingMode) {
    const step1Done = countdown <= 27;
    const step2Done = countdown <= 24;
    const step3Done = countdown <= 20;
    const ringProgress = (28 - countdown) / 28;
    const dashOffset = 283 * (1 - Math.min(1, ringProgress + 0.12));

    return (
      <div className="pb-28 min-h-[calc(100dvh-20px)] relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-72 pointer-events-none">
          <img
            src={townBannerUrl || IMAGES.fort}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-80"
            style={{
              maskImage: 'linear-gradient(180deg, black 40%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(180deg, black 40%, transparent 100%)',
            }}
          />
        </div>

        <AtharBrandHeader compact subtitleMode="tagline" showTownPicker={false} />

        <div className="relative z-10 px-4 pt-4">
          <div className="glass-panel rounded-[30px] p-5 text-center space-y-4">
            <div className="relative w-32 h-32 mx-auto flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r="45"
                  fill="none"
                  stroke="rgba(155, 22, 16, 0.22)"
                  strokeWidth="6"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="45"
                  fill="none"
                  stroke="#9E1A14"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray="283"
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-700"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="sos-accent-text text-[28px] font-extrabold text-[#8E1510] leading-none tabular-nums">
                  0:{countdown.toString().padStart(2, '0')}
                </span>
                <span className="text-[11px] font-semibold text-[#7A443C] mt-1">
                  {countdown === 0 ? copy.sos.sent : copy.sos.sending}
                </span>
              </div>
            </div>

            <div>
              <h1 className="text-[22px] font-extrabold text-[#312615]">
                {copy.sos.sharingLocation}
              </h1>
              <p className="text-xs text-[#64553F] mt-1 leading-relaxed">
                {copy.sos.sharingDesc}
              </p>
            </div>

            <div className="space-y-2 text-start">
              {[
                { icon: MapPin, label: copy.sos.step1, done: step1Done },
                { icon: Siren, label: copy.sos.step2, done: step2Done },
                { icon: Users, label: copy.sos.step3, done: step3Done },
              ].map((s) => {
                const Icon = s.icon;
                return (
                  <div
                    key={s.label}
                    className="glass-tile rounded-[18px] px-3.5 py-3 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-[#6A5A40]" />
                      <span className="text-[13px] font-semibold text-[#312615]">{s.label}</span>
                    </div>
                    {s.done ? (
                      <span className="w-5 h-5 rounded-full bg-[#9E1A14] text-white flex items-center justify-center">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    ) : (
                      <span className="w-5 h-5 rounded-full border-2 border-[#9E1A14]/45 border-t-[#9E1A14] animate-spin" />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-2.5 pt-1">
              <a
                href="tel:999"
                className="sos-pill w-full rounded-full py-3.5 px-5 text-[16px] font-extrabold flex items-center justify-center gap-2"
              >
                <Phone className="w-5 h-5" />
                <span>{copy.sos.call999}</span>
              </a>

              <a
                href={whatsappSosHref}
                target="_blank"
                rel="noopener noreferrer"
                className="whatsapp-olive-pill w-full rounded-full py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{copy.sos.whatsappSos}</span>
              </a>

              <button
                id="sos-cancel-sending"
                type="button"
                onClick={() => setSendingMode(false)}
                className="text-sm font-semibold text-[#5C4C35] underline underline-offset-4 pt-1"
              >
                {copy.sos.cancel}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SOS HOME SCREEN (Page 10 — Offline-Resilient Recovery Card)
  // =========================================================================
  const holdCircumference = 2 * Math.PI * 66;
  const holdOffset = holdCircumference * (1 - holdProgress);

  return (
    <div className="pb-28 relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-72 pointer-events-none">
        <img
          src={townBannerUrl || IMAGES.fort}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-55"
          style={{
            maskImage: 'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, black 40%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, black 40%, transparent 100%)',
          }}
        />
      </div>

      <AtharBrandHeader subtitleMode="motto" />

      <div className="relative z-10 px-4 space-y-3.5">
        {/* Offline status notice when signal drops */}
        {!isOnline && (
          <div className="rounded-[18px] bg-[#3A281A]/90 text-[#FBEFD8] px-3.5 py-2 flex items-center gap-2 text-xs font-semibold">
            <WifiOff className="w-4 h-4 text-[#F3BE63] shrink-0" />
            <span>
              {lang === 'ar'
                ? 'وضع عدم الاتصال نشط — إحداثيات GPS وأقرب مستشفى صحة ومحطة أدنوك محفوظة على جهازك.'
                : 'Offline Mode Active — GPS, nearest SEHA hospital & ADNOC station are cached on-device.'}
            </span>
          </div>
        )}

        {/* SOS Title + Hold-for-3-seconds Glowing Deep Crimson Orb (Page 10) */}
        <div className="text-center pt-1">
          <h1 className="sos-accent-text text-[36px] font-black text-[#8F1510] leading-none tracking-tight">
            SOS
          </h1>
          <p className="text-sm font-semibold text-[#4B3D2A] mt-0.5">{copy.sos.helpIsClose}</p>

          <div className="relative w-36 h-36 mx-auto my-4 flex items-center justify-center select-none">
            <svg
              viewBox="0 0 144 144"
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
            >
              <circle
                cx="72"
                cy="72"
                r="66"
                fill="none"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="5"
              />
              <circle
                cx="72"
                cy="72"
                r="66"
                fill="none"
                stroke="#FFF4E8"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={holdCircumference}
                strokeDashoffset={holdOffset}
              />
            </svg>

            <button
              id="sos-hold-orb"
              type="button"
              onPointerDown={startHold}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  setCountdown(28);
                  setSendingMode(true);
                }
              }}
              className={`sos-orb w-32 h-32 rounded-full text-white flex flex-col items-center justify-center transition-transform ${
                holding ? 'scale-95' : 'hover:scale-[1.02]'
              }`}
              aria-label="Hold for 3 seconds to activate SOS"
            >
              <Siren className="w-7 h-7 stroke-[2]" />
              <span className="text-[22px] font-black tracking-wide leading-tight mt-0.5">SOS</span>
              <span className="text-[10px] font-semibold text-white/95 px-2 leading-tight">
                {holding ? copy.sos.keepHolding : copy.sos.hold3Seconds}
              </span>
            </button>
          </div>
        </div>

        {/* "You are here" Offline-Resilient GPS Recovery Card (Page 10) */}
        <section className="glass-panel rounded-[26px] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-[15px] text-[#312615]">
              <MapPin className="w-4 h-4 text-[#8E6524]" />
              <span>{copy.sos.youAreHere}</span>
            </div>
            <button
              type="button"
              onClick={requestGps}
              className="text-[10.5px] font-semibold text-[#5E6D35] bg-[#EDF3E4]/90 border border-[#C3D2A5] rounded-full px-2.5 py-0.5 inline-flex items-center gap-1 hover:brightness-95"
            >
              <Crosshair className="w-3 h-3" />
              <span>{copy.sos.lastUpdated}</span>
            </button>
          </div>

          <div className="flex items-stretch gap-3">
            <a
              href={googleMapsUrl(coords.lat, coords.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="relative w-24 rounded-[18px] overflow-hidden shrink-0 border border-white/80 shadow-sm bg-[#DDD2B8]"
              aria-label="Open my coordinates in Google Maps"
            >
              <img
                src={townBannerUrl || (town === 'Liwa' ? IMAGES.dunes : IMAGES.oasis)}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-85"
              />
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="w-10 h-10 rounded-full bg-[#687939]/35 flex items-center justify-center">
                  <span className="w-3.5 h-3.5 rounded-full bg-[#4E6327] ring-2 ring-white shadow" />
                </span>
              </div>
            </a>

            <div className="flex-1 min-w-0 space-y-1.5 text-[11.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#72634C]">{copy.sos.location}</span>
                <span className="font-bold text-[#312615] truncate">
                  {lang === 'ar'
                    ? `${townCoord.label_ar}، ${townCoord.emirate_ar}`
                    : `${townCoord.label_en}, ${townCoord.emirate_en}`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#72634C]">{copy.sos.latitude}</span>
                <span className="font-bold text-[#312615] tabular-nums" dir="ltr">
                  {coords.lat.toFixed(4)} N
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#72634C]">{copy.sos.longitude}</span>
                <span className="font-bold text-[#312615] tabular-nums" dir="ltr">
                  {coords.lng.toFixed(4)} E
                </span>
              </div>
              <div className="flex flex-col gap-0.5 pt-0.5">
                <span className="text-[10.5px] text-[#72634C]">{copy.sos.nearestLandmark}</span>
                <span className="font-bold text-[#312615] inline-flex items-center gap-1 leading-snug">
                  <Landmark className="w-3 h-3 text-[#8E6524] shrink-0" />
                  <span className="truncate">
                    {nearestLandmark
                      ? lang === 'ar'
                        ? nearestLandmark.name_ar
                        : nearestLandmark.name_en
                      : town}
                  </span>
                </span>
              </div>

              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  id="sos-copy-coords"
                  type="button"
                  onClick={handleCopyCoords}
                  className="gold-pill rounded-full px-3 py-1 text-[11px] font-bold inline-flex items-center gap-1"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? copy.sos.copied : copy.sos.copy}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Cached Offline Nearest SEHA Hospital + ADNOC Station Quick Strip */}
          {(nearestSeha || nearestAdnoc) && (
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              {nearestSeha && (
                <a
                  href={googleMapsUrl(nearestSeha.lat, nearestSeha.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="glass-tile rounded-[16px] p-2.5 flex items-start gap-2 hover:bg-white/75 transition"
                >
                  <HeartPulse className="w-4 h-4 text-[#C62828] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-bold uppercase text-[#8A3B22]">
                      {lang === 'ar' ? 'أقرب مستشفى صحة' : 'Nearest SEHA'}
                    </div>
                    <div className="text-[11px] font-bold text-[#312615] truncate">
                      {lang === 'ar' ? nearestSeha.name_ar : nearestSeha.name_en}
                    </div>
                    <div className="text-[10px] text-[#6B5B44]">{nearestSeha.distKm.toFixed(1)} km</div>
                  </div>
                </a>
              )}
              {nearestAdnoc && (
                <a
                  href={googleMapsUrl(nearestAdnoc.lat, nearestAdnoc.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="glass-tile rounded-[16px] p-2.5 flex items-start gap-2 hover:bg-white/75 transition"
                >
                  <Fuel className="w-4 h-4 text-[#1D5FD6] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-bold uppercase text-[#1E4A99]">
                      {lang === 'ar' ? 'أقرب محطة أدنوك' : 'Nearest ADNOC'}
                    </div>
                    <div className="text-[11px] font-bold text-[#312615] truncate">
                      {lang === 'ar' ? nearestAdnoc.name_ar : nearestAdnoc.name_en}
                    </div>
                    <div className="text-[10px] text-[#6B5B44]">{nearestAdnoc.distKm.toFixed(1)} km</div>
                  </div>
                </a>
              )}
            </div>
          )}

          {/* Emergency Contact WhatsApp Input + 1-tap WhatsApp Cloud API / Offline SOS Pin */}
          <div className="space-y-2 pt-0.5">
            <input
              id="sos-emergency-phone"
              type="tel"
              value={emergencyContact}
              onChange={(e) => {
                setEmergencyContact(e.target.value);
                setSosWaResult(null);
              }}
              dir="ltr"
              placeholder={
                lang === 'ar'
                  ? 'رقم واتساب لجهة الطوارئ (+97150xxxxxxx اختياري)'
                  : 'Emergency WhatsApp number (+97150xxxxxxx optional)'
              }
              className="w-full glass-tile rounded-full px-3.5 py-2 text-xs text-[#352B1D] placeholder:text-[#86765C] focus:outline-none"
            />

            <button
              id="sos-whatsapp-pin"
              type="button"
              disabled={sosWaSending}
              onClick={() => void handleDispatchSosWhatsApp()}
              className="whatsapp-olive-pill w-full rounded-full py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-70"
            >
              {sosWaSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <MessageCircle className="w-4 h-4" />
              )}
              <span>
                {isWhatsAppCloudApiLive() && cleanEmergencyDigits
                  ? lang === 'ar'
                    ? 'إرسال موقع SOS عبر WhatsApp API'
                    : 'Send SOS Pin via WhatsApp Cloud API'
                  : copy.sos.whatsappSos}
              </span>
            </button>

            {sosWaResult && (
              <div
                id="sos-whatsapp-result"
                className="rounded-[16px] glass-tile p-2.5 text-[11px] space-y-1.5 athar-fade-up"
              >
                <div className="font-semibold text-[#3C5022]">
                  {lang === 'ar' ? sosWaResult.statusNote_ar : sosWaResult.statusNote_en}
                </div>
                {!sosWaResult.ok && (
                  <a
                    href={sosWaResult.fallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gold-pill w-full rounded-full py-1.5 px-3 text-[11px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'افتح رسالة SOS في واتساب' : 'Open SOS Pin in WhatsApp'}</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                )}
              </div>
            )}
          </div>
        </section>

        {/* 999 / 998 / 997 One-Tap UAE Emergency Numbers (Page 10) */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: copy.sos.police, num: '999', icon: Shield },
            { label: copy.sos.ambulance, num: '998', icon: PlusSquare },
            { label: copy.sos.fire, num: '997', icon: Flame },
          ].map((e) => {
            const Icon = e.icon;
            return (
              <a
                key={e.num}
                href={`tel:${e.num}`}
                className="glass-panel rounded-[20px] px-2.5 py-2.5 flex items-center justify-center gap-2 transition hover:bg-white/80 active:scale-95"
              >
                <Icon className="sos-accent-text w-5 h-5 text-[#8F1510] shrink-0 stroke-[1.9]" />
                <div className="leading-tight">
                  <div className="text-[10.5px] font-semibold text-[#5C4E38]">{e.label}</div>
                  <div className="sos-accent-text text-[17px] font-black text-[#8F1510] tabular-nums">{e.num}</div>
                </div>
              </a>
            );
          })}
        </div>

        {/* Nearby Help List (SEHA Hospital, ADNOC Fuel, Police, Civil Defence) matching Page 10 */}
        <section className="space-y-2">
          <h2 className="text-[19px] font-bold text-[#312615] px-0.5">{copy.sos.nearbyHelp}</h2>
          <div className="space-y-2">
            {nearbyHelp.map((u) => {
              const dist = Math.max(0.6, haversineKm(coords.lat, coords.lng, u.lat, u.lng));
              const Icon =
                u.utility_type === 'SEHA Hospital'
                  ? HeartPulse
                  : u.utility_type === 'Police Station'
                    ? Shield
                    : u.utility_type === 'Civil Defence'
                      ? HardHat
                      : u.utility_type === 'ADNOC Fuel'
                        ? Fuel
                        : Building2;
              return (
                <div
                  key={u.slug}
                  className="glass-panel rounded-[20px] px-3.5 py-2.5 flex items-center gap-3"
                >
                  <div className="w-9 h-9 rounded-full glass-tile flex items-center justify-center text-[#5A4B34] shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-[13.5px] text-[#312615] truncate">
                      {lang === 'ar' ? u.name_ar : u.name_en}
                    </div>
                    <div className="text-[11px] text-[#6B5B44] inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#8E6524]" />
                      <span>{dist.toFixed(1)} km</span>
                      {u.open_24h && <span>· 24/7</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={`tel:${u.emergency_number || u.phone_number}`}
                      className="gold-pill w-9 h-9 rounded-full flex items-center justify-center"
                      aria-label={`Call ${u.name_en}`}
                    >
                      <Phone className="w-4 h-4" />
                    </a>
                    <a
                      href={googleMapsUrl(u.lat, u.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="glass-tile w-9 h-9 rounded-full flex items-center justify-center text-[#4C3E2A]"
                      aria-label={`Directions to ${u.name_en}`}
                    >
                      <Navigation className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
