import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, useState } from 'react';
import { render } from '../testUtils';
import { flush, installApi, makeItem, typeInto } from '../inventory/testHelpers';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import type { ItemSearchResult, LineLots, LotDraw, LotPick } from '@/types';

let pickItem: (i: ItemSearchResult) => void = () => {};
vi.mock('@/components/domain/ItemSearchTypeahead', () => ({
  ItemSearchTypeahead: (p: { onSelect?: (i: ItemSearchResult, info: { matchedBundleId: number | null }) => void }) => {
    pickItem = (i) => p.onSelect?.(i, { matchedBundleId: null });
    return <input data-testid="stub-search" />;
  },
}));

import { RapidBillingRow, type BillingLineEntry } from '@/components/domain/RapidBillingRow';
import { LotPicker } from '@/components/domain/LotPicker';
import { NewSalePage } from '@/pages/NewSalePage';
import { useCartStore } from '@/store/useCartStore';
import { checkPicks, lotSummary, setPickQuantity, togglePick } from '@/lib/lotPicks';

const lot = (id: number, free: number, draw = 0) => ({
  purchaseItemId: id,
  transactionCode: `PUR-${id}`,
  source: 'PURCHASE' as const,
  unitCost: 40 + id,
  remainingQuantity: free,
  freeQuantity: free,
  drawQuantity: draw,
  transactionDate: '2026-11-12',
});
const LOTS = [lot(1, 5, 5), lot(2, 5, 2), lot(3, 9)];
const any = (id: number): LotPick => ({ purchaseItemId: id, quantity: null });
const exact = (id: number, quantity: number): LotPick => ({ purchaseItemId: id, quantity });

const q = <T extends HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;
const toggles = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-lot-toggle]'));
const key = (el: Element | null, k: string) =>
  act(() => {
    el!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));

beforeEach(() => {
  document.body.innerHTML = '';
  __resetHotkeys();
  useCartStore.getState().clearCart();
});

describe('lotPicks', () => {
  it('keeps the click order, and dropping a lot moves the rest up', () => {
    const picks = [2, 3, 1].reduce(togglePick, [] as LotPick[]);
    expect(picks.map((p) => p.purchaseItemId)).toEqual([2, 3, 1]);
    expect(togglePick(picks, 2).map((p) => p.purchaseItemId)).toEqual([3, 1]);
    expect(setPickQuantity([any(2)], 2, 3)).toEqual([exact(2, 3)]);
    expect(setPickQuantity([any(2)], 1, 4)).toEqual([any(2), exact(1, 4)]);
  });

  it('checks the simple limits', () => {
    expect(checkPicks([any(1), exact(2, 5)], LOTS, 7, 'PCS')).toBeNull();
    expect(checkPicks([exact(2, 6)], LOTS, 7, 'PCS')).toBe('Lot PUR-2 has only 5 PCS free');
    expect(checkPicks([exact(1, 4), exact(2, 4)], LOTS, 7, 'PCS')).toContain('add up to 8 PCS, but the line needs 7 PCS');
    expect(checkPicks([exact(1, 0)], LOTS, 7, 'PCS')).toContain('greater than 0');
  });

  it('sums a line up in pick order', () => {
    expect(lotSummary({ lots: [lot(1, 5, 2), lot(2, 5, 5), lot(3, 9)], drawCost: 0 }, [any(2)])).toBe('PUR-2 × 5, PUR-1 × 2');
  });
});

describe('LotPicker', () => {
  let last: LotPick[] = [];
  const Host = ({ initial = [], onLeave }: { initial?: LotPick[]; onLeave?: (h: 'enter' | 'escape') => void }) => {
    const [picks, setPicks] = useState(initial);
    last = picks;
    return <LotPicker lots={LOTS} picks={picks} onChange={setPicks} needed={7} baseUnit="PCS" onLeave={onLeave} />;
  };

  it('numbers the lots in click order and clears back to oldest first', () => {
    const { container } = render(<Host />);
    expect(q(container, '[data-testid="lot-mode"]').textContent).toBe('(oldest first)');
    act(() => toggles(container)[2].click());
    act(() => toggles(container)[0].click());
    expect(last).toEqual([any(3), any(1)]);
    expect(Array.from(container.querySelectorAll('[data-testid="lot-order"]')).map((o) => o.textContent)).toEqual(['2', '', '1']);
    act(() => q(container, '[data-testid="lot-clear"]').click());
    expect(last).toEqual([]);
  });

  it('takes an exact quantity and warns at once above the lot', () => {
    const { container } = render(<Host initial={[any(2)]} />);
    const box = q<HTMLInputElement>(container, 'input[data-lot-qty="2"]');
    expect(box.placeholder).toBe('2'); // what the preview says it would use
    typeInto(box, '3');
    expect(last).toEqual([exact(2, 3)]);
    expect(container.querySelector('[data-testid="lot-error"]')).toBeNull();
    typeInto(box, '6');
    expect(q(container, '[data-testid="lot-error"]').textContent).toBe('Lot PUR-2 has only 5 PCS free');
    typeInto(box, '');
    expect(last).toEqual([any(2)]);
  });

  it('works from the keyboard: arrows move, a digit types a quantity, Enter and Esc leave', () => {
    const onLeave = vi.fn();
    const { container } = render(<Host onLeave={onLeave} />);
    act(() => toggles(container)[0].focus());
    key(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(toggles(container)[1]);
    key(document.activeElement, '4');
    expect(last).toEqual([exact(2, 4)]);
    expect((document.activeElement as HTMLInputElement).dataset.lotQty).toBe('2');
    key(document.activeElement, 'Enter');
    expect(onLeave).toHaveBeenLastCalledWith('enter');
    key(document.activeElement, 'Escape');
    expect(onLeave).toHaveBeenLastCalledWith('escape');
  });

  it('never hides a picked lot', () => {
    const many = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => lot(i, 2));
    const { container } = render(<LotPicker lots={many} picks={[any(7)]} onChange={() => {}} needed={1} baseUnit="PCS" />);
    expect(container.querySelectorAll('[data-testid="lot-row"]')).toHaveLength(7);
    expect(q(container, '[data-testid="lot-more"]').textContent).toBe('+1 more');
  });
});

