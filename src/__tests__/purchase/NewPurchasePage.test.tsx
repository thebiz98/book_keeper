import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '../testUtils';
import { click, flush, installApi, key, makeItem, typeInto, byText, inputByLabel } from '../inventory/testHelpers';
import type { ItemSearchResult } from '@/types';
import { fakeBillPreview } from '../pages/helpers';
import { typeKeys } from '../components/typeKeys';

/**
 * DD-56: the screen shows what `preview_purchase` returns. The double here only supplies totals
 * (plain arithmetic) and canned payment verdicts per scenario; the real rules are tested in Rust.
 */
type PreviewIn = Parameters<typeof fakeBillPreview>[0] & { partyId?: number | null };
const previewWith = (verdict: (p: PreviewIn) => { field: string; message: string }[] = () => []) =>
  vi.fn(async (p: PreviewIn) => fakeBillPreview(p, { errors: verdict(p) }));

// Stub the pickers: the real ones are covered by their own tests.
let pickItem: (i: ItemSearchResult) => void = () => {};
let pickParty: (p: { id: number } | null) => void = () => {};
vi.mock('@/components/domain/ItemSearchTypeahead', () => ({
  ItemSearchTypeahead: (p: { onSelectItem: (i: ItemSearchResult) => void }) => {
    pickItem = p.onSelectItem;
    return <input data-testid="stub-search" />;
  },
}));
vi.mock('@/components/domain/PartySelector', () => ({
  PartySelector: (p: { onSelectParty: (x: unknown) => void }) => {
    pickParty = p.onSelectParty as typeof pickParty;
    return <div data-testid="stub-party" />;
  },
}));

import { NewPurchasePage } from '@/pages/NewPurchasePage';

const box = { bundleId: 5, bundleName: 'Box', unitsPerBundle: 25, bundlePrice: null, defaultRate: 0, barcode: null };

function mount(over: Record<string, unknown> = {}) {
  const api = installApi({
    createPurchase: vi.fn().mockResolvedValue({ purchaseId: 1, transactionCode: 'PUR-0042' }),
    previewPurchase: previewWith(),
    ...over,
  });
  const r = render(<NewPurchasePage />);
  return { api, ...r };
}

async function addBoxLine(container: HTMLElement, cost = '100') {
  const { act } = await import('react');
  act(() => pickItem(makeItem({ bundles: [box] })));
  const unit = container.querySelector('select') as HTMLSelectElement;
  typeInto(unit, '5');
  const qty = container.querySelector('#purchase-qty') as HTMLInputElement;
  typeInto(qty, '4');
  const costInput = Array.from(container.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')).find((i) =>
    (i.id && container.querySelector(`label[for="${i.id}"]`)?.textContent?.includes('Purchase Price'))
  ) as HTMLInputElement;
  typeInto(costInput, cost);
  click(byText(container, 'button', /Add Line/));
  await settle();
}

/** Lets the debounced previews (totals, then payment) come back. */
const settle = async () => {
  for (let i = 0; i < 4; i++) await flush(120); // separate act scopes: totals first, then the payment preview
};

