import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render } from '../testUtils';
import { byText, click, flush, installApi, key, typeInto } from '../inventory/testHelpers';
import { catalog, manyItems } from './shareHelpers';
import { invokeMock } from '../setup';
import { useAppStore } from '@/store/useAppStore';
import { InventoryPage } from '@/pages/InventoryPage';
import { __resetHotkeys } from '@/hooks/useHotkeys';

const items = manyItems(260);

beforeEach(() => {
  __resetHotkeys();
  window.history.replaceState(null, '', '/');
  useAppStore.setState({ shopLoaded: true, shopProfile: { shopName: 'Test Shop' } });
});

async function mount(getItemsCatalog = catalog(items)) {
  const api = installApi({ getItemsCatalog });
  const r = render(<InventoryPage />);
  await flush();
  return { api, ...r };
}

const q = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as unknown as T;
const rowBox = (name: string) => q<HTMLInputElement>(`input[aria-label="Select ${name}"]`);
const headBox = () => q<HTMLInputElement>('input[aria-label="Select all on this page"]');
const count = () => q('[data-testid="selected-count"]').textContent;
const button = (text: string | RegExp) => byText(document.body, 'button', text) as HTMLButtonElement;
const select = () => click(q('[data-testid="select-items-button"]'));
const shareChosen = () => button(/^Share \d+ items?$/);
const search = async (text: string) => {
  typeInto(q('input[aria-label="Search items"]'), text);
  await flush(200);
};

