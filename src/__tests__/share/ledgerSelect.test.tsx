import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, StrictMode, useState } from 'react';
import { render } from '../testUtils';
import { bodyText, buttonByText, click, flush, installApi } from '../pages/helpers';
import { invokeMock } from '../setup';
import { PartyLedgerDrawer } from '@/components/domain/PartyLedgerDrawer';
import { PartiesPage } from '@/pages/PartiesPage';
import { cleanupPrintRoot } from '@/components/print/printHost';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import { todayLocal } from '@/lib/dates';
import { useAppStore } from '@/store/useAppStore';
import type { PartyLedgerEntry, PartyLedgerView, PartyType } from '@/types';

const save = vi.fn<(o: unknown) => Promise<string | null>>();
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: (o: unknown) => save(o) }));
vi.mock('@tauri-apps/api/path', () => ({
  documentDir: async () => 'C:\\Docs',
  join: async (...p: string[]) => p.join('\\'),
}));

const entry = (day: number, code: string, type: string, debit: number, credit: number, balance: number): PartyLedgerEntry => ({
  date: `2026-12-0${day}`, transactionCode: code, transactionType: type, debit, credit, runningBalance: balance, notes: 'private',
});

/** A fresh object on every call, as a real reload gives. */
function ledger(id = 7, partyType: PartyType = 'CUSTOMER', entries?: PartyLedgerEntry[]): PartyLedgerView {
  const sale = partyType === 'CUSTOMER' ? 'SALE' : 'PURCHASE';
  return {
    party: { id, name: id === 7 ? 'Sharma' : 'Verma', partyType, phone: '999', isActive: true },
    currentBalance: 250,
    bills: [{ id: 5, transactionType: sale, transactionCode: 'B-1', isOpeningBalance: false, balanceDue: 250 }],
    payments: [
      { id: 12, settlementDate: '2026-12-02', partyId: id, kind: 'SETTLEMENT', transactionType: sale, transactionId: 5, amountPaid: 150, paymentMode: 'CASH' },
    ],
    returns: [],
    entries: entries ?? [
      entry(1, 'B-1', sale, 500, 0, 500),
      entry(2, 'B-1', 'SETTLEMENT', 0, 150, 350),
      entry(3, 'B-1', 'RETURN_CREDIT', 0, 100, 250),
    ],
  } as unknown as PartyLedgerView;
}

/** What was in `#print-root` at each export. */
let printed: HTMLElement[] = [];
let setParty: (id: number | null) => void;
let closed = 0;

beforeEach(() => {
  __resetHotkeys();
  useAppStore.setState({ shopLoaded: true, shopProfile: { shopName: 'Test Shop' } });
  printed = [];
  closed = 0;
  save.mockReset().mockResolvedValue('D:\\x\\ledger.pdf');
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (cmd) => {
    if (cmd !== 'export_document') return null;
    printed.push(document.getElementById('print-root')!.cloneNode(true) as HTMLElement);
    return ['D:\\x\\ledger.pdf'];
  });
});
afterEach(() => {
  act(() => cleanupPrintRoot());
});

const Host = () => {
  const [partyId, setPartyId] = useState<number | null>(7);
  setParty = setPartyId;
  return (
    <PartyLedgerDrawer
      partyId={partyId}
      onClose={() => {
        closed++;
        setPartyId(null);
      }}
    />
  );
};

const q = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as unknown as T;
const selectButton = () => q<HTMLButtonElement>('[data-testid="select-entries-button"]');
const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]'));
const headBox = () => q<HTMLInputElement>('input[aria-label="Select all entries"]');
const count = () => q('[data-testid="selected-count"]')?.textContent;
const rows = () => Array.from(document.querySelector('[role="dialog"] table')!.querySelectorAll('tbody tr'));
const shareDialog = () => q('[data-testid="share-dialog"]')?.closest('[role="dialog"]') as HTMLElement | undefined;
const bar = () => q('[data-testid="selection-bar"]');
const finalButton = () =>
  Array.from(bar().querySelectorAll('button')).find((b) => /^Share \d+ entr(y|ies)$/.test(b.textContent!))!;
const done = () => click(finalButton());
const startEmpty = () => {
  click(selectButton());
  click(buttonByText('Clear', bar()));
};
const settle = async () => {
  for (let i = 0; i < 6; i++) await flush(20);
};
const escape = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));

async function open(getPartyLedger: unknown = async (id: number) => ledger(id)) {
  const api = installApi({
    getPartyLedger,
    deleteSettlement: { removedAmount: 150, transactionId: 5 },
    getSaleDetails: () => new Promise(() => {}),
    getBillEditGuard: () => new Promise(() => {}),
  });
  render(<Host />);
  await flush();
  return api;
}

async function exportPdf() {
  click(buttonByText('Save', shareDialog()!));
  await settle();
}

