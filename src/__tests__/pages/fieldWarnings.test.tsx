import { describe, it, expect, beforeEach } from 'vitest';
import { act } from 'react';
import { render } from '../testUtils';
import { ItemEditDrawer } from '@/components/domain/ItemEditDrawer';
import { ItemQuickCreateModal } from '@/components/domain/ItemQuickCreateModal';
import { BundleCreationModal } from '@/components/domain/BundleCreationModal';
import { ChargeTypeQuickCreateModal } from '@/components/domain/ChargeTypeQuickCreateModal';
import { SettlementModal } from '@/components/domain/SettlementModal';
import { StockAdjustmentForm } from '@/components/domain/StockAdjustmentForm';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { PartiesPage } from '@/pages/PartiesPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import { installApi, flush, waitFor, click, setInput, bodyText, buttonByText } from './helpers';
import { focus, blurTo } from '../hooks/fieldEvents';
import { makeItem } from '../inventory/testHelpers';

const errorOf = (el: Element) => document.getElementById(`${el.id}-error`)?.textContent ?? null;
const byLabel = (text: string | RegExp) => {
  const l = Array.from(document.querySelectorAll('label')).find((x) =>
    typeof text === 'string' ? x.textContent === text : text.test(x.textContent ?? '')
  );
  if (!l) throw new Error(`no label ${text}`);
  return document.getElementById(l.htmlFor) as HTMLInputElement;
};
const byTid = (id: string) => document.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
const press = async (text: string | RegExp) => {
  click(buttonByText(text));
  await flush();
};
const refuse = (field: string) => async () => {
  throw { type: 'ValidationError', details: { field, message: 'Refused' } };
};

function expectBad(el: Element, message: string) {
  expect(errorOf(el)).toBe(message);
  expect(el.getAttribute('aria-invalid')).toBe('true');
}
function expectFine(el: Element) {
  expect(errorOf(el)).toBeNull();
  expect(el.getAttribute('aria-invalid')).toBeNull();
}

beforeEach(() => {
  document.body.innerHTML = '';
  __resetHotkeys();
});

interface Case {
  label: string;
  bad: string;
  good: string;
  message: string;
}

/** Each bad value: Save shows the message and sends nothing; the corrected value clears it. */
async function checkCases(cases: Case[], save: string | RegExp, call: ReturnType<typeof installApi>[string]) {
  for (const c of cases) {
    const before = byLabel(c.label).value;
    setInput(byLabel(c.label), c.bad);
    await press(save);
    expectBad(byLabel(c.label), c.message);
    expect(call).not.toHaveBeenCalled();
    setInput(byLabel(c.label), c.good);
    expectFine(byLabel(c.label));
    setInput(byLabel(c.label), before || c.good);
  }
}

