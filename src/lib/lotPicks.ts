import type { LineLots, LotDrawLot, LotPick } from '@/types';

/** FR-63: picking lots for a line. The list order is the order they are used in. */

const EPS = 1e-9;

export const fmtQty = (n: number) => String(Number(n.toFixed(3)));

/** Units of the lot this line may take: what earlier lines' picks leave. */
export const freeOf = (l: LotDrawLot) => l.freeQuantity ?? l.remainingQuantity;

/** Picks a lot (as the next choice) or drops it. */
export function togglePick(picks: LotPick[], purchaseItemId: number): LotPick[] {
  return picks.some((p) => p.purchaseItemId === purchaseItemId)
    ? picks.filter((p) => p.purchaseItemId !== purchaseItemId)
    : [...picks, { purchaseItemId, quantity: null }];
}

/** Sets a lot's exact units (`null` = as many as needed), picking it when it was not. */
export function setPickQuantity(picks: LotPick[], purchaseItemId: number, quantity: number | null): LotPick[] {
  return picks.some((p) => p.purchaseItemId === purchaseItemId)
    ? picks.map((p) => (p.purchaseItemId === purchaseItemId ? { ...p, quantity } : p))
    : [...picks, { purchaseItemId, quantity }];
}

/**
 * The simple limits, checked as the user types (the DD-101 pattern: the backend decides again on
 * save, and also checks what needs the whole bill). `needed` is the line quantity in base units.
 */
export function checkPicks(picks: LotPick[], lots: LotDrawLot[], needed: number, baseUnit: string): string | null {
  let typed = 0;
  for (const p of picks) {
    if (p.quantity === null) continue;
    const lot = lots.find((l) => l.purchaseItemId === p.purchaseItemId);
    if (!(p.quantity > 0)) return `Enter a quantity greater than 0 for lot ${lot?.transactionCode ?? ''}`.trim();
    if (lot && p.quantity > freeOf(lot) + EPS) {
      return `Lot ${lot.transactionCode} has only ${fmtQty(freeOf(lot))} ${baseUnit} free`;
    }
    typed += p.quantity;
  }
  if (typed > needed + EPS) {
    return `The lots add up to ${fmtQty(typed)} ${baseUnit}, but the line needs ${fmtQty(needed)} ${baseUnit}`;
  }
  return null;
}

/** `PUR-31 × 5, PUR-12 × 2`: picked lots in pick order, then the automatic ones. */
export function lotSummary(line: LineLots, picks: LotPick[]): string {
  const rank = (l: LotDrawLot) => {
    const i = picks.findIndex((p) => p.purchaseItemId === l.purchaseItemId);
    return i === -1 ? picks.length : i;
  };
  return line.lots
    .filter((l) => l.drawQuantity > 0)
    .sort((a, b) => rank(a) - rank(b))
    .map((l) => `${l.transactionCode} × ${fmtQty(l.drawQuantity)}`)
    .join(', ');
}
