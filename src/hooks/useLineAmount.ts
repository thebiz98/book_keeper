import { useState } from 'react';
import { TOTAL_RE, lineTotal, parseAmount, rateFromTotal } from '@/lib/lineMath';

/**
 * FR-47 / DD-82: the price and Total boxes of an entry row (New Sale, New Purchase).
 *
 * - Price mode (default): the Total box shows `round2(qty × price)` and follows qty and price.
 * - Total mode (a total was typed): the price box shows `total ÷ qty` to 2 decimals. `resolve()`
 *   returns it at full precision, so the saved `round2(qty × rate)` is the typed total.
 * - Editing the price leaves total mode. A qty or unit change calls `freeze()` first: the derived
 *   price is kept (full precision) and the total follows the new qty again.
 */

export type LineAmountField = 'qty' | 'price' | 'total';

export type LineAmountResult =
  | { ok: true; rate: number }
  | { ok: false; field: LineAmountField; message: string };

export interface LineAmountMessages {
  qty?: string;
  price?: string;
}

interface State {
  /** What the price box shows in price mode. */
  priceText: string;
  /** Full-precision rate behind `priceText` when it came from a total (`freeze`). */
  exactRate: number | null;
  /** `null` = the total follows the price; `''` = cleared while editing (counts as untouched). */
  totalText: string | null;
}

const empty = (priceText = ''): State => ({ priceText, exactRate: null, totalText: null });

export function useLineAmount(qty: number, messages: LineAmountMessages = {}) {
  const [s, setS] = useState<State>(empty);

  const qtyOk = Number.isFinite(qty) && qty > 0;
  const totalMode = s.totalText !== null && s.totalText.trim() !== '';
  const typedTotal = totalMode ? parseAmount(s.totalText as string) : NaN;
  const totalOk = Number.isFinite(typedTotal) && typedTotal >= 0;

  /** The rate the line would be added at; NaN when it cannot be worked out yet. */
  const rate = totalMode
    ? qtyOk && totalOk
      ? rateFromTotal(qty, typedTotal)
      : NaN
    : (s.exactRate ?? parseAmount(s.priceText));

  const priceText = totalMode ? (Number.isFinite(rate) ? rate.toFixed(2) : s.priceText) : s.priceText;
  const totalText =
    s.totalText !== null
      ? s.totalText
      : qtyOk && Number.isFinite(rate) && rate >= 0
        ? lineTotal(qty, rate).toFixed(2)
        : '';

  /** The user typed in the price box. */
  const editPrice = (text: string) => setS(empty(text));

  /** The user typed in the Total box. Returns false (and ignores it) when it is not a 2-decimal amount. */
  const editTotal = (text: string): boolean => {
    if (!TOTAL_RE.test(text)) return false;
    setS((cur) => ({ ...cur, totalText: text }));
    return true;
  };

  /** A price set by the page (e.g. a unit's default rate): leaves total mode. */
  const setPrice = (price: number | string) => setS(empty(String(price)));

  /**
   * Call in a qty / unit change handler BEFORE the new qty is set: uses this render's rate (old qty).
   * A typed total becomes the kept price; without a computable rate the typed total is kept as is.
   */
  const freeze = () => {
    if (totalMode) {
      if (Number.isFinite(rate)) setS({ priceText: rate.toFixed(2), exactRate: rate, totalText: null });
      return;
    }
    if (s.totalText !== null) setS((cur) => ({ ...cur, totalText: null }));
  };

  /** Back to an empty row (item change, after Add, Clear). */
  const reset = (price = '') => setS(empty(price));

  /** What Add uses. The rate is full precision; the 2-decimal price text is never sent. */
  const resolve = (): LineAmountResult => {
    if (!qtyOk) return { ok: false, field: 'qty', message: messages.qty ?? 'Enter a quantity greater than 0' };
    if (totalMode) {
      if (!totalOk) return { ok: false, field: 'total', message: 'Enter a valid total' };
      return { ok: true, rate: rateFromTotal(qty, typedTotal) };
    }
    if (!Number.isFinite(rate) || rate < 0) {
      return { ok: false, field: 'price', message: messages.price ?? 'Enter a valid rate' };
    }
    return { ok: true, rate };
  };

  return {
    priceText,
    totalText,
    /** The price box shows a rate derived from a typed total. */
    fromTotal: totalMode,
    rate,
    editPrice,
    editTotal,
    setPrice,
    freeze,
    reset,
    resolve,
  };
}

export type LineAmount = ReturnType<typeof useLineAmount>;
