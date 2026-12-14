import type { DesertUtility, Language, Poi, TransitRoute, Town } from '../types/athar';

/**
 * Client for the `guide-agent` Edge Function (Gemini Flash, grounded in the town data sent with each question).
 * Off unless VITE_GUIDE_USE_AGENT=true and Supabase is configured; the Guide falls back to its built-in,
 * offline answers whenever this returns null.
 */

// The function may spend up to 26 s trying models, plus a few seconds when it starts cold
const AGENT_TIMEOUT_MS = 35_000;
const MAX_PLACES = 60;

export interface GuideAgentAnswer {
  reply: string;
  placeSlugs: string[];
  followUps: string[];
}

export interface GuideHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

function supabaseOrigin(): string | null {
  const raw = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return raw.replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
}

export function isGuideAgentConfigured(): boolean {
  const flag = (import.meta.env.VITE_GUIDE_USE_AGENT as string | undefined)?.trim() === 'true';
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  return flag && Boolean(supabaseOrigin()) && Boolean(key);
}

/**
 * Compact, model-friendly snapshot of what the app knows about a town. Only facts the app already shows
 * the visitor; no personal data. WhatsApp is a yes/no flag, so phone numbers aren't sent for every place.
 */
// Loaders fill a missing utility phone with an emergency number (998, 999) or a generic hotline so
// the SOS call buttons always work. The AI must not present those as the place's own number.
const FILLER_PHONES = new Set(['999', '998', '997', '+971800300', '800300']);
export function ownPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  return FILLER_PHONES.has(phone.replace(/\s/g, '')) ? null : phone;
}

export function buildGuideContext(
  town: Town,
  pois: Poi[],
  transitRoutes: TransitRoute[],
  utilities: DesertUtility[]
) {
  const places = pois
    .filter((p) => p.town === town)
    .slice(0, MAX_PLACES)
    .map((p) => ({
      slug: p.slug,
      name: p.name_en,
      name_ar: p.name_ar,
      category: p.category,
      summary: (p.editorial_summary || p.short_description_en || '').slice(0, 160),
      provenance: p.provenance_badge,
      vehicle_tier: p.vehicle_tier,
      open_now: p.open_now ?? null,
      hours: p.opening_hours_weekdays?.length ? p.opening_hours_weekdays : p.hours || null,
      entry_fee: p.entry_fee || null,
      rating: p.rating ?? null,
      reviews: p.review_count ?? null,
      price_level: p.price_level ?? null,
      cuisine: p.cuisine_en || null,
      whatsapp: Boolean(p.whatsapp_number),
      step_free: p.step_free,
      family_friendly: p.family_friendly,
      best_time: p.best_time_to_visit || null,
    }));
  const transit = transitRoutes
    .filter((r) => r.town === town)
    .slice(0, 12)
    .map((r) => ({
      title: r.title_en,
      type: r.route_type,
      from: r.origin_en,
      to: r.destination_en,
      departure: r.departure_time,
      duration: r.duration_en,
      frequency: r.frequency_en,
      price_aed: r.price_aed,
      notes: r.booking_notes_en,
    }));
  const hospitals = utilities
    .filter((u) => u.town === town && u.utility_type === 'SEHA Hospital')
    .slice(0, 5)
    .map((u) => ({
      name: u.name_en,
      phone: ownPhone(u.phone_number),
      open: u.hours_en || null,
      open_24h: u.open_24h,
      emergency_department: u.has_trauma_er ?? null,
    }));
  // Fuel matters on long desert drives; tyre air is for deflating and reinflating before and after dunes
  const fuel = utilities
    .filter((u) => u.town === town && (u.utility_type === 'ADNOC Fuel' || u.utility_type === 'Tyre Inflation Bay'))
    .slice(0, 8)
    .map((u) => ({
      name: u.name_en,
      type: u.utility_type,
      open: u.hours_en || null,
      open_24h: u.open_24h,
      tyre_air: u.has_tyre_air,
    }));
  return {
    town,
    emergency_numbers: { police: '999', ambulance: '998', civil_defence_fire: '997' },
    places,
    transit,
    hospitals,
    fuel,
  };
}

/** Ask the agent. Resolves to null on any failure, so the caller can fall back to the offline guide. */
export async function askGuideAgent(params: {
  message: string;
  lang: Language;
  town: Town;
  history: GuideHistoryTurn[];
  context: ReturnType<typeof buildGuideContext>;
}): Promise<GuideAgentAnswer | null> {
  if (!isGuideAgentConfigured()) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const origin = supabaseOrigin();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AGENT_TIMEOUT_MS);
  try {
    const res = await fetch(`${origin}/functions/v1/guide-agent`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({
        message: params.message.slice(0, 600),
        lang: params.lang,
        town: params.town,
        history: params.history.slice(-8),
        context: params.context,
      }),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; reply?: string; place_slugs?: string[]; follow_ups?: string[]; error?: string }
      | null;
    if (!res.ok || !data?.ok || !data.reply) {
      // Degrade to the offline guide; keep the reason visible in the console for debugging
      console.warn('[guide-agent] falling back to offline guide:', data?.error || `HTTP ${res.status}`);
      return null;
    }
    return {
      reply: data.reply,
      placeSlugs: Array.isArray(data.place_slugs) ? data.place_slugs : [],
      followUps: Array.isArray(data.follow_ups) ? data.follow_ups : [],
    };
  } catch (err) {
    console.warn('[guide-agent] falling back to offline guide:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