const column = () => Array.from(printed.at(-1)!.querySelectorAll('th')).map((e) => e.textContent);
const printedTypes = () =>
  Array.from(printed.at(-1)!.querySelectorAll('[data-testid="print-row"]')).map((r) => r.children[2].textContent);

describe('Party ledger select mode', () => {
  it('turns on with checkboxes and a bar, and Cancel turns it off', async () => {
    await open();
    expect(boxes()).toHaveLength(0);
    expect(bar()).toBeNull();
    expect(selectButton().textContent).toBe('Share');
    click(selectButton());
    expect(bar().textContent).toContain('Choose entries to share');
    expect(boxes().map((b) => b.checked)).toEqual([true, true, true]);
    expect(finalButton().textContent).toBe('Share 3 entries');
    click(boxes()[0]);
    click(boxes()[1]);
    expect(finalButton().textContent).toBe('Share 1 entry');
    click(boxes()[2]);
    expect(finalButton().textContent).toBe('Share 0 entries');
    expect(boxes()).toHaveLength(3);
    expect(boxes()[1].getAttribute('aria-label')).toBe('Select 2026-12-02 B-1 SETTLEMENT');
    expect(count()).toBe('0 selected');
    expect(finalButton().disabled).toBe(true);
    expect(q('[data-testid="settlement-edit-12"]').closest('fieldset')!.disabled).toBe(true);
    click(boxes()[0]);
    click(buttonByText('Cancel', bar()));
    expect(bar()).toBeNull();
    expect(boxes()).toHaveLength(0);
    expect(q('[data-testid="settlement-edit-12"]').closest('fieldset')!.disabled).toBe(false);
    click(selectButton());
    expect(count()).toBe('3 selected');
  });

  it('a row click toggles instead of opening the bill', async () => {
    const api = await open();
    startEmpty();
    click(rows()[0].querySelectorAll('td')[1]);
    expect(count()).toBe('1 selected');
    expect(boxes()[0].checked).toBe(true);
    click(boxes()[0]);
    expect(count()).toBe('0 selected');
    expect(api.getSaleDetails).not.toHaveBeenCalled();
    click(buttonByText('Cancel', bar()));
    click(rows()[0].querySelectorAll('td')[1]);
    await flush();
    expect(api.getSaleDetails).toHaveBeenCalled();
  });

  it('header checkbox: none, some, all; the bar selects all and clears', async () => {
    await open();
    startEmpty();
    expect([headBox().checked, headBox().indeterminate]).toEqual([false, false]);
    click(boxes()[1]);
    expect([headBox().checked, headBox().indeterminate]).toEqual([false, true]);
    click(headBox());
    expect([headBox().checked, headBox().indeterminate]).toEqual([true, false]);
    expect(count()).toBe('3 selected');
    click(headBox());
    expect(count()).toBe('0 selected');
    click(buttonByText('Select all', bar()));
    expect(count()).toBe('3 selected');
    click(buttonByText('Clear', bar()));
    expect(count()).toBe('0 selected');
  });

  it.each(['CUSTOMER', 'VENDOR'] as const)('%s: every entry gives the full statement', async (type) => {
    await open(async () => ledger(7, type));
    startEmpty();
    click(headBox());
    done();
    expect(shareDialog()!.textContent).toContain('All 3 entries, with running balance.');
    await exportPdf();
    expect(column()).toEqual(['Date', 'Ref', 'Type', 'Debit', 'Credit', 'Balance']);
    expect(printed[0].querySelector('[data-testid="print-selected"]')).toBeNull();
    expect(printed[0].querySelector('[data-testid="print-party"] .print-label')!.textContent).toBe(type === 'CUSTOMER' ? 'Customer' : 'Vendor');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: `C:\\Docs\\Ledger - Sharma ${todayLocal()}.pdf` }),
    );
  });

  it('a part gives selected entries in ledger order, without running balance', async () => {
    await open();
    startEmpty();
    click(boxes()[2]);
    click(boxes()[0]);
    done();
    expect(shareDialog()!.textContent).toContain(
      '2 of 3 entries. Shows the current balance, not the running balance.',
    );
    await exportPdf();
    expect(column()).toEqual(['Date', 'Ref', 'Type', 'Debit', 'Credit']);
    expect(printedTypes()).toEqual(['Sale', 'Return credit']);
    expect(printed[0].querySelector('[data-testid="print-selected"]')!.textContent).toBe('Selected entries');
    expect(printed[0].querySelector('[data-testid="print-balance"]')!.textContent).toContain('250');
    expect(printed[0].textContent).not.toContain('private');
  });

  it('closing the dialog keeps the drawer, the selection and the loaded data', async () => {
    const api = await open();
    startEmpty();
    click(boxes()[1]);
    done();
    escape();
    expect(shareDialog()).toBeUndefined();
    expect(closed).toBe(0);
    expect(count()).toBe('1 selected');
    done();
    click(buttonByText('Close', shareDialog()!));
    expect(count()).toBe('1 selected');
    expect(api.getPartyLedger).toHaveBeenCalledTimes(1);
    escape();
    expect(closed).toBe(1);
  });

  it('a reload drops the selection and the dialog, and waits for the new data', async () => {
    let release!: () => void;
    let calls = 0;
    await open(async () => {
      if (++calls > 1) await new Promise<void>((r) => (release = r));
      return ledger();
    });
    click(q('[data-testid="settlement-delete-12"]'));
    click(selectButton());
    click(boxes()[0]);
    done();
    click(buttonByText('Delete payment'));
    await flush();
    // Old data is still on screen while loading.
    expect(shareDialog()).toBeUndefined();
    expect(bar()).toBeNull();
    expect(selectButton().disabled).toBe(true);
    release();
    await flush();
    expect(selectButton().disabled).toBe(false);
    click(selectButton());
    expect(count()).toBe('3 selected');
  });

  it.each([
    ['another party', 8],
    ['closing the drawer', null],
  ])('%s drops the selection, and coming back starts outside select mode', async (_name, next) => {
    await open();
    click(selectButton());
    click(boxes()[0]);
    done();
    act(() => setParty(next));
    expect(shareDialog()).toBeUndefined();
    expect(bar()).toBeNull();
    await flush();
    expect(bar()).toBeNull();
    act(() => setParty(7));
    await flush();
    expect(boxes()).toHaveLength(0);
    click(selectButton());
    expect(count()).toBe('3 selected');
  });

  it('offers no Share button for an empty ledger', async () => {
    await open(async () => ledger(7, 'CUSTOMER', []));
    expect(bodyText()).toContain('No ledger entries yet.');
    expect(selectButton()).toBeNull();
  });
});

