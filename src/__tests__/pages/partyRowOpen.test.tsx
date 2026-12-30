import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from '../testUtils';
import { PartiesPage } from '@/pages/PartiesPage';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import type { PartyListRow, PartyType } from '@/types';
import { installApi, click, setInput, flush, waitFor, buttonByText, bodyText } from './helpers';
import { press } from '../components/saleFixtures';

const party = (id: number, name: string, partyType: PartyType = 'CUSTOMER'): PartyListRow => ({
  id,
  name,
  phone: `98765000${id}`,
  notes: null,
  partyType,
  isActive: true,
  createdAt: '2026-01-01 00:00:00',
  updatedAt: '2026-01-01 00:00:00',
  outstandingBalance: 100,
  transactionCount: 1,
  openingBalance: null,
});

const ledger = (id: number) => ({
  party: party(id, `Party ${id}`),
  currentBalance: 0,
  bills: [],
  payments: [],
  returns: [],
  entries: [{ date: '2026-09-01', transactionType: 'SALE', transactionCode: 'S-1', debit: 1, credit: 0, runningBalance: 1 }],
});

const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[data-testid="party-row"]'));
const dialog = () => document.querySelector('[role="dialog"]');
const searchBox = () => document.querySelector<HTMLInputElement>('input[placeholder^="Search by name"]')!;
const activeName = () => document.querySelector('[aria-selected="true"] td')?.textContent ?? null;
const inRow = (i: number, title: string) => rows()[i].querySelector<HTMLButtonElement>(`button[title="${title}"]`)!;
const key = async (k: string, el: Element = document.body) => {
  const ev = press(el, k);
  await flush();
  return ev;
};

async function open(customers = [party(1, 'Asha'), party(2, 'Bala')], vendors = [party(9, 'Vendor Co', 'VENDOR')]) {
  const api = installApi({
    listParties: async (tab: PartyType) => (tab === 'VENDOR' ? vendors : customers),
    searchParties: async () => customers.slice(1),
    getPartyLedger: async (id: number) => ledger(id),
    listDeletedParties: async () => ({ items: [], total: 0, page: 1, limit: 50 }),
  });
  render(<PartiesPage />);
  await waitFor(() => rows().length === customers.length && !bodyText().includes('Loading...'));
  return api;
}

/** The normal ledger: drawer open, not in share mode. */
async function expectLedger(api: Awaited<ReturnType<typeof open>>, id: number) {
  await waitFor(() => bodyText().includes(`Ledger - Party ${id}`));
  expect(api.getPartyLedger).toHaveBeenCalledTimes(1);
  expect(api.getPartyLedger).toHaveBeenCalledWith(id);
  expect(document.querySelector('[data-testid="selection-bar"]')).toBeNull();
}

beforeEach(() => __resetHotkeys());
afterEach(() => window.getSelection()?.removeAllRanges());

describe('PartiesPage row click', () => {
  it("opens that party's normal ledger", async () => {
    const api = await open();
    expect(rows()[1].className).toContain('cursor-pointer');
    click(rows()[1].querySelectorAll('td')[1]);
    await expectLedger(api, 2);
  });

  it('Edit opens only the edit dialog', async () => {
    const api = await open();
    click(inRow(0, 'Edit'));
    await flush();
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(bodyText()).toContain('Edit Party');
    expect(api.getPartyLedger).not.toHaveBeenCalled();
  });

  it('View opens only the normal ledger', async () => {
    const api = await open();
    click(inRow(1, 'View Transaction History').querySelector('svg')!);
    await expectLedger(api, 2);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it('Share opens only the ledger in share mode', async () => {
    const api = await open();
    click(inRow(0, 'Share ledger'));
    await waitFor(() => document.querySelector('[data-testid="selection-bar"]') !== null);
    expect(api.getPartyLedger).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });

  it('a text selection in the row blocks the click; one elsewhere does not', async () => {
    const api = await open();
    const phone = rows()[0].querySelectorAll('td')[1];
    window.getSelection()!.selectAllChildren(phone);
    click(phone);
    await flush();
    expect(dialog()).toBeNull();
    expect(api.getPartyLedger).not.toHaveBeenCalled();

    click(rows()[1].querySelectorAll('td')[0]);
    await expectLedger(api, 2);
  });
});

describe('PartiesPage keyboard', () => {
  it('up/down move the highlight, kept in view, and Enter opens that ledger', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      const api = await open();
      await key('ArrowDown');
      expect(activeName()).toBe('Asha');
      await key('ArrowDown');
      await key('ArrowDown');
      expect(activeName()).toBe('Bala');
      await key('ArrowUp');
      expect(activeName()).toBe('Asha');
      await key('ArrowDown');
      expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest' });
      await key('Enter');
      await expectLedger(api, 2);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('Down leaves the search box for the first row; Up on it goes back', async () => {
    await open();
    searchBox().focus();
    await key('ArrowDown', searchBox());
    expect(activeName()).toBe('Asha');
    expect(document.activeElement).not.toBe(searchBox());
    await key('ArrowUp');
    expect(activeName()).toBeNull();
    expect(document.activeElement).toBe(searchBox());
  });

  it('Enter in the search box searches at once and opens nothing', async () => {
    const api = await open();
    setInput(searchBox(), 'Bal');
    await key('Enter', searchBox());
    expect(api.searchParties).toHaveBeenCalledWith('Bal', 'CUSTOMER');
    expect(dialog()).toBeNull();
  });

  it('a highlighted row that leaves the list passes the highlight to the first row', async () => {
    await open();
    await key('ArrowDown');
    click(buttonByText('Vendors'));
    await waitFor(() => rows().length === 1);
    expect(activeName()).toBe('Vendor Co');
  });

  it('Enter on a focused icon button is left to that button', async () => {
    const api = await open();
    await key('ArrowDown');
    for (const title of ['Edit', 'View Transaction History', 'Share ledger']) {
      const ev = await key('Enter', inRow(1, title));
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(dialog()).toBeNull();
    expect(api.getPartyLedger).not.toHaveBeenCalled();
  });

  it.each(['Add Party', 'Import', 'Deleted parties', 'Delete party'])('keys do nothing behind: %s', async (name) => {
    const api = await open();
    await key('ArrowDown');
    if (name === 'Delete party') {
      click(inRow(0, 'Edit'));
      await flush();
    }
    click(buttonByText(name));
    await flush();
    expect(dialog()).not.toBeNull();
    const count = document.querySelectorAll('[role="dialog"]').length;
    await key('ArrowDown');
    await key('Enter');
    expect(activeName()).toBe('Asha');
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(count);
    expect(api.getPartyLedger).not.toHaveBeenCalled();
  });

  it('keys do nothing while the ledger drawer is open', async () => {
    const api = await open();
    await key('ArrowDown');
    await key('Enter');
    await expectLedger(api, 1);
    await key('ArrowDown');
    await key('Enter');
    expect(activeName()).toBe('Asha');
    expect(api.getPartyLedger).toHaveBeenCalledTimes(1);
  });

  it('an empty list ignores the keys', async () => {
    const api = await open([]);
    searchBox().focus();
    await key('ArrowDown', searchBox());
    expect(document.activeElement).toBe(searchBox());
    searchBox().blur();
    await key('ArrowDown');
    await key('Enter');
    expect(activeName()).toBeNull();
    expect(dialog()).toBeNull();
    expect(api.getPartyLedger).not.toHaveBeenCalled();
  });
});
