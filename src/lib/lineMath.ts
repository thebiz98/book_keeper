/**
 * Entry-row input arithmetic (DD-56 amendment 2026-12-05, DD-82): `qty × rate` and `total ÷ qty`.
 * Display and input only. Bill previews and the save recompute every figure from the rates sent,
 * so nothing here decides what is stored.
 *
 * Roundtrip: with a total of at most 2 decimals and `rate = total / qty` kept at full precision,
 * `round2(qty × rate)` (what the backend stores) gives the typed total back. Shared vectors:
 * `src-tauri/tests/fixtures/line_total_vectors.json`.
 */
import { round2 } from './money';

/** A total the user may type: digits with at most 2 decimals (rupees and paise). */
export const TOTAL_RE = /^\d*\.?\d{0,2}$/;

/** `''` and `'.'` are not numbers yet. */
export function parseAmount(text: string): number {
  const t = text.trim();
  if (t === '' || t === '.') return NaN;
  return Number(t);
}

/** The line total the backend will compute: `round2(qty × rate)`. */
export function lineTotal(qty: number, rate: number): number {
  return round2(qty * rate);
}

/** The rate a typed total implies. Not rounded. The caller guarantees `qty > 0`. */
export function rateFromTotal(qty: number, total: number): number {
  return total / qty;
}
