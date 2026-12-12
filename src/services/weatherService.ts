import { TOWN_COORDS, TOWN_WEATHER, type TownWeather } from '../data/dataset';
import type { Town } from '../types/athar';

const WEATHER_CACHE_KEY = 'athar_open_meteo_cache_v2';

export interface LiveTownWeather extends TownWeather {
  windGustsKmh: number;
  sunriseTime: string;
  sunsetIso: string;
  nextSunsetIso: string | null;
  dustUgm3: number;
  pm10: number;
  pm25: number;
  usAqi: number;
  aqiLabel_en: string;
  aqiLabel_ar: string;
  isLive: boolean;
  isAirQualityLive: boolean;
  fetchedAt: number;
}

export function formatUaeGstTime(nowMs: number, lang: 'en' | 'ar' = 'en'): string {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE' : 'en-GB', {
      timeZone: 'Asia/Dubai',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(nowMs));
  } catch {
    const dubai = new Date(nowMs + 4 * 60 * 60 * 1000);
    const h = dubai.getUTCHours();
    const m = String(dubai.getUTCMinutes()).padStart(2, '0');
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${m} ${h >= 12 ? 'PM' : 'AM'}`;
  }
}

function aqiCategory(aqi: number): { en: string; ar: string } {
  if (aqi <= 50) return { en: 'Good', ar: 'جيد' };
  if (aqi <= 100) return { en: 'Moderate', ar: 'متوسط' };
  if (aqi <= 150) return { en: 'Dusty / Sensitive', ar: 'غبار خفيف' };
  return { en: 'Poor / High Dust', ar: 'غبار مرتفع' };
}

function wmoToCondition(code: number): { en: string; ar: string; icon: 'sun' | 'partly' | 'moon' } {
  if (code === 0) return { en: 'Clear Desert Sky', ar: 'سماء صحراوية صافية', icon: 'sun' };
  if (code <= 2) return { en: 'Mostly Clear', ar: 'صافٍ غالباً', icon: 'partly' };
  if (code === 3) return { en: 'Partly Cloudy', ar: 'غائم جزئياً', icon: 'partly' };
  if (code === 45 || code === 48) return { en: 'Desert Haze / Dust', ar: 'ضباب خفيف أو غبار', icon: 'partly' };
  if (code >= 51 && code <= 67) return { en: 'Light Rain', ar: 'أمطار خفيفة', icon: 'partly' };
  if (code >= 80) return { en: 'Passing Showers', ar: 'زخات مطرية', icon: 'partly' };
  return { en: 'Clear', ar: 'صافٍ', icon: 'sun' };
}

function uvCategory(uv: number): { en: string; ar: string } {
  if (uv >= 11) return { en: 'Extreme', ar: 'شديد جداً' };
  if (uv >= 8) return { en: 'Very High', ar: 'مرتفع جداً' };
  if (uv >= 6) return { en: 'High', ar: 'مرتفع' };
  if (uv >= 3) return { en: 'Moderate', ar: 'متوسط' };
  return { en: 'Low', ar: 'منخفض' };
}

function formatDubaiClock(isoLocal: string): string {
  // Open-Meteo returns local Asia/Dubai ISO like "2026-12-11T17:38"
  const m = isoLocal.match(/T(\d{2}):(\d{2})/);
  if (!m) return '5:40 PM';
  const hh = parseInt(m[1], 10);
  const mm = m[2];
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${mm} ${suffix}`;
}

function parseDubaiIsoToUtcMs(isoLocal: string): number {
  // Asia/Dubai is UTC+04:00 year-round (no DST)
  if (!isoLocal) return Date.now() + 45 * 60 * 1000;
  const withOffset = isoLocal.includes('+') || isoLocal.endsWith('Z') ? isoLocal : `${isoLocal}:00+04:00`;
  const ms = Date.parse(withOffset);
  return Number.isFinite(ms) ? ms : Date.now() + 45 * 60 * 1000;
}

export interface SafeExitCountdown {
  status: 'safe_window' | 'exit_now' | 'after_sunset';
  formatted: string;
  minutesRemaining: number;
  sunsetLabel: string;
}

/**
 * Live ticking Pre-Sunset Safe-Exit Countdown Timer:
 * Recommends exiting soft desert sand 45 minutes before local UAE sunset.
 */