describe('Inventory select mode', () => {
  it('names the buttons for sharing, with nothing ticked at the start', async () => {
    await mount();
    expect(q('[data-testid="select-items-button"]').textContent).toBe('Share');
    select();
    expect(q('[data-testid="selection-bar"]').textContent).toContain('Choose items to share');
    expect(shareChosen().textContent).toBe('Share 0 items');
    click(rowBox('Item 001'));
    expect(shareChosen().textContent).toBe('Share 1 item');
    click(rowBox('Item 002'));
    expect(shareChosen().textContent).toBe('Share 2 items');
  });

  // Renders several full pages; the default 5 s is too tight on a busy machine.
  it('keeps the selection across pages and searches', { timeout: 15000 }, async () => {
    await mount();
    select();
    click(rowBox('Item 002'));
    click(button('Next'));
    await flush();
    click(rowBox('Item 051'));
    expect(count()).toBe('2 selected');
    await search('Item 2');
    expect(count()).toBe('2 selected');
    click(rowBox('Item 200'));
    await search('');
    expect(rowBox('Item 002').checked).toBe(true);
    expect(count()).toBe('3 selected');
    click(button('Clear'));
    expect(count()).toBe('0 selected');
    expect(shareChosen().textContent).toBe('Share 0 items');
    expect(shareChosen().disabled).toBe(true);
  });

  it('page checkbox is indeterminate for a part of the page and toggles the whole page', async () => {
    await mount();
    select();
    expect(headBox().indeterminate).toBe(false);
    click(rowBox('Item 001'));
    expect(headBox().indeterminate).toBe(true);
    expect(headBox().checked).toBe(false);
    click(headBox());
    expect(count()).toBe('50 selected');
    expect(headBox().checked).toBe(true);
    expect(headBox().indeterminate).toBe(false);
    click(headBox());
    expect(count()).toBe('0 selected');
  });

  it('selects all matching in pages of 200', async () => {
    const { api } = await mount();
    select();
    click(button('Select all 260 matching'));
    await flush();
    expect(count()).toBe('260 selected');
    const calls = api.getItemsCatalog.mock.calls.map((c) => c[0]).filter((f) => f.limit === 200);
    expect(calls).toEqual([
      { category: null, lowStockOnly: null, search: null, page: 1, limit: 200 },
      { category: null, lowStockOnly: null, search: null, page: 2, limit: 200 },
    ]);
  });

  it('uses the search on screen for select all', async () => {
    const { api } = await mount();
    select();
    await search('Item 1');
    click(button('Select all 100 matching'));
    await flush();
    expect(count()).toBe('100 selected');
    expect(api.getItemsCatalog).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Item 1', limit: 200 }));
  });

  it('a failed select all shows the error and keeps the selection', async () => {
    const paged = catalog(items);
    const fn = vi.fn(async (f: Parameters<typeof paged>[0]) => {
      if (f.limit === 200 && f.page === 2) throw { type: 'DatabaseError', details: 'disk gone' };
      return paged(f);
    });
    await mount(fn);
    select();
    click(rowBox('Item 003'));
    click(button('Select all 260 matching'));
    await flush();
    expect(q('[role="alert"]').textContent).toContain('disk gone');
    expect(count()).toBe('1 selected');
    expect(shareChosen().disabled).toBe(false);
  });

  it.each([
    ['the search changes', () => typeInto(q('input[aria-label="Search items"]'), 'x')],
    ['the filter changes', () => click(q('input[aria-label="Low stock only"]'))],
    ['Clear is pressed', () => click(button('Clear'))],
    ['select mode is cancelled', () => click(button('Cancel'))],
  ])('ignores a select all result when %s meanwhile', async (_name, act) => {
    const paged = catalog(items);
    let finish!: () => void;
    const fn = vi.fn(async (f: Parameters<typeof paged>[0]) => {
      if (f.limit === 200) await new Promise<void>((r) => (finish = r));
      return paged(f);
    });
    await mount(fn);
    select();
    click(button('Select all 260 matching'));
    expect(shareChosen().disabled).toBe(true);
    act();
    finish();
    await flush(200);
    if (!q('[data-testid="selection-bar"]')) select();
    expect(count()).toBe('0 selected');
    expect(fn.mock.calls.filter((c) => c[0].limit === 200)).toHaveLength(1);
  });

  it('row click, Enter and Space toggle; shortcuts, expansion and actions are off', async () => {
    const { container } = await mount();
    select();
    const row = q('[data-testid="item-row"]');
    click(row.querySelectorAll('td')[1]);
    expect(count()).toBe('1 selected');
    expect(q('[data-testid="item-details"]')).toBeNull();
    key(window, { key: 'Enter' });
    expect(count()).toBe('0 selected');
    key(window, { key: ' ' });
    expect(count()).toBe('1 selected');
    key(window, { key: 'e' });
    key(window, { key: 's' });
    key(window, { key: 'ArrowRight' });
    await flush();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(q('[data-testid="lot-expansion"]')).toBeNull();
    expect(q('button[aria-label^="Show lots"]')).toBeNull();
    expect(q('button[aria-label="Edit Item 001"]').closest('fieldset')!.disabled).toBe(true);
    expect(button(/Add Item/).disabled).toBe(true);
    expect(button(/Import Items/).disabled).toBe(true);
    click(button('Cancel'));
    expect(q('[data-testid="selection-bar"]')).toBeNull();
    expect(q('button[aria-label="Show lots for Item 001"]')).not.toBeNull();
    expect(q('button[aria-label="Edit Item 001"]').closest('fieldset')!.disabled).toBe(false);
  });

  it('a refetched page replaces the data of rows already selected', async () => {
    let stock = 5;
    const fn = vi.fn(async () => ({
      items: manyItems(2, () => ({ currentStock: stock })),
      total: 2,
      page: 1,
      limit: 50,
    }));
    await mount(fn);
    select();
    click(rowBox('Item 001'));
    stock = 9;
    click(button('Refresh'));
    await flush();
    click(shareChosen());
    click(byText(document.body, 'label', 'Add required quantity').querySelector('input')!);
    expect(count()).toBe('1 selected');
    let printed: string | undefined;
    invokeMock.mockImplementation(async (cmd) => {
      if (cmd !== 'export_document') return null;
      printed = document.querySelector('#print-root [data-col="qty"]')!.textContent!;
      return ['x.pdf'];
    });
    click(byText(q('[role="dialog"]'), 'button', 'Share'));
    for (let i = 0; i < 6; i++) await flush(20);
    expect(printed).toBe('9 PCS');
  });

  it('opens with low stock only and select mode from the Dashboard param, and consumes it', async () => {
    window.history.replaceState(null, '', '/?shareLowStock=1');
    const api = installApi({ getItemsCatalog: catalog(manyItems(4, (i) => ({ isLowStock: i < 3 }))) });
    render(
      <React.StrictMode>
        <InventoryPage />
      </React.StrictMode>,
    );
    await flush();
    expect(window.location.search).toBe('');
    expect(api.getItemsCatalog.mock.calls.every((c) => c[0].lowStockOnly === true)).toBe(true);
    expect(q<HTMLInputElement>('input[aria-label="Low stock only"]').checked).toBe(true);
    expect(count()).toBe('0 selected');
    expect(document.querySelectorAll('[data-testid="item-row"]')).toHaveLength(2);
    expect(button('Select all 2 matching').disabled).toBe(false);
  });
});