describe('RapidBillingRow lot choice (FR-63)', () => {
  const draw = (over: Partial<LotDraw> = {}): LotDraw => ({ lots: LOTS, drawCost: 0, available: 19, shortfall: 0, ...over });
  const mount = async (previewLotDraw = vi.fn(async () => draw())) => {
    installApi({ previewLotDraw });
    const added: BillingLineEntry[] = [];
    const { container } = render(<RapidBillingRow onAddLine={(e) => void added.push(e)} />);
    act(() => pickItem(makeItem({ itemId: 9, name: 'Pencil' })));
    await flush();
    await settle();
    return { container, added, previewLotDraw };
  };
  const setQty = (c: HTMLElement, v: string) => typeInto(q<HTMLInputElement>(c, '[data-testid="quantity-input"]'), v);
  const add = (c: HTMLElement) => act(() => q(c, '[data-testid="add-item-btn"]').click());

  it('previews and adds the picks, keeps them on a quantity change and starts the next line clean', async () => {
    const { container, added, previewLotDraw } = await mount();
    act(() => toggles(container)[1].click());
    setQty(container, '7');
    await settle();
    expect(previewLotDraw).toHaveBeenLastCalledWith(9, 7, [], [any(2)]);
    add(container);
    expect(added[0].lotPicks).toEqual([any(2)]);
    act(() => pickItem(makeItem({ itemId: 9, name: 'Pencil' })));
    await settle();
    expect(previewLotDraw).toHaveBeenLastCalledWith(9, 1, [], []);
  });

  it('does not add a line whose lots break a limit', async () => {
    const { container, added } = await mount();
    setQty(container, '3');
    act(() => toggles(container)[1].click());
    typeInto(q<HTMLInputElement>(container, 'input[data-lot-qty="2"]'), '4');
    await settle();
    add(container);
    expect(added).toHaveLength(0);
    expect(q(container, '[data-testid="lot-error"]').textContent).toContain('the line needs 3 PCS');
  });

  it('does not add a line whose picks the backend refuses', async () => {
    const { container, added } = await mount(vi.fn(async () => draw({ pickError: 'no lot for 1' })));
    act(() => toggles(container)[1].click());
    await settle();
    add(container);
    expect(added).toHaveLength(0);
    expect(q(container, '[data-testid="lot-error"]').textContent).toBe('no lot for 1');
  });

  it('Alt+L enters the lots, Enter goes to Rate and Esc back to Qty without clearing the item', async () => {
    const { container } = await mount();
    const altL = () =>
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true })));
    altL();
    expect(document.activeElement).toBe(toggles(container)[0]);
    key(document.activeElement, 'Enter');
    expect(document.activeElement).toBe(q(container, '[data-testid="rate-input"]'));
    altL();
    key(document.activeElement, 'Escape');
    expect(document.activeElement).toBe(q(container, '[data-testid="quantity-input"]'));
    expect(container.querySelector('[data-testid="stock-indicator"]')).not.toBeNull();
  });
});

describe('Cart lot choice (FR-63)', () => {
  const pen = { id: 9, name: 'Pen', baseUnit: 'PCS', defaultSalePrice: 10 };
  const cart = () => useCartStore.getState();

  it('never merges a line that has picks', () => {
    cart().addItem(pen, 1);
    cart().addItem(pen, 1, null, undefined, [any(2)]);
    cart().addItem(pen, 1);
    expect(cart().items.map((i) => [i.quantity, i.lotPicks])).toEqual([[2, undefined], [1, [any(2)]]]);
    cart().addItem(pen, 1, null, undefined, [any(2)]);
    expect(cart().items).toHaveLength(3);
    cart().setLotPicks(cart().items[1].lineId, []);
    expect(cart().items[1].lotPicks).toBeUndefined();
  });

  it('shows a line’s lots, changes them in the dialog and sends them with the bill', async () => {
    const lineLots: LineLots[] = [{ lots: [lot(1, 5, 2), lot(2, 5, 5)], drawCost: 300 }];
    const previewSale = vi.fn(async (_p: unknown, _id: unknown) => ({
      lineTotals: [70], itemsSubtotal: 70, chargesTotal: 0, discountsTotal: 0, totalAmount: 70,
      appliedAmount: 0, openAmount: 70, payment: null, errors: [], lineLots,
    }));
    installApi({ previewSale, getNextSaleCode: async () => 'SAL-1' });
    cart().addItem(pen, 7, null, undefined, [any(2)]);
    const { container } = render(<NewSalePage />);
    await flush();
    await settle();
    const button = q(container, '[data-testid="line-lots"]');
    expect(button.textContent).toBe('Lots: PUR-2 × 5, PUR-1 × 2');
    act(() => button.click());
    act(() => toggles(document.body)[0].click());
    await settle();
    expect(cart().items[0].lotPicks).toEqual([any(2), any(1)]);
    const sent = previewSale.mock.calls[previewSale.mock.calls.length - 1][0] as { items: { lotPicks?: LotPick[] }[] };
    expect(sent.items[0].lotPicks).toEqual([any(2), any(1)]);
    act(() => q(document.body, '[data-testid="lots-done"]').click());
    expect(document.body.querySelector('[data-testid="lots-done"]')).toBeNull();
  });
});
