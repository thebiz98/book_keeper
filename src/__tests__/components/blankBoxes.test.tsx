(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '../testUtils';
import { NumericInput } from '@/components/ui/NumericInput';
import { SetStockDialog } from '@/components/domain/SetStockDialog';
import { OpeningQtyEditModal } from '@/components/domain/OpeningQtyEditModal';
import { LotPriceEditModal } from '@/components/domain/LotPriceEditModal';
import type { ItemLot, SetItemStockPayload, SetStockOption } from '@/types';
import { installApi, flush, click, setInput, buttonByText, bodyText } from '../pages/helpers';
import { press } from './saleFixtures';
import { typeKeys } from './typeKeys';

const settle = async () => {
  for (let i = 0; i < 3; i++) await flush(120);
};
const leave = (el: HTMLInputElement) => {
  act(() => el.focus());
  act(() => el.blur());
};
const box = (label: string) => {
  const l = Array.from(document.querySelectorAll('label')).find((x) => (x.textContent ?? '').startsWith(label));
  return l ? (document.getElementById(l.htmlFor) as HTMLInputElement) : null;
};
const errorOf = (el: HTMLInputElement) =>
  document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent ?? null;

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('NumericInput onBlank', () => {
  const setup = () => {
    const onChange = vi.fn();
    const onBlank = vi.fn();
    const ui = (value: number) => <NumericInput label="N" value={value} onChange={onChange} onBlank={onBlank} min={0} />;
    const view = render(ui(7));
    return { onChange, onBlank, el: box('N')!, set: (v: number) => view.rerender(ui(v)) };
  };

  it('reports a blank or lone "." without a change, and stays blank on leaving', () => {
    const { onChange, onBlank, el } = setup();
    for (const text of ['', '.']) {
      setInput(el, text);
      expect(onBlank).toHaveBeenLastCalledWith(true);
      leave(el);
      expect(el.value).toBe('');
      expect(onBlank).toHaveBeenLastCalledWith(true);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports a number before the change, also when it equals the old value', () => {
    const { onChange, onBlank, el } = setup();
    setInput(el, '');
    setInput(el, '7');
    expect(onBlank).toHaveBeenLastCalledWith(false);
    expect(onChange).toHaveBeenLastCalledWith(7);
    expect(onBlank.mock.invocationCallOrder.at(-1)!).toBeLessThan(onChange.mock.invocationCallOrder.at(-1)!);
  });

  it('shows a value that changes from outside', () => {
    const { el, set } = setup();
    setInput(el, '');
    set(9);
    expect(el.value).toBe('9');
  });
});

const ITEM = { itemId: 9, name: 'Gel Pen', currentStock: 10, baseUnit: 'PCS' };
const answer = async (p: SetItemStockPayload) => ({
  adjustmentId: null, delta: p.countedQuantity - 10, previousStock: 10, newStock: p.countedQuantity, unitCost: 6, valueChange: 30,
});
const stockApi = (extra: Record<string, unknown> = {}) =>
  installApi({
    previewSetItemStock: answer,
    setItemStock: { adjustmentId: null, delta: 5, previousStock: 10, newStock: 15, unitCost: 6, valueChange: 30 },
    previewStockAdjustment: { previousStock: 10, newStock: 13, unitCost: 6, lossValue: 0, valueChange: 18 },
    ...extra,
  });
const dialog = (isOpen = true) => <SetStockDialog isOpen={isOpen} item={ITEM} onClose={() => {}} />;
const count = () => box('Counted stock')!;
const cost = () => box('Unit Cost');
const saveStock = () => buttonByText('Save stock');
/** Every way of saving, without waiting for anything first. */
const trySave = async (el: HTMLInputElement) => {
  click(saveStock());
  press(el, 'Enter');
  press(el, 'Enter', { ctrlKey: true });
  await flush();
};
const mode = (value: string) => setInput(document.querySelector('select')!, value);

describe('SetStockDialog blank boxes', () => {
  it('a cleared count is not 0: message, no preview, no save; a number brings it back', async () => {
    const api = stockApi();
    render(dialog());
    await settle();
    setInput(count(), '15');
    await settle();
    const calls = api.previewSetItemStock.mock.calls.length;

    setInput(count(), '');
    // At once, while the figures of 15 were on screen a moment ago.
    await trySave(count());
    expect(saveStock().disabled).toBe(true);
    leave(count());
    await settle();
    expect(count().value).toBe('');
    expect(errorOf(count())).toBe('Enter a number');
    expect(bodyText()).not.toContain('Unrecorded stock');
    expect(cost()).toBeNull();
    expect(api.previewSetItemStock.mock.calls.length).toBe(calls);
    await trySave(count());
    expect(api.setItemStock).not.toHaveBeenCalled();

    typeKeys(count(), '12');
    await settle();
    expect(errorOf(count())).toBeNull();
    click(saveStock());
    await flush();
    expect(api.setItemStock.mock.calls[0][0]).toMatchObject({ countedQuantity: 12 });
  });

  it('a typed 0 is accepted', async () => {
    const api = stockApi();
    render(dialog());
    await settle();
    setInput(count(), '');
    setInput(count(), '0');
    await settle();
    expect(errorOf(count())).toBeNull();
    click(saveStock());
    await flush();
    expect(api.setItemStock.mock.calls[0][0]).toMatchObject({ countedQuantity: 0 });
  });

  it('a cleared unit cost keeps its box and blocks saving until a number is typed', async () => {
    const api = stockApi();
    render(dialog());
    await settle();
    setInput(count(), '15');
    await settle();
    setInput(cost()!, '');
    await trySave(cost()!);
    leave(cost()!);
    await settle();
    expect(cost()!.value).toBe('');
    expect(errorOf(cost()!)).toBe('Enter a number');
    await trySave(cost()!);
    expect(api.setItemStock).not.toHaveBeenCalled();

    setInput(cost()!, '0');
    await settle();
    expect(errorOf(cost()!)).toBeNull();
    click(saveStock());
    await flush();
    expect(api.setItemStock.mock.calls[0][0]).toMatchObject({ countedQuantity: 15, unitCost: 0 });
  });

  it('a cost box shown only by the chosen path stays when cleared', async () => {
    const option: SetStockOption = {
      mode: 'ADJUSTMENT', label: 'Count', detail: '', enabled: true, disabledReason: null, takesUnitCost: true,
    };
    stockApi({
      previewSetItemStock: async (p: SetItemStockPayload) => ({ ...(await answer(p)), mode: 'ADJUSTMENT', options: [option] }),
    });
    render(dialog());
    await settle();
    setInput(count(), '8');
    await settle();
    setInput(cost()!, '');
    await settle();
    expect(errorOf(cost()!)).toBeNull(); // still typing
    leave(cost()!);
    expect(cost()!.value).toBe('');
    expect(errorOf(cost()!)).toBe('Enter a number');
  });

  it('a blank unit cost does not block saving once its box is hidden', async () => {
    const api = stockApi();
    render(dialog());
    await settle();
    setInput(count(), '15');
    await settle();
    setInput(cost()!, '');
    setInput(count(), '8');
    await settle();
    expect(cost()).toBeNull();
    click(saveStock());
    await flush();
    expect(api.setItemStock.mock.calls[0][0]).toMatchObject({ countedQuantity: 8, unitCost: null });
  });

  it('switching mode forgets blank boxes and goes back to the system stock and default cost', async () => {
    stockApi();
    render(dialog());
    await settle();
    setInput(count(), '15');
    await settle();
    setInput(cost()!, '');
    setInput(count(), '');
    mode('ADD');
    await settle();
    expect(bodyText()).not.toContain('Enter a number');
    mode('SET');
    await settle();
    expect(count().value).toBe('10');
    expect(bodyText()).not.toContain('Enter a number');
    setInput(count(), '15');
    await settle();
    expect(cost()!.value).toBe('6');
  });

  it('reopening after a blank shows the number again', async () => {
    stockApi();
    const view = render(dialog());
    await settle();
    setInput(count(), '');
    view.rerender(dialog(false));
    view.rerender(dialog());
    await settle();
    expect(count().value).toBe('10');
    expect(bodyText()).not.toContain('Enter a number');
  });
});

const lot: ItemLot = {
  purchaseItemId: 11, purchaseTransactionId: 5, transactionCode: 'OPN-1', source: 'OPENING', transactionDate: '2026-04-01',
  vendorName: '', packLabel: null, packQuantity: 6, quantity: 6, remainingQuantity: 6, unitCost: 10,
};

const LOT_DIALOGS = [
  {
    name: 'OpeningQtyEditModal',
    label: 'New opening quantity',
    initial: '6',
    preview: 'previewOpeningLotQuantity',
    update: 'updateOpeningLotQuantity',
    api: () =>
      installApi({
        previewOpeningLotQuantity: async (p: { quantity: number }) => ({
          oldQuantity: 6, newQuantity: p.quantity, consumed: 0, oldStock: 6, newStock: p.quantity, valueChange: 0,
        }),
        updateOpeningLotQuantity: {},
      }),
    ui: (l: ItemLot | null) => <OpeningQtyEditModal lot={l} baseUnit="PCS" onClose={() => {}} onSaved={() => {}} />,
    sent: (n: number) => ({ purchaseItemId: 11, quantity: n }),
  },
  {
    name: 'LotPriceEditModal',
    label: 'Purchase price per',
    initial: '10',
    preview: 'previewLotPurchasePrice',
    update: 'updateLotPurchasePrice',
    api: () =>
      installApi({
        previewLotPurchasePrice: async (p: { unitPrice: number }) => ({
          purchaseItemId: 11, oldUnitCost: 10, newUnitCost: p.unitPrice, bill: null,
        }),
        updateLotPurchasePrice: {},
      }),
    ui: (l: ItemLot | null) => <LotPriceEditModal lot={l} baseUnit="PCS" onClose={() => {}} onSaved={() => {}} />,
    sent: (n: number) => ({ purchaseItemId: 11, unitPrice: n }),
  },
];

describe.each(LOT_DIALOGS)('$name blank box', (d) => {
  const input = () => box(d.label)!;
  const save = () => buttonByText(/^Save/);
  const tryLotSave = async () => {
    click(save());
    press(input(), 'Enter');
    press(input(), 'Enter', { ctrlKey: true });
    await flush();
  };

  it('is not 0: message, no preview, no save; a number brings it back', async () => {
    const api = d.api();
    render(d.ui(lot));
    await settle();
    setInput(input(), '4');
    await settle();
    expect(save().disabled).toBe(false);
    const calls = api[d.preview].mock.calls.length;

    setInput(input(), '');
    expect(errorOf(input())).toBeNull(); // still typing
    await tryLotSave();
    expect(save().disabled).toBe(true);
    leave(input());
    await settle();
    expect(input().value).toBe('');
    expect(errorOf(input())).toBe('Enter a number');
    expect(api[d.preview].mock.calls.length).toBe(calls);
    await tryLotSave();
    expect(api[d.update]).not.toHaveBeenCalled();

    setInput(input(), '3');
    await settle();
    expect(errorOf(input())).toBeNull();
    click(save());
    await flush();
    expect(api[d.update]).toHaveBeenCalledWith(d.sent(3));
  });

  it('accepts a typed 0', async () => {
    const api = d.api();
    render(d.ui(lot));
    await settle();
    setInput(input(), '');
    setInput(input(), '0');
    await settle();
    expect(errorOf(input())).toBeNull();
    click(save());
    await flush();
    expect(api[d.update]).toHaveBeenCalledWith(d.sent(0));
  });

  it('shows the number again when reopened after a blank', async () => {
    d.api();
    const view = render(d.ui(lot));
    await settle();
    setInput(input(), '');
    view.rerender(d.ui(null));
    view.rerender(d.ui(lot));
    await settle();
    expect(input().value).toBe(d.initial);
    expect(bodyText()).not.toContain('Enter a number');
  });
});