describe('Party ledger opened from the Share ledger icon', () => {
  const rowButton = (name: string, title: string) =>
    Array.from(document.querySelectorAll('tbody tr'))
      .find((r) => r.querySelector('td')!.textContent === name)!
      .querySelector<HTMLButtonElement>(`button[title="${title}"]`)!;
  const closeDrawer = async () => {
    escape();
    await flush();
  };

  async function openPage(name: string, title: string, getPartyLedger: unknown = async (id: number) => ledger(id)) {
    const party = (id: number, partyName: string) => ({
      id, name: partyName, partyType: 'CUSTOMER', transactionCount: 1, outstandingBalance: 250,
    });
    const api = installApi({
      listParties: async () => [party(7, 'Sharma'), party(8, 'Verma')],
      getPartyLedger,
      deleteSettlement: { removedAmount: 150, transactionId: 5 },
    });
    render(
      <StrictMode>
        <PartiesPage />
      </StrictMode>,
    );
    await flush();
    click(rowButton(name, title));
    await flush();
    return api;
  }

  it('opens that party with every entry ticked', async () => {
    const api = await openPage('Verma', 'Share ledger');
    expect(rowButton('Verma', 'Share ledger').getAttribute('aria-label')).toBe('Share ledger');
    expect(api.getPartyLedger).toHaveBeenLastCalledWith(8);
    expect(bodyText()).toContain('Ledger - Verma');
    expect(count()).toBe('3 selected');
    expect(boxes().map((b) => b.checked)).toEqual([true, true, true]);
    expect(shareDialog()).toBeUndefined();
  });

  it('the book icon opens the normal ledger, also after a share opening', async () => {
    await openPage('Sharma', 'Share ledger');
    await closeDrawer();
    click(rowButton('Sharma', 'View Transaction History'));
    await flush();
    expect(selectButton()).not.toBeNull();
    expect(bar()).toBeNull();
  });

  it('Cancel stays cancelled through a reload', async () => {
    const api = await openPage('Sharma', 'Share ledger');
    click(buttonByText('Cancel', bar()));
    expect(bar()).toBeNull();
    expect(selectButton()).not.toBeNull();
    const loads = api.getPartyLedger.mock.calls.length;
    click(q('[data-testid="settlement-delete-12"]'));
    click(buttonByText('Delete payment'));
    await flush();
    expect(api.getPartyLedger.mock.calls.length).toBeGreaterThan(loads);
    expect(bar()).toBeNull();
  });

  it.each(['Sharma', 'Verma'])('starts again when reopened, then on %s', async (next) => {
    await openPage('Sharma', 'Share ledger');
    click(buttonByText('Cancel', bar()));
    await closeDrawer();
    click(rowButton(next, 'Share ledger'));
    await flush();
    expect(bodyText()).toContain(`Ledger - ${next}`);
    expect(count()).toBe('3 selected');
  });

  it('starts nothing for an empty ledger', async () => {
    await openPage('Sharma', 'Share ledger', async () => ledger(7, 'CUSTOMER', []));
    expect(bodyText()).toContain('No ledger entries yet.');
    expect(bar()).toBeNull();
    expect(selectButton()).toBeNull();
  });
});
