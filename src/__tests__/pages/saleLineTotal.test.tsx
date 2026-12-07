import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act } from 'react';
import { render } from '../testUtils';
import { RapidBillingRow } from '@/components/domain/RapidBillingRow';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import { installApi, waitFor, click, setInput } from './helpers';
import { makeItem } from '../inventory/testHelpers';

// FR-47 / DD-82: the entry row's Total box sets the line's rate. qty × rate and total ÷ qty are
// entry-row input arithmetic (DD-56 amendment): computed here, with no backend call.
const pencil = makeItem({ itemId: 1, name: 'Pencil', currentStock: 50, defaultSalePrice: 102.3, bundles: [] });
const noLots = { lots: [], drawCost: 0, available: 50, shortfall: 0 };

const tid = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);
const val = (id: string) => tid<HTMLInputElement>(id)!.value;
const key = (el: Element, k: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });

async function pickPencil() {
  setInput(tid('item-search-input')!, 'pen');
  await waitFor(() => !!document.querySelector('[role="option"]'));
  key(tid('item-search-input')!, 'Enter');
  await waitFor(() => tid<HTMLInputElement>('item-search-input')!.value === 'Pencil');
}

describe('RapidBillingRow Total box (FR-47, DD-82)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    __resetHotkeys();
  });

  it('is prefilled with qty × rate, follows qty, and Enter in Rate moves to it', async () => {
    installApi({ searchItemsFts: [pencil], previewLotDraw: noLots });
    render(<RapidBillingRow />);
    await pickPencil();
    expect(val('total-input')).toBe('102.30');
    setInput(tid('quantity-input')!, '10');
    expect(val('total-input')).toBe('1023.00');
    expect(tid('rate-input')!.className).not.toContain('border-amber-500');

    key(tid('rate-input')!, 'Enter');
    expect(document.activeElement).toBe(tid('total-input'));
  });

  it('a typed total rewrites the rate box and adds the line at that rate', async () => {
    installApi({ searchItemsFts: [pencil], previewLotDraw: noLots });
    const onAddLine = vi.fn((_e: { quantity: number; rate: number }) => true);
    render(<RapidBillingRow onAddLine={onAddLine} />);
    await pickPencil();
    setInput(tid('quantity-input')!, '10');
    setInput(tid('total-input')!, '1000');
    expect(val('rate-input')).toBe('100.00');
    expect(tid('rate-input')!.className).toContain('border-amber-500');

    key(tid('total-input')!, 'Enter');
    expect(onAddLine).toHaveBeenCalledTimes(1);
    expect(onAddLine).toHaveBeenCalledWith(expect.objectContaining({ quantity: 10, rate: 100 }));
    await waitFor(() => tid<HTMLInputElement>('item-search-input')!.value === '');
  });

  it('adds at the full-precision rate of the typed total, not the 2-decimal text', async () => {
    installApi({ searchItemsFts: [pencil], previewLotDraw: noLots });
    const onAddLine = vi.fn((_e: { quantity: number; rate: number }) => true);
    render(<RapidBillingRow onAddLine={onAddLine} />);
    await pickPencil();
    setInput(tid('quantity-input')!, '3');
    setInput(tid('total-input')!, '1000');
    expect(val('rate-input')).toBe('333.33');
    key(tid('total-input')!, 'Enter');
    expect(onAddLine).toHaveBeenCalledTimes(1);
    expect(onAddLine.mock.calls[0][0]).toMatchObject({ quantity: 3 });
    expect(onAddLine.mock.calls[0][0].rate).toBe(1000 / 3);
  });

  it('a qty change after a typed total keeps the derived rate and the total follows', async () => {
    installApi({ searchItemsFts: [pencil], previewLotDraw: noLots });
    const onAddLine = vi.fn((_e: { quantity: number; rate: number }) => true);
    render(<RapidBillingRow onAddLine={onAddLine} />);
    await pickPencil();
    setInput(tid('quantity-input')!, '3');
    setInput(tid('total-input')!, '1000');
    setInput(tid('quantity-input')!, '6');
    expect(val('rate-input')).toBe('333.33');
    expect(val('total-input')).toBe('2000.00');
    expect(tid('rate-input')!.className).not.toContain('border-amber-500');
    click(tid('add-item-btn')!);
    expect(onAddLine.mock.calls[0][0].rate).toBe(1000 / 3);
  });

  it('editing the rate after typing a total resets the total and keeps the typed rate', async () => {
    installApi({ searchItemsFts: [pencil], previewLotDraw: noLots });
    const onAddLine = vi.fn((_e: { quantity: number; rate: number }) => true);
    render(<RapidBillingRow onAddLine={onAddLine} />);
    await pickPencil();
    setInput(tid('total-input')!, '110');
    expect(val('rate-input')).toBe('110.00');

    setInput(tid('rate-input')!, '100');
    expect(val('total-input')).toBe('100.00');
    click(tid('add-item-btn')!);
    expect(onAddLine).toHaveBeenCalledWith(expect.objectContaining({ rate: 100 }));
  });

  it('the Total box takes at most 2 decimals', async () => {
    installApi({ searchItemsFts: [pencil], previewLotDraw: noLots });
    render(<RapidBillingRow />);
    await pickPencil();
    setInput(tid('total-input')!, '99.99');
    expect(val('total-input')).toBe('99.99');
    setInput(tid('total-input')!, '99.999');
    expect(val('total-input')).toBe('99.99');
  });
});