export function computeSafeExitCountdown(
  sunsetIso: string,
  nextSunsetIso: string | null,
  nowMs: number
): SafeExitCountdown {
  const sunsetMs = parseDubaiIsoToUtcMs(sunsetIso);
  const safeExitTargetMs = sunsetMs - 45 * 60 * 1000;
  const sunsetLabel = formatDubaiClock(sunsetIso);

  if (nowMs < safeExitTargetMs) {
    const diffSec = Math.max(0, Math.floor((safeExitTargetMs - nowMs) / 1000));
    const hrs = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    const formatted =
      hrs > 0
        ? `${hrs}h ${mins.toString().padStart(2, '0')}m ${secs.toString().padStart(2, '0')}s`
        : `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    return {
      status: 'safe_window',
      formatted,
      minutesRemaining: Math.ceil(diffSec / 60),
      sunsetLabel,
    };
  }

  if (nowMs < sunsetMs) {
    const diffSec = Math.max(0, Math.floor((sunsetMs - nowMs) / 1000));
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return {
      status: 'exit_now',
      formatted: `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`,
      minutesRemaining: Math.ceil(diffSec / 60),
      sunsetLabel,
    };
  }

  // After today's sunset — compute countdown to tomorrow's safe-exit window
  if (nextSunsetIso) {
    const nextMs = parseDubaiIsoToUtcMs(nextSunsetIso) - 45 * 60 * 1000;
    const diffSec = Math.max(0, Math.floor((nextMs - nowMs) / 1000));
    const hrs = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    return {
      status: 'after_sunset',
      formatted: `${hrs}h ${mins.toString().padStart(2, '0')}m`,
      minutesRemaining: Math.ceil(diffSec / 60),
      sunsetLabel,
    };
  }

  return {
    status: 'after_sunset',
    formatted: '00:00',
    minutesRemaining: 0,
    sunsetLabel,
  };
}

export function getFallbackWeather(town: Town): LiveTownWeather {
  const base = TOWN_WEATHER[town];
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const tomorrow = new Date(now.getTime() + 86400000);
  const tdd = String(tomorrow.getUTCDate()).padStart(2, '0');
  const tmm = String(tomorrow.getUTCMonth() + 1).padStart(2, '0');
  const defaultAqi = town === 'Liwa' ? 54 : 46;
  const aqiCat = aqiCategory(defaultAqi);

  return {
    ...base,
    windGustsKmh: base.windKmh + 8,
    sunriseTime: town === 'Liwa' ? '6:58 AM' : '6:51 AM',
    sunsetIso: `${yyyy}-${mm}-${dd}T${town === 'Liwa' ? '17:42' : '17:34'}`,
    nextSunsetIso: `${tomorrow.getUTCFullYear()}-${tmm}-${tdd}T${town === 'Liwa' ? '17:42' : '17:34'}`,
    dustUgm3: town === 'Liwa' ? 38 : 24,
    pm10: town === 'Liwa' ? 42 : 30,
    pm25: town === 'Liwa' ? 16 : 13,
    usAqi: defaultAqi,
    aqiLabel_en: aqiCat.en,
    aqiLabel_ar: aqiCat.ar,
    isLive: false,
    isAirQualityLive: false,
    fetchedAt: Date.now(),
  };
}

function readWeatherCache(): Partial<Record<Town, LiveTownWeather>> {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
}

function writeWeatherCache(town: Town, weather: LiveTownWeather) {
  try {
    const existing = readWeatherCache();
    existing[town] = weather;
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(existing));
  } catch {
    // ignore
  }
}

export function getInitialWeather(town: Town): LiveTownWeather {
  const cached = readWeatherCache()[town];
  if (cached && typeof cached.usAqi === 'number') return cached;
  return getFallbackWeather(town);
}

/**
 * Fetch live UAE weather + Air Quality & Desert Dust Index in parallel from
 * free keyless Open-Meteo APIs (`api.open-meteo.com` + `air-quality-api.open-meteo.com`).
 */
export async function fetchLiveDesertWeather(town: Town): Promise<LiveTownWeather> {
  const fallback = getInitialWeather(town);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ...fallback, isLive: false, isAirQualityLive: false };
  }

  const { lat, lng } = TOWN_COORDS[town];
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,cloud_cover,wind_speed_10m,wind_gusts_10m,weather_code,uv_index` +
    `&hourly=temperature_2m,weather_code,cloud_cover,precipitation_probability,visibility,wind_speed_10m` +
    `&daily=sunrise,sunset,uv_index_max,precipitation_probability_max` +
    `&timezone=Asia%2FDubai&forecast_days=2`;

  const airQualityUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}` +
    `&current=us_aqi,pm10,pm2_5,dust&timezone=Asia%2FDubai`;

  try {
    const [forecastRes, aqRes] = await Promise.all([
      fetch(forecastUrl),
      fetch(airQualityUrl).catch(() => null),
    ]);
    if (!forecastRes.ok) throw new Error(`Open-Meteo HTTP ${forecastRes.status}`);
    const data = await forecastRes.json();

    let dustUgm3 = fallback.dustUgm3;
    let pm10 = fallback.pm10;
    let pm25 = fallback.pm25;
    let usAqi = fallback.usAqi;
    let isAirQualityLive = false;

    if (aqRes && aqRes.ok) {
      try {
        const aqData = await aqRes.json();
        const aqCur = aqData.current || {};
        if (typeof aqCur.us_aqi === 'number') {
          usAqi = Math.round(aqCur.us_aqi);
          isAirQualityLive = true;
        }
        if (typeof aqCur.dust === 'number') {
          dustUgm3 = Math.round(aqCur.dust);
          isAirQualityLive = true;
        }
        if (typeof aqCur.pm10 === 'number') {
          pm10 = Math.round(aqCur.pm10);
        }
        if (typeof aqCur.pm2_5 === 'number') {
          pm25 = Math.round(aqCur.pm2_5);
        }
      } catch {
        // keep fallback AQ values
      }
    }

    const cur = data.current || {};
    const hourly = data.hourly || {};
    const daily = data.daily || {};

    const tempC = Math.round(Number(cur.temperature_2m ?? fallback.tempC));
    const feelsLikeC = Math.round(Number(cur.apparent_temperature ?? tempC));
    const humidityPct = Math.round(Number(cur.relative_humidity_2m ?? fallback.humidityPct));
    const skyCoverPct = Math.round(Number(cur.cloud_cover ?? fallback.skyCoverPct));
    const windKmh = Math.round(Number(cur.wind_speed_10m ?? fallback.windKmh));
    const windGustsKmh = Math.round(Number(cur.wind_gusts_10m ?? windKmh + 6));
    const weatherCode = Number(cur.weather_code ?? 0);
    const uvIndex = Math.round(Number(cur.uv_index ?? daily.uv_index_max?.[0] ?? fallback.uvIndex));
    const rainChancePct = Math.round(Number(daily.precipitation_probability_max?.[0] ?? 0));

    // Locate current hour slot in hourly arrays
    const times: string[] = Array.isArray(hourly.time) ? hourly.time : [];
    const curIsoPrefix = typeof cur.time === 'string' ? cur.time.slice(0, 13) : '';
    let startIdx = times.findIndex((t) => t.startsWith(curIsoPrefix));
    if (startIdx < 0) startIdx = 0;

    const visibilityMeters = Number(hourly.visibility?.[startIdx] ?? 12000);
    const visibilityKm = Math.max(1, Math.round(visibilityMeters / 1000));

    // Build 6-slot hourly forecast strip
    const hourlyStrip: LiveTownWeather['hourly'] = [];
    for (let offset = 0; offset < 6; offset++) {
      const idx = Math.min(times.length - 1, startIdx + offset);
      const tStr = times[idx] || '';
      const hourMatch = tStr.match(/T(\d{2}):/);
      const hour24 = hourMatch ? parseInt(hourMatch[1], 10) : (14 + offset) % 24;
      const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
      const ampmEn = hour24 >= 12 ? 'PM' : 'AM';
      const ampmAr = hour24 >= 12 ? 'م' : 'ص';
      const code = Number(hourly.weather_code?.[idx] ?? weatherCode);
      const isNight = hour24 >= 18 || hour24 < 6;
      const icon: 'sun' | 'partly' | 'moon' = isNight
        ? 'moon'
        : code <= 1
          ? 'sun'
          : 'partly';
      hourlyStrip.push({
        label_en: offset === 0 ? 'Now' : `${h12} ${ampmEn}`,
        label_ar: offset === 0 ? 'الآن' : `${h12} ${ampmAr}`,
        tempC: Math.round(Number(hourly.temperature_2m?.[idx] ?? tempC)),
        icon,
      });
    }

    // Dynamic Dust, PM10 & Wind Alert logic for UAE desert safety
    let dustAlert_en: string | null = null;
    let dustAlert_ar: string | null = null;
    if (windGustsKmh >= 38 || windKmh >= 28 || visibilityKm < 5 || dustUgm3 >= 140 || pm10 >= 120) {
      dustAlert_en = `Active desert dust & wind advisory (${windKmh} km/h · dust ${dustUgm3} μg/m³ · AQI ${usAqi}). Avoid deep-sand tracks.`;
      dustAlert_ar = `تنبيه غبار ورياح صحراوية نشطة (${windKmh} كم/س · غبار ${dustUgm3} مكغ/م³ · مؤشر الهواء ${usAqi}). تجنّب الرمال العميقة.`;
    } else if (windGustsKmh >= 24 || windKmh >= 18 || dustUgm3 >= 80) {
      dustAlert_en = `Breezy sand drift across exposed dunes (wind ${windKmh} km/h · dust ${dustUgm3} μg/m³).`;
      dustAlert_ar = `نسيم نشط وانجراف خفيف للرمال على الكثبان (الرياح ${windKmh} كم/س · غبار ${dustUgm3} مكغ/م³).`;
    }

    // Dynamic Dark-Sky Stargazing Score (out of 10) using tonight's 8PM–11PM cloud cover + town Bortle class + live dust
    const bortleClass = TOWN_COORDS[town].bortleClass;
    const eveningIndices = times
      .slice(0, 24)
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => /T(20|21|22|23):/.test(t))
      .map(({ i }) => i);

    const avgNightCloud =
      eveningIndices.length > 0
        ? eveningIndices.reduce((acc, i) => acc + Number(hourly.cloud_cover?.[i] ?? skyCoverPct), 0) /
          eveningIndices.length
        : skyCoverPct;

    const baseScore = Math.max(5.8, 10.7 - bortleClass * 0.55);
    const cloudPenalty = (avgNightCloud / 100) * 4.8;
    const humidityPenalty = humidityPct > 65 ? 0.7 : humidityPct > 50 ? 0.3 : 0;
    const visPenalty = visibilityKm < 6 || dustUgm3 >= 110 ? 1.2 : 0;
    const stargazingScore = Number(
      Math.max(2.0, Math.min(9.9, baseScore - cloudPenalty - humidityPenalty - visPenalty)).toFixed(1)
    );

    const stargazingLabel_en =
      stargazingScore >= 8.5
        ? 'Exceptional Dark Sky'
        : stargazingScore >= 6.8
          ? 'Good Stargazing Night'
          : 'Hazy / Partly Cloudy Sky';
    const stargazingLabel_ar =
      stargazingScore >= 8.5
        ? 'سماء مظلمة استثنائية'
        : stargazingScore >= 6.8
          ? 'ليلة جيدة لرصد النجوم'
          : 'سماء غائمة جزئياً أو مغبّرة';

    const sunriseIso: string = daily.sunrise?.[0] || '';
    const sunriseTime = sunriseIso ? formatDubaiClock(sunriseIso) : fallback.sunriseTime;
    const sunsetIso: string = daily.sunset?.[0] || fallback.sunsetIso;
    const nextSunsetIso: string | null = daily.sunset?.[1] || fallback.nextSunsetIso;
    const sunsetTime = formatDubaiClock(sunsetIso);
    const countdown = computeSafeExitCountdown(sunsetIso, nextSunsetIso, Date.now());
    const cond = wmoToCondition(weatherCode);
    const uv = uvCategory(uvIndex);
    const aqiCat = aqiCategory(usAqi);

    const bestOutdoors_en =
      tempC >= 35
        ? 'Best time outdoors: early morning or after 5:30 PM'
        : tempC >= 28
          ? 'Best time outdoors: after 4:30 PM'
          : 'Comfortable desert weather all day';
    const bestOutdoors_ar =
      tempC >= 35
        ? 'أفضل وقت للخروج: الصباح الباكر أو بعد 5:30 مساءً'
        : tempC >= 28
          ? 'أفضل وقت للخروج: بعد 4:30 مساءً'
          : 'أجواء صحراوية لطيفة طوال اليوم';

    const live: LiveTownWeather = {
      tempC,
      feelsLikeC,
      condition_en: cond.en,
      condition_ar: cond.ar,
      skyCoverPct,
      rainChancePct,
      visibilityKm,
      humidityPct,
      uvIndex,
      uvLabel_en: uv.en,
      uvLabel_ar: uv.ar,
      windKmh,
      windGustsKmh,
      dustAlert_en,
      dustAlert_ar,
      bestOutdoors_en,
      bestOutdoors_ar,
      sunriseTime,
      sunsetTime,
      sunsetIso,
      nextSunsetIso,
      safeExitMinutesLeft: countdown.minutesRemaining,
      stargazingScore,
      stargazingLabel_en,
      stargazingLabel_ar,
      bortleClass,
      dustUgm3,
      pm10,
      pm25,
      usAqi,
      aqiLabel_en: aqiCat.en,
      aqiLabel_ar: aqiCat.ar,
      hourly: hourlyStrip.length === 6 ? hourlyStrip : fallback.hourly,
      isLive: true,
      isAirQualityLive,
      fetchedAt: Date.now(),
    };

    writeWeatherCache(town, live);
    return live;
  } catch {
    return { ...fallback, isLive: false, isAirQualityLive: false };
  }
}
