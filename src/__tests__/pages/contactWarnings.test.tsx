import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '../testUtils';
import { PartiesPage } from '@/pages/PartiesPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { PartySelector } from '@/components/domain/PartySelector';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import { press } from '../components/saleFixtures';
import { installApi, flush, waitFor, click, setInput, bodyText, buttonByText } from './helpers';
import { focus, blurTo } from '../hooks/fieldEvents';
import type { PartyListRow } from '@/types';

const FORM = 'Enter a 10-digit mobile number, or a landline with its STD code';
const errorOf = (el: Element) => document.getElementById(`${el.id}-error`)?.textContent ?? null;

/** The three behaviours every phone field shares. `other` is somewhere else to put focus. */
function checkWarnings(phone: () => HTMLInputElement, other: () => HTMLElement) {
  focus(phone());
  setInput(phone(), '98765');
  expect(errorOf(phone())).toBeNull();
  blurTo(other());
  expect(errorOf(phone())).toBe(FORM);
  setInput(phone(), '9876543210');
  expect(errorOf(phone())).toBeNull();
  expect(phone().getAttribute('aria-invalid')).toBeNull();
  focus(phone());
  setInput(phone(), '98765432101');
  expect(errorOf(phone())).toBe(FORM);
  // Erasing below 10 digits is still typing: quiet until the field is left again.
  setInput(phone(), '9876543');
  expect(errorOf(phone())).toBeNull();
  blurTo(other());
  expect(errorOf(phone())).toBe(FORM);
  focus(phone());
  setInput(phone(), '98765432');
  expect(errorOf(phone())).toBeNull();
  setInput(phone(), '9876543210');
  blurTo(other());
  expect(errorOf(phone())).toBeNull();
  expect(phone().getAttribute('aria-invalid')).toBeNull();
}

/** Fresh field: an 11-digit number warns before the field is ever left. */
function checkImmediate(phone: () => HTMLInputElement) {
  setInput(phone(), '98765432101');
  expect(errorOf(phone())).toBe(FORM);
  setInput(phone(), '9876543210');
  expect(errorOf(phone())).toBeNull();
}

const reject = (field: string, message: string) => async () => {
  throw { type: 'ValidationError', details: { field, message } };
};

beforeEach(() => {
  document.body.innerHTML = '';
  __resetHotkeys();
});

