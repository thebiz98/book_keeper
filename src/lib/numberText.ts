/** The rule for every box that takes a number: digits and one decimal point. */

const POSITIVE = /^\d*\.?\d*$/;
const SIGNED = /^-?\d*\.?\d*$/;

/**
 * The text to keep after an edit, or `null` to refuse it. Spaces, commas and ₹ are dropped, so a
 * pasted `₹1,200` becomes `1200`. `previous` is what the box held: when that already breaks the
 * rule (a stored `1e-7`), deleting from it is allowed, so the box never locks.
 */
export function cleanNumberText(raw: string, allowNegative: boolean, previous = ''): string | null {
  const rule = allowNegative ? SIGNED : POSITIVE;
  const text = raw.replace(/[\s,₹]/g, '');
  if (rule.test(text)) return text;
  return raw.length < previous.length && !rule.test(previous) ? raw : null;
}

/** The number the text means; `null` for `''`, `.`, `-` and anything else unreadable. */
export function parseNumberText(text: string): number | null {
  if (text.trim() === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
