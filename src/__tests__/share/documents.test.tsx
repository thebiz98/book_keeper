import { describe, it, expect } from 'vitest';
import { render } from '../testUtils';
import { ItemListDocument, type ItemListFields } from '@/components/print/ItemListDocument';
import { LedgerDocument } from '@/components/print/LedgerDocument';
import type { ItemSearchResult, PartyLedgerEntry, PartyLedgerView } from '@/types';

const shop = { shopName: 'Sharma Stores', phone: '98765' };
const ALL: ItemListFields = { salePrice: true, mrp: true, category: true, status: true, lowStockLevel: true };
const NONE: ItemListFields = { salePrice: false, mrp: false, category: false, status: false, lowStockLevel: false };

const item = (over: Partial<ItemSearchResult>): ItemSearchResult =>
  ({
    itemId: 1, name: 'टाटा नमक', category: 'Grocery', barcode: null, baseUnit: 'KG', itemType: 'GOODS', mrp: 30,
    defaultSalePrice: 28, currentStock: 4, isLowStock: true, lowStockThreshold: 10, bundles: [], matchedBundleId: null,
    ...over,
  }) as ItemSearchResult;

const rows = [
  item({}),
  item({ itemId: 2, name: 'Empty', currentStock: 0, mrp: null, category: null, lowStockThreshold: 0 }),
  item({ itemId: 3, name: 'Plenty', currentStock: 50, isLowStock: false }),
  item({ itemId: 4, name: 'Lamination', itemType: 'SERVICE', currentStock: 0, isLowStock: false, serviceCost: 777.77 }),
];

const heads = () => Array.from(document.querySelectorAll('th')).map((h) => h.textContent);
const cells = (row: number) =>
  Array.from(document.querySelectorAll('[data-testid="print-row"]')[row].querySelectorAll('td')).map((c) => c.textContent);
const body = () => document.body.textContent ?? '';

describe('ItemListDocument', () => {
  it('prints only number, item and quantity when no option is on', () => {
    render(<ItemListDocument shop={shop} title="Stock list" date="2026-12-25" rows={rows} fields={NONE} />);
    expect(heads()).toEqual(['#', 'Item', 'Quantity']);
    expect(cells(0)).toEqual(['1', 'टाटा नमक', '4 KG']);
    expect(body()).toContain('Stock list');
    expect(body()).toContain('25-12-2026');
    expect(body()).toContain('Sharma Stores');
    expect(body()).not.toContain('₹');
  });

  it('prints every option, with dashes for services, a missing MRP and an alert that is off', () => {
    render(<ItemListDocument shop={shop} title="Low stock list" date="2026-12-25" rows={rows} fields={ALL} />);
    expect(heads()).toEqual(['#', 'Item', 'Quantity', 'Sale price', 'MRP', 'Category', 'Status', 'Low stock level']);
    expect(cells(0)).toEqual(['1', 'टाटा नमक', '4 KG', '₹28.00', '₹30.00', 'Grocery', 'Low Stock', '10 KG']);
    expect(cells(1)).toEqual(['2', 'Empty', '0 KG', '₹28.00', '—', '—', 'Out of Stock', '—']);
    expect(cells(2)[6]).toBe('In Stock');
    expect(cells(3)).toEqual(['4', 'Lamination', '—', '₹28.00', '₹30.00', 'Grocery', '—', '—']);
    expect(body()).not.toContain('777');
    expect(body().toLowerCase()).not.toMatch(/cost|profit/);
  });

  it('adds the Required column and leaves missing or blank entries empty', () => {
    const required = new Map<number, number | null>([[1, 25], [2, null]]);
    render(
      <ItemListDocument shop={shop} title="Low stock list" date="2026-12-25" rows={rows} fields={NONE} required={required} />,
    );
    expect(heads()).toEqual(['#', 'Item', 'Quantity', 'Required']);
    expect([0, 1, 2].map((r) => cells(r)[3])).toEqual(['25 KG', '', '']);
  });
});

const entry = (transactionType: string, transactionCode: string, over: Partial<PartyLedgerEntry> = {}): PartyLedgerEntry => ({
  date: '2026-11-20', transactionCode, transactionType, debit: 0, credit: 0, runningBalance: 321, notes: 'SECRET NOTE', ...over,
});

const entries = [
  entry('SALE', 'SAL-1', { debit: 500 }),
  entry('SALE', 'SAL-2', { debit: 100 }),
  entry('UPFRONT', 'SAL-2', { credit: 40 }),
  entry('SETTLEMENT', 'SAL-1', { credit: 60 }),
  entry('RETURN', 'RET-1'),
  entry('RETURN_CREDIT', 'SAL-1', { credit: 10 }),
  entry('REFUND_OUT', 'RET-1'),
  entry('REFUND_IN', 'RET-2'),
  entry('PURCHASE', 'PUR-1', { debit: 1 }),
];

const ledger = (partyType: 'CUSTOMER' | 'VENDOR', currentBalance: number): PartyLedgerView =>
  ({
    party: { id: 1, name: 'रमेश', phone: '99999', partyType, notes: 'SECRET PARTY NOTE' },
    currentBalance,
    bills: [{ transactionCode: 'SAL-1', isOpeningBalance: true }],
    payments: [],
    returns: [],
    entries,
  }) as unknown as PartyLedgerView;

const balanceRow = () => document.querySelector('[data-testid="print-balance"]')?.textContent;

describe('LedgerDocument', () => {
  it('prints the full statement with readable types and the running balance, never notes', () => {
    render(<LedgerDocument shop={shop} ledger={ledger('CUSTOMER', 450)} entries={entries} isFull date="2026-12-25" />);
    expect(heads()).toEqual(['Date', 'Ref', 'Type', 'Debit', 'Credit', 'Balance']);
    expect(entries.map((_, i) => cells(i)[2])).toEqual([
      'Opening balance', 'Sale', 'Paid with bill', 'Payment', 'Goods returned', 'Return credit', 'Refund', 'Refund', 'Purchase',
    ]);
    expect(cells(0)).toEqual(['20-11-2026', 'SAL-1', 'Opening balance', '₹500.00', '', '₹321.00']);
    expect(body()).toContain('रमेश');
    expect(body()).toContain('99999');
    expect(body()).toContain('Statement of account');
    expect(body()).not.toContain('Selected entries');
    expect(body()).not.toContain('SECRET');
    expect(balanceRow()).toBe('Current balance payable by you₹450.00');
  });

  it('labels a partial ledger and leaves out the running balance', () => {
    const picked = entries.slice(0, 2);
    render(<LedgerDocument shop={shop} ledger={ledger('VENDOR', 450)} entries={picked} isFull={false} date="2026-12-25" />);
    expect(heads()).toEqual(['Date', 'Ref', 'Type', 'Debit', 'Credit']);
    expect(document.querySelectorAll('[data-testid="print-row"]')).toHaveLength(2);
    expect(body()).toContain('Selected entries');
    expect(body()).not.toContain('₹321.00');
    expect(balanceRow()).toBe('Current balance payable to you₹450.00');
  });

  it.each([
    ['CUSTOMER', 0, 'Current balance (nothing due)₹0.00'],
    ['CUSTOMER', -25, 'Advance received from you₹25.00'],
    ['VENDOR', -25, 'Advance paid to you₹25.00'],
  ] as const)('words the balance of a %s at %d', (partyType, balance, expected) => {
    render(<LedgerDocument shop={shop} ledger={ledger(partyType, balance)} entries={entries} isFull date="2026-12-25" />);
    expect(balanceRow()).toBe(expected);
  });
});