describe('Party dialog warnings', () => {
  const dlg = () => document.querySelector('[role="dialog"]')!;
  const inputs = () => Array.from(dlg().querySelectorAll('input'));
  const name = () => inputs()[0];
  const phone = () => inputs()[1];
  const amount = () => dlg().querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
  const date = () => dlg().querySelector<HTMLInputElement>('input[type="date"]')!;
  const save = async () => {
    click(buttonByText(/^Save/, dlg()));
    await flush();
  };

  async function openAdd(api: Parameters<typeof installApi>[0] = {}) {
    const fns = installApi({ listParties: [], ...api });
    render(<PartiesPage />);
    click(buttonByText(/Add Party/));
    await flush();
    return fns;
  }

  it('warns on the phone and clears when corrected', async () => {
    await openAdd();
    checkWarnings(phone, name);
  });

  it('warns on 11 digits while typing', async () => {
    await openAdd();
    checkImmediate(phone);
  });

  it('does not flag an untouched Name, and Cancel closes', async () => {
    await openAdd();
    focus(name());
    blurTo(phone());
    expect(errorOf(name())).toBeNull();
    click(buttonByText(/^Cancel/, dlg()));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('Save with problems calls nothing and focuses the first one', async () => {
    const api = await openAdd({ createParty: 5 });
    setInput(name(), 'Ramesh');
    setInput(phone(), '98765');
    setInput(amount(), '-5');
    await save();
    expect(api.createParty).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(phone());
    expect(errorOf(amount())).toBe('Opening balance cannot be negative');
    setInput(phone(), '');
    setInput(amount(), '5');
    setInput(date(), '');
    await save();
    expect(api.createParty).not.toHaveBeenCalled();
    expect(errorOf(date())).toBe('Enter the As of date');
    expect(document.activeElement).toBe(date());
  });

  it.each([
    ['name', 0],
    ['phone', 1],
    ['opening_balance.amount', 3],
    ['opening_balance.as_of_date', 4],
  ])('shows a backend %s error on its field until edited', async (field, index) => {
    await openAdd({ createParty: reject(field, 'Refused') });
    setInput(name(), 'Ramesh');
    setInput(amount(), '5');
    await save();
    const input = () => inputs()[index];
    expect(errorOf(input())).toBe('Refused');
    setInput(input(), index === 4 ? '2026-04-01' : '7012345678');
    expect(errorOf(input())).toBeNull();
    expect(input().getAttribute('aria-invalid')).toBeNull();
  });

  it('saves an edit that leaves an old invalid phone as it was', async () => {
    const row: PartyListRow = {
      id: 7, name: 'Ramesh', phone: '111', partyType: 'CUSTOMER', notes: null, isActive: true, createdAt: '',
      updatedAt: '', outstandingBalance: 0, transactionCount: 0,
    };
    const api = installApi({ listParties: [row], updateParty: undefined });
    render(<PartiesPage />);
    await waitFor(() => bodyText().includes('Ramesh'));
    click(document.querySelector('button[title="Edit"]')!);
    await flush();
    setInput(name(), 'Ramesh K');
    await save();
    expect(api.updateParty).toHaveBeenCalledTimes(1);
    expect(api.updateParty.mock.calls[0][1]).toMatchObject({ name: 'Ramesh K', phone: '111' });
  });
});

describe('PartySelector inline create warnings', () => {
  const name = () => document.querySelector<HTMLInputElement>('input[aria-label="New customer name"]')!;
  const phone = () => document.querySelector<HTMLInputElement>('input[aria-label="New customer phone"]')!;

  async function openCreate(api: Parameters<typeof installApi>[0] = {}) {
    const fns = installApi({ listParties: [], ...api });
    render(<PartySelector partyType="CUSTOMER" onSelectParty={() => {}} />);
    await flush();
    press(window, 'c', { altKey: true, code: 'KeyC' });
    await flush();
    return fns;
  }

  it('warns on the phone and clears when corrected', async () => {
    await openCreate();
    checkWarnings(phone, name);
  });

  it('warns on 11 digits while typing', async () => {
    await openCreate();
    checkImmediate(phone);
  });

  it('Enter with a bad phone calls nothing and focuses it', async () => {
    const api = await openCreate({ createParty: 5 });
    setInput(name(), 'Ramesh');
    setInput(phone(), '98765');
    press(name(), 'Enter');
    await flush();
    expect(api.createParty).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(phone());
  });

  it('shows a backend phone error on the field until edited', async () => {
    await openCreate({ createParty: reject('phone', 'Refused') });
    setInput(name(), 'Ramesh');
    press(name(), 'Enter');
    await flush();
    expect(errorOf(phone())).toBe('Refused');
    setInput(phone(), '9876543210');
    expect(errorOf(phone())).toBeNull();
  });
});

describe('Shop profile warnings', () => {
  const input = (label: string) => {
    const l = Array.from(document.querySelectorAll('label')).find((x) => x.textContent === label)!;
    return document.getElementById(l.htmlFor) as HTMLInputElement;
  };
  const shopName = () => input('Shop Name');
  const phone = () => input('Phone');
  const taxId = () => input('Tax / GST ID');
  const cash = () => input('Opening cash (₹)');
  const save = async () => {
    click(buttonByText('Save Profile'));
    await flush();
  };

  async function open(over: Record<string, unknown> = {}, shop: Record<string, unknown> = {}) {
    const fns = installApi({
      getShopSettings: { id: 1, shopName: 'Shop', phone: null, address: null, taxId: null, openingCash: 0, ...shop },
      getAppConfig: { testingMode: false, backupDirectory: 'C:/b', isDefaultDirectory: true },
      listBackups: [],
      updateShopSettings: undefined,
      getDashboardMetrics: { cashInHand: 0 },
      ...over,
    });
    render(<SettingsPage />);
    await waitFor(() => shopName().value === 'Shop');
    return fns;
  }

  it('warns on the phone and clears when corrected', async () => {
    await open();
    checkWarnings(phone, shopName);
  });

  it('warns on 11 digits while typing', async () => {
    await open();
    checkImmediate(phone);
  });

  it('uppercases the tax ID and warns after leaving it', async () => {
    await open();
    focus(taxId());
    setInput(taxId(), 'abcde');
    expect(taxId().value).toBe('ABCDE');
    expect(errorOf(taxId())).toBeNull();
    blurTo(phone());
    expect(errorOf(taxId())).toBe('Enter a 15-character GSTIN or a 10-character PAN');
    setInput(taxId(), 'abcde1234f');
    expect(errorOf(taxId())).toBeNull();
    expect(taxId().getAttribute('aria-invalid')).toBeNull();
  });

  it('Save with problems calls nothing and focuses the first one', async () => {
    const api = await open();
    setInput(phone(), '98765');
    setInput(cash(), '-1');
    await save();
    expect(api.updateShopSettings).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(phone());
    expect(errorOf(cash())).toBe('Opening cash cannot be negative');
    setInput(shopName(), ' ');
    await save();
    expect(errorOf(shopName())).toBe('Shop name is required');
    expect(document.activeElement).toBe(shopName());
  });

  it.each([
    ['phone', phone, '7012345678'],
    ['tax_id', taxId, 'ABCDE1234F'],
    ['opening_cash', cash, '3'],
  ])('shows a backend %s error on its field until edited', async (field, el, next) => {
    await open({ updateShopSettings: reject(field, 'Refused') });
    await save();
    expect(errorOf(el())).toBe('Refused');
    setInput(el(), next);
    expect(errorOf(el())).toBeNull();
  });

  it('saves with old invalid values, and checks them against the newly saved ones after', async () => {
    const api = await open({}, { phone: '111', taxId: 'old' });
    setInput(shopName(), 'New Shop');
    await save();
    expect(api.updateShopSettings.mock.calls[0][0]).toMatchObject({ phone: '111', taxId: 'old' });
    expect(bodyText()).toContain('Shop profile saved');
    setInput(phone(), '9876543210');
    expect(bodyText()).not.toContain('Shop profile saved');
    await save();
    expect(api.updateShopSettings).toHaveBeenCalledTimes(2);
    // '111' is no longer the saved value, so typing it back is checked.
    setInput(phone(), '111');
    await save();
    expect(api.updateShopSettings).toHaveBeenCalledTimes(2);
    expect(errorOf(phone())).toBe(FORM);
  });
});
