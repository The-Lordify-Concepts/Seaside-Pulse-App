// PULSE - phone number helpers (shared by the API and the browser)

/**
 * Turns what a person types into international format (+234...), or null if it cannot be a phone number.
 * Nigerian numbers may be written 0803 123 4567, 803 123 4567, 234803..., or +234 803...
 * Numbers from other countries must start with + (or 00).
 */
export const normalizePhone = (input: unknown, defaultCountry = '234'): string | null => {
  let s = String(input ?? '').trim();
  if (!s) return null;
  const plus = s.startsWith('+') || s.startsWith('00');
  s = s.replace(/[^\d]/g, '');
  if (s.startsWith('00')) s = s.slice(2);
  if (!plus) {
    if (s.startsWith(defaultCountry) && s.length >= defaultCountry.length + 9) {
      // already has the country code, e.g. 2348031234567
    } else if (s.startsWith('0')) s = defaultCountry + s.slice(1);
    else s = defaultCountry + s;
  }
  if (s.length < 10 || s.length > 15) return null;
  if (s.startsWith(defaultCountry) && s.length !== defaultCountry.length + 10) return null; // Nigerian numbers: 10 digits after 234
  return `+${s}`;
};

/** +2348031234567 -> +234 803 *** 4567 (for lists the school office sees) */
export const maskPhone = (p: string | undefined | null): string => {
  if (!p) return '';
  const d = p.replace(/\D/g, '');
  if (d.length < 8) return '••••';
  return `+${d.slice(0, 3)} ${d.slice(3, 6)} *** ${d.slice(-4)}`;
};

/** Digits only, as the WhatsApp API wants it (no + sign). */
export const waNumber = (p: string): string => p.replace(/\D/g, '');
