/**
 * WhatsApp needs a mobile number. In the UAE, mobiles are +971 5X (50, 52, 54, 55, 56, 58);
 * landlines (+971 2/3/4/6/7/9) and toll-free 800 numbers can't receive WhatsApp from a Google listing,
 * so a WhatsApp button for them just fails.
 */

/** Digits in international form without '+', e.g. '971501234567'; '' when there's no number. */
export function toInternationalDigits(raw: string | null | undefined): string {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('971')) return digits;
  if (digits.startsWith('0')) return `971${digits.slice(1)}`;
  return digits;
}

export function isUaeMobile(raw: string | null | undefined): boolean {
  return /^9715[024568]\d{7}$/.test(toInternationalDigits(raw));
}

/**
 * The number to use for WhatsApp: an explicitly curated WhatsApp number (from Athar's database or an
 * OpenStreetMap contact:whatsapp tag) is trusted as given; a general phone number is used only if it's a UAE mobile.
 */
export function whatsappNumberFor(place: {
  whatsapp_number?: string | null;
  phone_number?: string | null;
}, options?: { curated?: boolean }): string | null {
  if (place.whatsapp_number && (options?.curated || isUaeMobile(place.whatsapp_number))) {
    return place.whatsapp_number;
  }
  if (isUaeMobile(place.phone_number)) return place.phone_number ?? null;
  return null;
}

/** Sort helper: places reachable on WhatsApp first. Returns -1, 0 or 1 like a comparator. */
export function compareWhatsAppFirst(
  a: { whatsapp_number?: string | null },
  b: { whatsapp_number?: string | null }
): number {
  return Number(Boolean(b.whatsapp_number)) - Number(Boolean(a.whatsapp_number));
}