describe('NewPurchasePage', () => {
  beforeEach(() => {
    pickItem = () => {};
    pickParty = () => {};
  });

  it('shows the multiplier preview and normalised line math for a bundle', async () => {
    // The cost per base unit is the backend's figure (DD-97): 100 per box / 25 = 4.
    const { container } = mount({
      previewPurchase: vi.fn(async (p: PreviewIn) => ({ ...fakeBillPreview(p), lineCostPerBaseUnit: p.items.map(() => 4) })),
    });
    await flush();
    const { act } = await import('react');
    act(() => pickItem(makeItem({ bundles: [box] })));
    typeInto(container.querySelector('select') as HTMLSelectElement, '5');
    typeInto(container.querySelector('#purchase-qty') as HTMLInputElement, '4');
    expect(container.textContent).toContain('4 Box × 25 = 100 PCS');

    await addBoxLine(container, '100');
    const row = container.querySelector('[data-testid="purchase-line"]') as HTMLElement;
    expect(row.textContent).toContain('100 PCS');
    expect(row.textContent).toContain('4.0000'); // 100 per box / 25
    expect(row.textContent).toContain('400.00'); // the line total is the preview's
    expect(container.querySelector('[data-testid="purchase-subtotal"]')?.textContent).toContain('400.00');
  });

  it('submits the contract payload (no code, own supplierInvoiceRef, bundle id and qty)', async () => {
    const { container, api } = mount();
    await flush();
    await addBoxLine(container, '100');
    typeInto(container.querySelector('input[placeholder="e.g. INV-9841"]') as HTMLInputElement, ' INV-77 ');
    await settle();

    click(byText(container, 'button', /Record Inward Stock/));
    await flush();

    expect(api.createPurchase).toHaveBeenCalledTimes(1);
    const payload = api.createPurchase.mock.calls[0][0];
    expect(payload).toMatchObject({
      partyId: null,
      supplierInvoiceRef: 'INV-77',
      paymentStatus: 'PAID',
      paidAmount: 400,
      notes: null,
      items: [{ itemId: 1, bundleId: 5, bundleQuantity: 4, unitCost: 100 }],
    });
    expect(payload).not.toHaveProperty('transactionCode');
    expect(payload.transactionDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    expect(container.querySelector('[data-testid="purchase-success"]')?.textContent).toContain('PUR-0042');
    expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(0);
  });

  it('requires a vendor for UNPAID and PARTIAL and blocks the call', async () => {
    const { container, api } = mount({
      previewPurchase: previewWith((p) =>
        p.paymentStatus && p.paymentStatus !== 'PAID' && p.partyId == null
          ? [{ field: 'party_id', message: 'Pick a vendor to record an unpaid or part-paid purchase' }]
          : []
      ),
    });
    await flush();
    await addBoxLine(container);
    click(byText(container, 'button', 'UNPAID'));
    await settle();
    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    expect(api.createPurchase).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/vendor/i);

    // With a vendor it goes through, paid = 0.
    const { act } = await import('react');
    act(() => pickParty({ id: 7 }));
    await settle();
    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    expect(api.createPurchase).toHaveBeenCalledTimes(1);
    expect(api.createPurchase.mock.calls[0][0]).toMatchObject({
      partyId: 7,
      paymentStatus: 'UNPAID',
      paidAmount: 0,
    });
  });

  it('rejects PARTIAL with paid >= total or 0 and overpayment', async () => {
    const { container, api } = mount({
      previewPurchase: previewWith((p) =>
        p.paymentStatus !== 'PARTIAL' || p.paidAmount == null
          ? []
          : p.paidAmount > 400
            ? [{ field: 'paid_amount', message: 'paid_amount cannot exceed the purchase total' }]
            : p.paidAmount >= 400 || p.paidAmount <= 0
              ? [{ field: 'paid_amount', message: 'PARTIAL needs 0 < paid_amount < total' }]
              : []
      ),
    });
    await flush();
    await addBoxLine(container); // total 400
    const { act } = await import('react');
    act(() => pickParty({ id: 7 }));
    click(byText(container, 'button', 'PARTIAL'));
    const paid = container.querySelector('input[aria-label="Paid amount"]') as HTMLInputElement;

    typeInto(paid, '400');
    await settle();
    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    expect(api.createPurchase).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/PARTIAL|exceed/);

    typeInto(paid, '500');
    await settle();
    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/exceed/i);
    expect(api.createPurchase).not.toHaveBeenCalled();

    typeInto(paid, '150');
    await settle();
    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    expect(api.createPurchase.mock.calls[0][0]).toMatchObject({ paymentStatus: 'PARTIAL', paidAmount: 150, partyId: 7 });
  });

  it('shows backend errors via errorMessage', async () => {
    const { container } = mount({
      createPurchase: vi.fn().mockRejectedValue({
        type: 'ValidationError',
        details: { field: 'paid_amount', message: 'PAID needs paid_amount = total' },
      }),
    });
    await flush();
    await addBoxLine(container);
    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('PAID needs paid_amount = total');
  });

  it('Ctrl+Enter records once even when fired twice (double-submit guard)', async () => {
    let resolve: (v: unknown) => void = () => {};
    const createPurchase = vi.fn().mockImplementation(() => new Promise((r) => (resolve = r)));
    const { container } = mount({ createPurchase });
    await flush();
    await addBoxLine(container);
    key(window, { key: 'Enter', ctrlKey: true });
    key(window, { key: 'Enter', ctrlKey: true });
    expect(createPurchase).toHaveBeenCalledTimes(1);
    resolve({ purchaseId: 1, transactionCode: 'PUR-0001' });
    await flush();
  });

  it('Enter on the draft row adds the line and returns focus to item search', async () => {
    const { container } = mount();
    await flush();
    const { act } = await import('react');
    act(() => pickItem(makeItem()));
    await flush(10); // picking focuses Quantity on the next tick
    const cost = Array.from(container.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')).find((i) =>
      container.querySelector(`label[for="${i.id}"]`)?.textContent?.includes('Purchase Price')
    ) as HTMLInputElement;
    typeInto(cost, '12.5');
    // FR-47: Enter in Price moves to Line Total; Enter there adds the line.
    key(cost, { key: 'Enter' });
    await flush(10);
    expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(0);
    const total = container.querySelector('#purchase-total') as HTMLInputElement;
    expect(document.activeElement).toBe(total);
    expect(total.value).toBe('12.50');
    key(total, { key: 'Enter' });
    await flush(10);
    expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(1);
    expect(document.activeElement).toBe(container.querySelector('[data-testid="stub-search"]'));
  });

  describe('number boxes', () => {
    const qtyBox = (c: HTMLElement) => c.querySelector('#purchase-qty') as HTMLInputElement;
    const price = (c: HTMLElement) => c.querySelector('#purchase-price') as HTMLInputElement;
    const total = (c: HTMLElement) => c.querySelector('#purchase-total') as HTMLInputElement;
    const picked = async () => {
      const r = mount();
      await flush();
      const { act } = await import('react');
      act(() => pickItem(makeItem()));
      await flush(10);
      return r;
    };

    it('quantity: "0.5" can be typed key by key, "5e" stays 5', async () => {
      const { container } = await picked();
      typeKeys(qtyBox(container), '0.5');
      expect(qtyBox(container).value).toBe('0.5');
      typeKeys(qtyBox(container), '5e');
      expect(qtyBox(container).value).toBe('5');
    });

    it('a blank or 0 quantity is refused, not turned into 0.001', async () => {
      const { container } = await picked();
      typeInto(price(container), '10');
      for (const text of ['', '0']) {
        typeInto(qtyBox(container), text);
        expect(qtyBox(container).value).toBe(text);
        click(byText(container, 'button', /Add Line/));
        expect(container.textContent).toContain('Quantity must be greater than 0');
        expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(0);
      }
    });

    it('a lone "-" or "." as the purchase price is refused with a message', async () => {
      const { container } = await picked();
      for (const text of ['-', '.']) {
        typeInto(price(container), text);
        expect(price(container).value).toBe(text);
        click(byText(container, 'button', /Add Line/));
        expect(container.textContent).toContain('Enter a unit cost (0 or more)');
        expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(0);
      }
    });

    it('retyping the quantity after a line total keeps the price', async () => {
      const { container } = await picked();
      typeInto(qtyBox(container), '4');
      typeInto(total(container), '1000');
      typeKeys(qtyBox(container), '0.5');
      expect(price(container).value).toBe('250.00');
      expect(total(container).value).toBe('125.00');
    });

    it('paid amount: "0.5" and "5e" as typed', async () => {
      const { container } = await picked();
      click(byText(container, 'button', 'PARTIAL'));
      const paid = () => container.querySelector('input[aria-label="Paid amount"]') as HTMLInputElement;
      expect(paid().value).toBe('');
      typeKeys(paid(), '0.5');
      expect(paid().value).toBe('0.5');
      typeKeys(paid(), '5e');
      expect(paid().value).toBe('5');
      click(byText(container, 'button', 'UNPAID'));
      expect(paid().value).toBe('0');
      expect(paid().disabled).toBe(true);
      click(byText(container, 'button', 'PARTIAL'));
      expect(paid().value).toBe('5');
    });
  });

  describe('Line Total box (FR-47, DD-82)', () => {
    const priceInput = (c: HTMLElement) => c.querySelector('#purchase-price') as HTMLInputElement;
    const totalInput = (c: HTMLElement) => c.querySelector('#purchase-total') as HTMLInputElement;
    const qtyInput = (c: HTMLElement) => c.querySelector('#purchase-qty') as HTMLInputElement;

    async function pickBox(container: HTMLElement, qty: string) {
      const { act } = await import('react');
      act(() => pickItem(makeItem({ bundles: [box] })));
      typeInto(container.querySelector('select') as HTMLSelectElement, '5');
      typeInto(qtyInput(container), qty);
    }

    it('shows qty × price, and a typed total rewrites the price; the line is added at total ÷ qty', async () => {
      const { container, api } = mount();
      await flush();
      await pickBox(container, '3');
      typeInto(priceInput(container), '100');
      expect(totalInput(container).value).toBe('300.00');

      typeInto(totalInput(container), '290');
      expect(priceInput(container).value).toBe('96.67');
      expect(priceInput(container).className).toContain('border-amber-500');
      expect(container.querySelector('[data-testid="purchase-price-from-total"]')?.textContent).toContain('96.67 / Box');

      key(totalInput(container), { key: 'Enter' });
      await settle();
      const row = container.querySelector('[data-testid="purchase-line"]') as HTMLElement;
      expect(row.textContent).toContain('290.00'); // the preview's line total
      click(byText(container, 'button', /Record Inward Stock/));
      await flush();
      const line = api.createPurchase.mock.calls[0][0].items[0];
      expect(line).toMatchObject({ bundleId: 5, bundleQuantity: 3 });
      expect(line.unitCost).toBe(290 / 3); // full precision: round2(3 × cost) = 290.00
    });

    it('a total can be typed without a price', async () => {
      const { container } = mount();
      await flush();
      await pickBox(container, '4');
      expect(totalInput(container).value).toBe('');
      typeInto(totalInput(container), '50');
      expect(priceInput(container).value).toBe('12.50');
      click(byText(container, 'button', /Add Line/));
      await settle();
      expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(1);
    });

    it('a qty change after a typed total keeps the derived price and the total follows', async () => {
      const { container, api } = mount();
      await flush();
      await pickBox(container, '3');
      typeInto(totalInput(container), '290');
      typeInto(qtyInput(container), '6');
      expect(priceInput(container).value).toBe('96.67');
      expect(totalInput(container).value).toBe('580.00');
      expect(priceInput(container).className).not.toContain('border-amber-500');
      click(byText(container, 'button', /Add Line/));
      await settle();
      click(byText(container, 'button', /Record Inward Stock/));
      await flush();
      expect(api.createPurchase.mock.calls[0][0].items[0].unitCost).toBe(290 / 3);
    });

    it('editing the price after a total drops the typed total', async () => {
      const { container } = mount();
      await flush();
      await pickBox(container, '3');
      typeInto(totalInput(container), '290');
      typeInto(priceInput(container), '90');
      expect(totalInput(container).value).toBe('270.00');
      expect(priceInput(container).className).not.toContain('border-amber-500');
    });

    it('the total takes at most 2 decimals; no price and no total is refused', async () => {
      const { container } = mount();
      await flush();
      await pickBox(container, '3');
      typeInto(totalInput(container), '10.99');
      typeInto(totalInput(container), '10.999');
      expect(totalInput(container).value).toBe('10.99');
      typeInto(totalInput(container), '');
      click(byText(container, 'button', /Add Line/));
      await flush();
      expect(container.querySelector('[role="alert"]')?.textContent).toBe('Enter a unit cost (0 or more)');
      expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(0);
    });
  });

  it('Alt+B opens the bundle modal for the selected item and auto-selects the new bundle', async () => {
    const created = { id: 9, itemId: 1, bundleName: 'Dozen', unitsPerBundle: 12, mrp: null, defaultBundlePrice: null, barcode: null };
    const { container, api } = mount({ createBundle: vi.fn().mockResolvedValue(created) });
    await flush();
    const { act } = await import('react');
    act(() => pickItem(makeItem()));
    key(window, { key: 'b', altKey: true });
    await flush(60);
    expect(document.body.textContent).toContain('Create Packaging Bundle');
    typeInto(container.querySelector('input[placeholder^="e.g. Box"]') as HTMLInputElement, 'Dozen');
    typeInto(inputByLabel(container, /Multiplier/), '12');
    click(byText(container, 'button', /Create Bundle/));
    await flush();
    expect(api.createBundle).toHaveBeenCalledWith(expect.objectContaining({ itemId: 1, bundleName: 'Dozen', unitsPerBundle: 12 }));
    expect((container.querySelector('select') as HTMLSelectElement).value).toBe('9');
  });

  it('Alt+X adds a charge and a discount: grand total, PAID follows it, payload carries charges', async () => {
    const carrier = { id: 4, name: 'Carrier Fee', effect: 'CHARGE', appliesTo: 'PURCHASE', defaultAmount: 100, isActive: true, createdAt: '' };
    const disc = { id: 3, name: 'Cash Discount', effect: 'DISCOUNT', appliesTo: 'BOTH', defaultAmount: null, isActive: true, createdAt: '' };
    const { container, api } = mount({
      searchChargeTypes: vi.fn(async (q: string) =>
        [carrier, disc].filter((t) => t.name.toLowerCase().startsWith(q.toLowerCase()))
      ),
    });
    await flush();
    await addBoxLine(container, '100'); // 400
    const tid = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLInputElement;
    const addOne = async (prefix: string, amount?: string) => {
      key(window, { key: 'x', altKey: true });
      await flush(10);
      const input = tid('charge-type-input');
      typeInto(input, prefix);
      await flush(120);
      key(input, { key: 'Enter' });
      await flush(10);
      const amt = tid('charge-amount');
      if (amount) typeInto(amt, amount);
      key(amt, { key: 'Enter' });
      await flush(10);
    };
    await addOne('car');
    await settle();
    expect(tid('purchase-grand-total').textContent).toContain('500.00');
    await addOne('cash', '30');
    await settle();
    expect(tid('purchase-grand-total').textContent).toContain('470.00');
    expect(tid('purchase-subtotal').textContent).toContain('400.00');

    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    const payload = api.createPurchase.mock.calls[0][0];
    expect(payload.paidAmount).toBe(470);
    expect(payload.charges).toEqual([
      { chargeTypeId: 4, amount: 100 },
      { chargeTypeId: 3, amount: 30 },
    ]);
  });
  it('mirrors New Sale: vendor in the header first, Clear and Record at the bottom right', async () => {
    const { container } = mount();
    await flush();
    const header = container.querySelector('[data-testid="purchase-vendor"]') as HTMLElement;
    expect(header.parentElement?.firstElementChild).toBe(header);
    const actions = container.querySelector('[data-testid="purchase-footer-actions"]') as HTMLElement;
    expect(actions.textContent).toMatch(/Clear[\s\S]*Record Inward Stock/);
  });

  it('picking an item focuses Quantity (same flow as New Sale)', async () => {
    const { container } = mount();
    await flush();
    const { act } = await import('react');
    act(() => pickItem(makeItem()));
    await flush(10);
    expect(document.activeElement).toBe(container.querySelector('#purchase-qty'));
  });

  it('a failed preview call is reported above the button instead of a silent click', async () => {
    const { container, api } = mount({
      previewPurchase: vi.fn(async (p: PreviewIn) => {
        if (p.paymentStatus) throw { type: 'DatabaseError', details: { message: 'disk I/O error' } };
        return fakeBillPreview(p);
      }),
    });
    await flush();
    await addBoxLine(container);
    await settle();
    click(byText(container, 'button', /Record Inward Stock/));
    await flush();
    expect(api.createPurchase).not.toHaveBeenCalled();
    const actions = container.querySelector('[data-testid="purchase-footer-actions"]') as HTMLElement;
    expect(actions.querySelector('[role="alert"]')?.textContent?.length).toBeGreaterThan(0);
  });

  it('Clear asks first, then empties the purchase', async () => {
    const { container } = mount();
    await flush();
    await addBoxLine(container);
    click(byText(container, 'button', /^Clear/));
    await flush(10);
    click(byText(document.body, 'button', /Discard Purchase/));
    await flush(10);
    expect(container.querySelectorAll('[data-testid="purchase-line"]').length).toBe(0);
  });
});