describe('Item drawer', () => {
  const open = async (api: Parameters<typeof installApi>[0] = {}, item: ReturnType<typeof makeItem> | null = null) => {
    const fns = installApi({ createItem: 5, updateItem: undefined, previewServiceCost: null, getItemLots: [], ...api });
    render(<ItemEditDrawer isOpen item={item} onClose={() => {}} onSaved={() => {}} />);
    await flush();
    return fns;
  };
  const fill = () => {
    setInput(byLabel('Item Name *'), 'Pen');
    setInput(byLabel('Sale Price (₹) *'), '10');
  };

  it('warns per field, sends nothing and clears when corrected', async () => {
    const api = await open();
    fill();
    await checkCases(
      [
        { label: 'Item Name *', bad: ' ', good: 'Pen', message: 'Item name is required' },
        { label: 'Sale Price (₹) *', bad: '-1', good: '10', message: 'Sale price must be a number that is 0 or more' },
        {
          label: 'MRP (₹, optional)',
          bad: '0',
          good: '12',
          message: 'MRP must be greater than 0 (leave it empty for no MRP)',
        },
        {
          label: 'Low Stock Level (base units)',
          bad: '-1',
          good: '3',
          message: 'Low stock level must be a number that is 0 or more',
        },
        {
          label: 'Opening Stock (optional)',
          bad: '-2',
          good: '',
          message: 'Opening stock must be a number that is 0 or more',
        },
      ],
      'Save Item',
      api.createItem
    );
  });

  it('opening stock and its cost are linked', async () => {
    await open({ createItem: refuse('initial_cost') });
    fill();
    setInput(byLabel('Opening Stock (optional)'), '2');
    setInput(byLabel(/^Purchase Price/), '3');
    await press('Save Item');
    expectBad(byLabel(/^Purchase Price/), 'Refused');
    setInput(byLabel('Opening Stock (optional)'), '4');
    expectFine(byLabel(/^Purchase Price/));
  });

  it('switching to Service leaves no errors from hidden fields, and can save', async () => {
    const api = await open();
    fill();
    setInput(byLabel('MRP (₹, optional)'), '0');
    setInput(byLabel('Low Stock Level (base units)'), '-1');
    await press('Save Item');
    click(byTid('type-service'));
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
    await press('Save Service');
    expect(api.createItem.mock.calls[0][0]).toMatchObject({ mrp: null, lowStockThreshold: 5 });
  });

  it('a deleted-name clash and its Restore button go when the name is edited', async () => {
    await open({
      createItem: async () => {
        throw {
          type: 'DeletedNameClash',
          details: { field: 'name', code: 'ITEM_NAME_DELETED', existingId: 3, message: 'Pen was deleted' },
        };
      },
    });
    fill();
    await press('Save Item');
    expectBad(byLabel('Item Name *'), 'Pen was deleted');
    expect(byTid('item-restore-clash')).not.toBeNull();
    setInput(byLabel('Item Name *'), 'Pen 2');
    expectFine(byLabel('Item Name *'));
    expect(byTid('item-restore-clash')).toBeNull();
  });

  it('a refused unit change leaves a plain note, not an error', async () => {
    await open({ updateItem: refuse('base_unit') }, makeItem());
    setInput(byLabel('Base Unit *'), 'KG');
    await press('Save Changes');
    expectFine(byLabel('Base Unit *'));
    expect(byLabel('Base Unit *').disabled).toBe(true);
    expect(byTid('unit-locked-note').textContent).toBe('Refused');
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('a backend field error clears on edit', async () => {
    await open({ createItem: refuse('name') });
    fill();
    await press('Save Item');
    expectBad(byLabel('Item Name *'), 'Refused');
    setInput(byLabel('Item Name *'), 'Pencil');
    expectFine(byLabel('Item Name *'));
  });
});

describe('Item quick create', () => {
  it('warns per field, sends nothing, and a backend error clears on edit', async () => {
    const api = installApi({ createItem: refuse('default_sale_price') });
    render(<ItemQuickCreateModal isOpen initialName="Pen" withStock onClose={() => {}} onCreated={() => {}} />);
    await flush();
    setInput(byTid('quick-item-price'), '10');
    setInput(byTid('quick-item-stock'), '2');
    setInput(byTid('quick-item-cost'), '3');
    await checkCases(
      [
        { label: 'Sale Price (₹) *', bad: '-1', good: '10', message: 'Sale price must be a number that is 0 or more' },
        { label: 'Purchase Price / base unit (₹) *', bad: '-1', good: '3', message: 'Purchase price must be 0 or more' },
      ],
      /^Save/,
      api.createItem
    );
    await press(/^Save/);
    expectBad(byTid('quick-item-price'), 'Refused');
    setInput(byTid('quick-item-price'), '11');
    expectFine(byTid('quick-item-price'));
  });
});

describe('Bundle dialog', () => {
  it('warns per field, sends nothing, and a backend error clears on edit', async () => {
    const api = installApi({ getBundleSuggestions: [], createBundle: refuse('default_bundle_price') });
    render(<BundleCreationModal isOpen onClose={() => {}} initialItemId={1} />);
    await flush();
    setInput(byLabel('Bundle Name *'), 'Box');
    await checkCases(
      [
        { label: 'Multiplier (PCS per Bundle) *', bad: '1', good: '5', message: 'Units per bundle must be greater than 1' },
        { label: 'Bundle Sale Price (₹)', bad: '-1', good: '5', message: 'Bundle price must be a number that is 0 or more' },
        { label: 'Bundle MRP (₹)', bad: '0', good: '9', message: 'Bundle MRP must be greater than 0 (leave it empty for no MRP)' },
      ],
      'Create Bundle',
      api.createBundle
    );
    await press('Create Bundle');
    expectBad(byLabel('Bundle Sale Price (₹)'), 'Refused');
    setInput(byLabel('Bundle Sale Price (₹)'), '6');
    expectFine(byLabel('Bundle Sale Price (₹)'));
  });
});

describe('Charge type dialog', () => {
  it('warns per field, sends nothing, and a backend error clears on edit', async () => {
    const api = installApi({ createChargeType: refuse('default_amount') });
    render(
      <ChargeTypeQuickCreateModal isOpen initialName="Freight" side="SALE" onClose={() => {}} onCreated={() => {}} />
    );
    await flush();
    const amount = () => byTid('charge-type-default');
    // Save is disabled while the name is blank, so only leaving the field shows that one.
    focus(byLabel('Name *'));
    setInput(byLabel('Name *'), '');
    blurTo(amount());
    expectBad(byLabel('Name *'), 'Name is required');
    setInput(byLabel('Name *'), 'Freight');
    expectFine(byLabel('Name *'));
    await checkCases(
      [
        { label: 'Default amount (optional)', bad: '0', good: '', message: 'Must be greater than 0 (or leave empty)' },
      ],
      /^Save/,
      api.createChargeType
    );
    setInput(amount(), '5');
    await press(/^Save/);
    expectBad(amount(), 'Refused');
    setInput(amount(), '6');
    expectFine(amount());
  });
});

describe('Expense form', () => {
  const type = { id: 1, name: 'Tea', isActive: true, createdAt: '' };
  const open = async (over: Parameters<typeof installApi>[0] = {}) => {
    const api = installApi({
      searchExpenseTypes: [type],
      listExpenseTypes: [type],
      getNextExpenseCode: 'EXP-1',
      listExpenses: { items: [], total: 0, page: 1, limit: 50, totalAmount: 0 },
      createExpense: { expenseCode: 'EXP-1' },
      ...over,
    });
    render(<ExpensesPage />);
    await flush();
    return api;
  };
  const pickType = async () => {
    setInput(byTid('expense-type-input'), 'tea');
    await waitFor(() => !!document.querySelector('[role="option"]'));
    click(document.querySelector('[role="option"]')!);
    await flush();
  };

  it('warns on type, amount and date, sends nothing and clears when corrected', async () => {
    const api = await open();
    setInput(byTid('expense-date'), '');
    await press('Save Expense');
    expect(api.createExpense).not.toHaveBeenCalled();
    expectBad(byTid('expense-date'), 'Date is required');
    expect(byTid('expense-type-input').getAttribute('aria-invalid')).toBe('true');
    expectBad(byTid('expense-amount'), 'Amount must be greater than 0.');
    setInput(byTid('expense-date'), '2026-04-01');
    expectFine(byTid('expense-date'));
    setInput(byTid('expense-amount'), '5');
    expectFine(byTid('expense-amount'));
    await pickType();
    expect(byTid('expense-type-input').getAttribute('aria-invalid')).toBeNull();
    expect(bodyText()).not.toContain('Choose or create an expense type');
  });

  it('shows no errors on the emptied form after a save', async () => {
    const api = await open();
    await pickType();
    focus(byTid('expense-amount'));
    setInput(byTid('expense-amount'), '5');
    await press('Save Expense');
    await flush(20);
    expect(api.createExpense).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('a backend amount error stays through blur and clears on edit', async () => {
    await open({ createExpense: refuse('amount') });
    await pickType();
    setInput(byTid('expense-amount'), '5');
    await press('Save Expense');
    focus(byTid('expense-amount'));
    blurTo(byTid('expense-notes'));
    expectBad(byTid('expense-amount'), 'Refused');
    setInput(byTid('expense-amount'), '6');
    expectFine(byTid('expense-amount'));
  });

  it('the new-type panel drops its backend error on typing', async () => {
    await open({ searchExpenseTypes: [], createExpenseType: refuse('name') });
    setInput(byTid('expense-type-input'), 'Toner');
    await waitFor(() => !!document.querySelector('[data-create-option]'));
    click(document.querySelector('[data-create-option]')!);
    await press('Save type');
    expectBad(byTid('expense-type-name'), 'Refused');
    setInput(byTid('expense-type-name'), 'Toners');
    expectFine(byTid('expense-type-name'));
  });
});

describe('Single-bill settlement', () => {
  const amount = () => document.querySelector<HTMLInputElement>('input[aria-label="Settlement amount"]')!;
  const date = () => byLabel('Settlement Date');

  it('warns on amount and date, sends nothing, and backend errors clear on edit', async () => {
    const api = installApi({ settleBillPayment: refuse('amount_paid') });
    render(
      <SettlementModal isOpen onClose={() => {}} partyId={1} partyName="A" totalDue={50} transactionType="SALE" transactionId={4} />
    );
    setInput(amount(), '0');
    setInput(date(), '');
    await press('Record Settlement');
    expect(api.settleBillPayment).not.toHaveBeenCalled();
    expectBad(amount(), 'Settlement amount must be greater than 0');
    expectBad(date(), 'Settlement date is required');
    setInput(amount(), '10');
    setInput(date(), '2026-04-01');
    expectFine(amount());
    expectFine(date());
    await press('Record Settlement');
    expectBad(amount(), 'Refused');
    setInput(amount(), '11');
    expectFine(amount());
  });
});

describe('Stock adjustment form', () => {
  const item = { itemId: 9, name: 'Pen', currentStock: 5, baseUnit: 'PCS' };
  const view = { previousStock: 5, newStock: 4, unitCost: null, lossValue: 1, valueChange: -1 };
  const qty = () => byLabel('Quantity (PCS) *');
  const date = () => byLabel('Adjustment Date');

  it('warns on the item when none is picked', async () => {
    const api = installApi({ createStockAdjustment: {} });
    render(<StockAdjustmentForm />);
    await press('Apply Adjustment');
    expect(api.createStockAdjustment).not.toHaveBeenCalled();
    expect(byTid('item-search-input').getAttribute('aria-invalid')).toBe('true');
    expect(bodyText()).toContain('Select an item first');
  });

  it('warns on quantity and date, sends nothing, and backend errors clear on edit', async () => {
    const api = installApi({ previewStockAdjustment: view, createStockAdjustment: refuse('quantity') });
    render(<StockAdjustmentForm item={item} />);
    setInput(qty(), '0');
    setInput(date(), '');
    await press('Apply Adjustment');
    expect(api.createStockAdjustment).not.toHaveBeenCalled();
    expectBad(qty(), 'Enter a quantity greater than 0');
    expectBad(date(), 'Adjustment date is required');
    setInput(qty(), '2');
    setInput(date(), '2026-04-01');
    expectFine(qty());
    expectFine(date());
    await act(async () => new Promise((r) => setTimeout(r, 400)));
    await press('Apply Adjustment');
    expectBad(qty(), 'Refused');
    setInput(qty(), '3');
    expectFine(qty());
  });
});

describe('A lone "-" or "." is refused, never saved as empty or 0', () => {
  /** Puts each lone character in the box: Save shows the message and sends nothing. */
  async function refuses(box: () => HTMLInputElement, message: string, save: string | RegExp, call: ReturnType<typeof installApi>[string]) {
    const before = box().value;
    for (const text of ['-', '.']) {
      setInput(box(), text);
      expect(box().value).toBe(text);
      await press(save);
      expectBad(box(), message);
      expect(call).not.toHaveBeenCalled();
    }
    setInput(box(), before);
  }
  const label = (text: string | RegExp) => () => byLabel(text);
  const drawer = async (item: ReturnType<typeof makeItem> | null = null) => {
    const api = installApi({ createItem: 5, updateItem: undefined, previewServiceCost: null, getItemLots: [] });
    render(<ItemEditDrawer isOpen item={item} onClose={() => {}} onSaved={() => {}} />);
    await flush();
    return api;
  };

  it('item drawer: physical fields', async () => {
    const api = await drawer();
    setInput(byLabel('Item Name *'), 'Pen');
    setInput(byLabel('Sale Price (₹) *'), '10');
    await refuses(label('Sale Price (₹) *'), 'Enter a sale price', 'Save Item', api.createItem);
    await refuses(label('MRP (₹, optional)'), 'Enter a number (leave empty for none)', 'Save Item', api.createItem);
    await refuses(label('Low Stock Level (base units)'), 'Enter a number for the low stock level', 'Save Item', api.createItem);
    await refuses(label('Opening Stock (optional)'), 'Enter a number', 'Save Item', api.createItem);
    setInput(byLabel('Opening Stock (optional)'), '2');
    await refuses(label(/^Purchase Price/), 'Enter a number', 'Save Item', api.createItem);
  });

  it('item drawer: service cost and component quantity', async () => {
    const service = makeItem({ itemId: 2, itemType: 'SERVICE', baseUnit: 'PRINT' });
    const api = installApi({
      updateItem: undefined,
      previewServiceCost: null,
      getServiceComponents: [{ componentItemId: 1, name: 'Paper', baseUnit: 'SHEET', quantityPerUnit: 2, currentStock: 4 }],
    });
    render(<ItemEditDrawer isOpen item={service} onClose={() => {}} onSaved={() => {}} />);
    await flush();
    await refuses(label('Service cost (₹/unit, optional)'), 'Enter a number (leave empty for none)', 'Save Changes', api.updateItem);
    await refuses(() => byTid('component-qty'), 'Enter a number for the component quantity', 'Save Changes', api.updateItem);
    setInput(byTid('component-qty'), '.5');
    expectFine(byTid('component-qty'));
    await press('Save Changes');
    expect(api.updateItem.mock.calls[0][1]).toMatchObject({ components: [{ componentItemId: 1, quantityPerUnit: 0.5 }] });
  });

  it('item quick create', async () => {
    const api = installApi({ createItem: 5 });
    render(<ItemQuickCreateModal isOpen initialName="Pen" withStock onClose={() => {}} onCreated={() => {}} />);
    await flush();
    setInput(byTid('quick-item-price'), '10');
    setInput(byTid('quick-item-stock'), '2');
    setInput(byTid('quick-item-cost'), '3');
    await refuses(() => byTid('quick-item-mrp'), 'Enter a number (leave empty for none)', /^Save/, api.createItem);
    await refuses(() => byTid('quick-item-price'), 'Enter a sale price', /^Save/, api.createItem);
    await refuses(() => byTid('quick-item-stock'), 'Enter the stock on hand', /^Save/, api.createItem);
    await refuses(() => byTid('quick-item-cost'), 'Enter the purchase price', /^Save/, api.createItem);
  });

  it('bundle dialog', async () => {
    const api = installApi({ getBundleSuggestions: [], createBundle: {} });
    render(<BundleCreationModal isOpen onClose={() => {}} initialItemId={1} />);
    await flush();
    setInput(byLabel('Bundle Name *'), 'Box');
    await refuses(label('Multiplier (PCS per Bundle) *'), 'Enter a number for the multiplier', 'Create Bundle', api.createBundle);
    await refuses(label('Bundle Sale Price (₹)'), 'Enter a number (or leave empty)', 'Create Bundle', api.createBundle);
    await refuses(label('Bundle MRP (₹)'), 'Enter a number (or leave empty)', 'Create Bundle', api.createBundle);
  });

  it('charge type dialog', async () => {
    const api = installApi({ createChargeType: {} });
    render(<ChargeTypeQuickCreateModal isOpen initialName="Freight" side="SALE" onClose={() => {}} onCreated={() => {}} />);
    await flush();
    await refuses(() => byTid('charge-type-default'), 'Must be greater than 0 (or leave empty)', /^Save/, api.createChargeType);
  });

  it('party opening balance', async () => {
    const api = installApi({ listParties: [], createParty: 5 });
    render(<PartiesPage />);
    click(buttonByText(/Add Party/));
    await flush();
    setInput(document.querySelector('[role="dialog"] input')!, 'Ramesh');
    await refuses(label(/owes you/), 'Opening balance must be a number', /^Save/, api.createParty);
  });

  it('settings opening cash', async () => {
    const api = installApi({
      getShopSettings: { id: 1, shopName: 'Shop', phone: null, address: null, taxId: null, openingCash: 500 },
      getAppConfig: { backupDirectory: 'C:/b', defaultBackupDirectory: 'C:/b' },
      listBackups: [],
      updateShopSettings: undefined,
    });
    render(<SettingsPage />);
    await waitFor(() => byTid('opening-cash').value === '500');
    await refuses(() => byTid('opening-cash'), 'Opening cash must be a number', /Save/, api.updateShopSettings);
  });
});
