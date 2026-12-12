import { whatsappUrl } from '../data/dataset';

export type WhatsAppApiMode = 'edge_function' | 'cloud_api_direct' | 'wa_me_fallback';

export interface WhatsAppDispatchRequest {
  recipientPhone: string;
  bodyText: string;
  context: 'souq_order' | 'sos_pin' | 'restaurant_booking';
  recipientLabel?: string;
}

export interface WhatsAppDispatchResult {
  ok: boolean;
  mode: WhatsAppApiMode;
  messageId?: string;
  fallbackUrl: string;
  statusNote_en: string;
  statusNote_ar: string;
  errorDetail?: string;
}

function normalizeWhatsAppDigits(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('971')) return digits;
  if (digits.startsWith('0')) return `971${digits.slice(1)}`;
  return digits;
}

function getSupabaseOrigin(): string | null {
  const raw = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return raw.replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
}

export function getWhatsAppApiMode(): WhatsAppApiMode {
  const useEdge = (import.meta.env.VITE_WHATSAPP_USE_EDGE_FUNCTION as string | undefined) === 'true';
  if (useEdge && getSupabaseOrigin()) return 'edge_function';

  const phoneId = (import.meta.env.VITE_WHATSAPP_PHONE_NUMBER_ID as string | undefined)?.trim();
  const accessToken = (import.meta.env.VITE_WHATSAPP_ACCESS_TOKEN as string | undefined)?.trim();
  if (phoneId && accessToken) return 'cloud_api_direct';

  return 'wa_me_fallback';
}

export function isWhatsAppCloudApiLive(): boolean {
  return getWhatsAppApiMode() !== 'wa_me_fallback';
}

/**
 * Official Meta WhatsApp Business Cloud API dispatcher (`graph.facebook.com/v21.0`).
 * - Mode 1 (`edge_function`): Posts to `${SUPABASE_URL}/functions/v1/whatsapp-send` (recommended production setup; keeps Meta Bearer token server-side).
 * - Mode 2 (`cloud_api_direct`): Posts directly to `https://graph.facebook.com/v21.0/{VITE_WHATSAPP_PHONE_NUMBER_ID}/messages` when local `.env` credentials are configured.
 * - Mode 3 (`wa_me_fallback`): Builds a pre-filled `https://wa.me/` handoff link when Cloud API credentials aren't configured or when offline in the desert.
 */
export async function dispatchWhatsAppMessage(
  req: WhatsAppDispatchRequest
): Promise<WhatsAppDispatchResult> {
  const digits = normalizeWhatsAppDigits(req.recipientPhone);
  const fallbackUrl = digits
    ? whatsappUrl(digits, req.bodyText)
    : `https://wa.me/?text=${encodeURIComponent(req.bodyText)}`;

  const mode = getWhatsAppApiMode();

  // Offline desert resilience — always allow instant wa.me queueing
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      mode: 'wa_me_fallback',
      fallbackUrl,
      statusNote_en: 'Offline mode — prepared direct WhatsApp handoff link.',
      statusNote_ar: 'وضع عدم الاتصال — تم تجهيز رابط واتساب المباشر.',
    };
  }

  // MODE 1: Supabase Edge Function (`supabase/functions/whatsapp-send/index.ts`)
  if (mode === 'edge_function' && digits) {
    const origin = getSupabaseOrigin();
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';
    try {
      const res = await fetch(`${origin}/functions/v1/whatsapp-send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(anonKey ? { Authorization: `Bearer ${anonKey}`, apikey: anonKey } : {}),
        },
        body: JSON.stringify({
          to: digits,
          message: req.bodyText,
          context: req.context,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messageId?: string;
        messages?: { id?: string }[];
        error?: string;
      };
      if (res.ok) {
        const wamid = data.messageId || data.messages?.[0]?.id || `wamid.${Date.now()}`;
        return {
          ok: true,
          mode: 'edge_function',
          messageId: wamid,
          fallbackUrl,
          statusNote_en: `Dispatched via WhatsApp Cloud API (${wamid.slice(0, 18)}...)`,
          statusNote_ar: `تم الإرسال عبر واجهة واتساب السحابية (${wamid.slice(0, 18)}...)`,
        };
      }
      return {
        ok: false,
        mode: 'edge_function',
        fallbackUrl,
        errorDetail: data.error || `HTTP ${res.status}`,
        statusNote_en: 'Edge Function unavailable — tap below to open WhatsApp directly.',
        statusNote_ar: 'تعذّر الاتصال بالخادم — اضغط أدناه لفتح واتساب مباشرة.',
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'edge_function',
        fallbackUrl,
        errorDetail: err instanceof Error ? err.message : 'Network error',
        statusNote_en: 'Network interrupted — tap below to open WhatsApp directly.',
        statusNote_ar: 'انقطع الاتصال — اضغط أدناه لفتح واتساب مباشرة.',
      };
    }
  }

  // MODE 2: Direct Meta WhatsApp Business Cloud API v21.0
  if (mode === 'cloud_api_direct' && digits) {
    const phoneNumberId = (import.meta.env.VITE_WHATSAPP_PHONE_NUMBER_ID as string).trim();
    const accessToken = (import.meta.env.VITE_WHATSAPP_ACCESS_TOKEN as string).trim();
    const apiVersion = (import.meta.env.VITE_WHATSAPP_API_VERSION as string | undefined)?.trim() || 'v21.0';
    try {
      const res = await fetch(
        `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: digits,
            type: 'text',
            text: {
              preview_url: req.context === 'sos_pin',
              body: req.bodyText,
            },
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
        error?: { message?: string };
      };
      if (res.ok) {
        const wamid = data.messages?.[0]?.id || `wamid.${Date.now()}`;
        return {
          ok: true,
          mode: 'cloud_api_direct',
          messageId: wamid,
          fallbackUrl,
          statusNote_en: `Sent via Meta WhatsApp Cloud API · ID ${wamid.slice(0, 18)}`,
          statusNote_ar: `تم الإرسال عبر WhatsApp Cloud API · رقم ${wamid.slice(0, 18)}`,
        };
      }
      return {
        ok: false,
        mode: 'cloud_api_direct',
        fallbackUrl,
        errorDetail: data.error?.message || `HTTP ${res.status}`,
        statusNote_en: `WhatsApp API returned ${data.error?.message || res.status} — direct WhatsApp link ready.`,
        statusNote_ar: 'تعذّر الإرسال السحابي — رابط واتساب المباشر جاهز أدناه.',
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'cloud_api_direct',
        fallbackUrl,
        errorDetail: err instanceof Error ? err.message : 'Network error',
        statusNote_en: 'Could not reach Graph API — direct WhatsApp link ready.',
        statusNote_ar: 'تعذّر الوصول لواجهة واتساب — رابط واتساب المباشر جاهز.',
      };
    }
  }

  // MODE 3: Seamless wa.me fallback when Cloud API credentials are not yet configured
  return {
    ok: false,
    mode: 'wa_me_fallback',
    fallbackUrl,
    statusNote_en:
      'WhatsApp Cloud API ready (add Meta credentials in .env or deploy supabase/functions/whatsapp-send). Opening WhatsApp direct.',
    statusNote_ar:
      'واجهة واتساب السحابية جاهزة للربط (أضف مفاتيح Meta أو فعّل Edge Function). تم تجهيز الفتح المباشر في واتساب.',
  };
}
