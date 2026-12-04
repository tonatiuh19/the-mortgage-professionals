/**
 * Optional US phone input — one rule for every public form.
 * Empty is allowed (phone is optional for A2P); if typed it must be a US
 * number: 10 digits, or 11 starting with 1.
 */

export const US_PHONE_ERROR = "Enter a valid US phone number, e.g. (555) 123-4567";

/** Digits only, without a leading US country code "1". */
export function usPhoneDigits(raw: string | null | undefined): string {
  const d = String(raw ?? "").replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
}

/** True when empty, or a valid US number. */
export function isValidOptionalUsPhone(raw: string | null | undefined): boolean {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return true;
  if (/[^\d\s().+-]/.test(trimmed)) return false;
  return usPhoneDigits(trimmed).length === 10;
}

/** As-you-type formatting: "5551234567" → "(555) 123-4567". Never blocks typing. */
export function formatUsPhoneInput(raw: string): string {
  const all = raw.replace(/\D/g, "");
  const d = (all.length > 10 && all.startsWith("1") ? all.slice(1) : all).slice(0, 10);
  if (!d) return "";
  if (d.length < 4) return `(${d}`;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Value to submit: the formatted number, or null when empty. */
export function normalizeOptionalUsPhone(raw: string | null | undefined): string | null {
  const d = usPhoneDigits(raw);
  return d.length === 10 ? formatUsPhoneInput(d) : null;
}
