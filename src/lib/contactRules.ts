// Format rules for phone numbers and tax IDs (GSTIN / PAN). A copy of
// src-tauri/src/core/contact_rules.rs, which decides; change both (and the test examples) together.

const PHONE_CHARS = 'Phone can only have digits, spaces, hyphens and a leading +91';
const PHONE_FORM = 'Enter a 10-digit mobile number, or a landline with its STD code';
const TAX_ID_FORM = 'Enter a 15-character GSTIN or a 10-character PAN';

const ALLOWED_PHONE_CHARS = /^\+?[0-9 -]*$/;
const PHONE = /^([6-9]\d{9}|0[1-9]\d{9}|\+91[1-9]\d{9})$/;
/** Every prefix of a number `PHONE` accepts (after spaces and hyphens are removed). */
const PHONE_PREFIX = /^([6-9]\d{0,9}|0([1-9]\d{0,9})?|\+(9(1([1-9]\d{0,9})?)?)?)?$/;
const TAX_ID = /^(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]{3}|[A-Z]{5}\d{4}[A-Z])$/i;

const digitsOf = (phone: string) => phone.replace(/[ -]/g, '');

/**
 * `loaded` is the saved value a form opened with: an unchanged one is not checked, so an old
 * invalid number never blocks other edits.
 */
export function phoneProblem(raw: string, loaded = ''): string | null {
  const phone = raw.trim();
  if (!phone || phone === loaded.trim()) return null;
  if (!ALLOWED_PHONE_CHARS.test(phone)) return PHONE_CHARS;
  return PHONE.test(digitsOf(phone)) ? null : PHONE_FORM;
}

/** True when typing more characters can never make the phone valid, so it can warn right away. */
export function phoneCannotRecover(raw: string): boolean {
  const phone = raw.trim();
  return !!phone && (!ALLOWED_PHONE_CHARS.test(phone) || !PHONE_PREFIX.test(digitsOf(phone)));
}

export function taxIdProblem(raw: string, loaded = ''): string | null {
  const taxId = raw.trim();
  if (!taxId || taxId === loaded.trim()) return null;
  return TAX_ID.test(taxId) ? null : TAX_ID_FORM;
}
