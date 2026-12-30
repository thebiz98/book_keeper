import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { render } from '../testUtils';
import { byText, click, flush, installApi, makeItem, typeInto } from '../inventory/testHelpers';
import { catalog } from './shareHelpers';
import { invokeMock } from '../setup';
import { InventoryPage } from '@/pages/InventoryPage';
import { cleanupPrintRoot } from '@/components/print/printHost';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import { useAppStore } from '@/store/useAppStore';
import { todayLocal } from '@/lib/dates';

const save = vi.fn<(o: unknown) => Promise<string | null>>();
const reveal = vi.fn();
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: (o: unknown) => save(o) }));
vi.mock('@tauri-apps/plugin-opener', () => ({ revealItemInDir: (p: string) => reveal(p) }));
vi.mock('@tauri-apps/api/path', () => ({
  documentDir: async () => 'C:\\Docs',
  join: async (...p: string[]) => p.join('\\'),
}));

const items = [
  makeItem({ itemId: 1, name: 'Zed Pen', isLowStock: true, currentStock: 1 }),
  makeItem({ itemId: 2, name: 'Apple Glue', isLowStock: true, currentStock: 0 }),
  makeItem({ itemId: 3, name: 'Lamination', itemType: 'SERVICE', isLowStock: false }),
];

/** What was in `#print-root` at each export. */
let printed: HTMLElement[] = [];

beforeEach(() => {
  __resetHotkeys();
  window.history.replaceState(null, '', '/');
  useAppStore.setState({ shopLoaded: true, shopProfile: { shopName: 'Test Shop' } });
  printed = [];
  save.mockReset().mockResolvedValue('D:\\x\\list.pdf');
  reveal.mockReset();
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (cmd) => {
    if (cmd !== 'export_document') return null;
    printed.push(document.getElementById('print-root')!.cloneNode(true) as HTMLElement);
    return ['D:\\x\\list.pdf'];
  });
});
afterEach(() => {
  act(() => cleanupPrintRoot());
});

const q = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as unknown as T;
const dialog = () => q('[role="dialog"]');
const button = (text: string | RegExp) => byText(dialog(), 'button', text) as HTMLButtonElement;
const box = (label: string) => byText(dialog(), 'label', label).querySelector('input') as HTMLInputElement;
const qty = (name: string) => q<HTMLInputElement>(`input[aria-label="Required quantity for ${name}"]`);
const status = () => q('[data-testid="share-status"]')?.textContent;
const names = () => Array.from(printed.at(-1)!.querySelectorAll('.print-item-name')).map((e) => e.textContent);
const column = (key: string) =>
  Array.from(printed.at(-1)!.querySelectorAll(`[data-col="${key}"]`)).map((e) => e.textContent);
const heads = () => Array.from(printed.at(-1)!.querySelectorAll('th')).map((e) => e.textContent);
const settle = async () => {
  for (let i = 0; i < 6; i++) await flush(20);
};
const press = async (text: string) => {
  click(button(text));
  await settle();
};

async function open({ lowStock = false, pick = ['Zed Pen', 'Apple Glue'] } = {}) {
  installApi({ getItemsCatalog: catalog(items) });
  render(<InventoryPage />);
  await flush();
  if (lowStock) {
    click(q('input[aria-label="Low stock only"]'));
    await flush();
  }
  click(q('[data-testid="select-items-button"]'));
  for (const name of pick) click(q(`input[aria-label="Select ${name}"]`));
  click(byText(document.body, 'button', /^Share \d+ items?$/));
}

describe('Stock list share dialog', () => {
  it('defaults: PDF, status only, no required column, prices off; rows sorted by name', async () => {
    await open();
    expect(box('PDF').checked).toBe(true);
    expect(box('Stock status').checked).toBe(true);
    for (const l of ['Sale price', 'MRP', 'Category', 'Low stock level', 'Add required quantity']) {
      expect(box(l).checked, l).toBe(false);
    }
    await press('Save');
    expect(names()).toEqual(['Apple Glue', 'Zed Pen']);
    expect(heads()).toEqual(['#', 'Item', 'Quantity', 'Status']);
    expect(printed[0].querySelector('.print-caption')!.textContent).toBe('Stock list');
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: `C:\\Docs\\Stock list ${todayLocal()}.pdf` }),
    );
  });

  it('ticked fields reach the document', async () => {
    await open();
    for (const l of ['Sale price', 'MRP', 'Category', 'Low stock level']) click(box(l));
    click(box('Stock status'));
    await press('Save');
    expect(heads()).toEqual(['#', 'Item', 'Quantity', 'Sale price', 'MRP', 'Category', 'Low stock level']);
  });

  it('low stock: title, required on by default; blank stays blank, zero is printed', async () => {
    await open({ lowStock: true });
    expect(box('Add required quantity').checked).toBe(true);
    expect(qty('Apple Glue').value).toBe('');
    typeInto(qty('Zed Pen'), '0');
    await press('Save');
    expect(printed[0].querySelector('.print-caption')!.textContent).toBe('Low stock list');
    expect(column('required')).toEqual(['', '0 PCS']);
    typeInto(qty('Apple Glue'), ' 12.5 ');
    await press('Save');
    expect(column('required')).toEqual(['12.5 PCS', '0 PCS']);
  });

  it('letters cannot be typed as a required quantity', async () => {
    await open({ lowStock: true });
    typeInto(qty('Zed Pen'), 'abc');
    expect(qty('Zed Pen').value).toBe('');
  });

  it.each(['-1', '.'])('blocks Save and Share on "%s" until fixed or the toggle is off', async (bad) => {
    await open({ lowStock: true });
    typeInto(qty('Zed Pen'), bad);
    expect(q('[role="alert"]').textContent).toBe('Enter 0 or more');
    expect(button('Save').disabled).toBe(true);
    expect(button('Share').disabled).toBe(true);
    click(box('Add required quantity'));
    expect(button('Save').disabled).toBe(false);
    click(box('Add required quantity'));
    typeInto(qty('Zed Pen'), '2');
    expect(q('[role="alert"]')).toBeNull();
    expect(button('Save').disabled).toBe(false);
  });

  it('a service has no quantity input; a low stock filter is needed for the low stock title', async () => {
    await open({ pick: ['Lamination', 'Zed Pen'] });
    click(box('Add required quantity'));
    expect(qty('Lamination')).toBeNull();
    expect(qty('Zed Pen')).not.toBeNull();
    await press('Save');
    expect(column('required')).toEqual(['', '']);
    expect(column('qty')[0]).toBe('—');
  });

  it('closing keeps the selection and what was typed', async () => {
    await open({ lowStock: true });
    typeInto(qty('Zed Pen'), '7');
    await press('Close');
    expect(dialog()).toBeNull();
    expect(q('[data-testid="selected-count"]').textContent).toBe('2 selected');
    click(byText(document.body, 'button', /^Share \d+ items?$/));
    expect(qty('Zed Pen').value).toBe('7');
  });

  it('save success offers Show in folder', async () => {
    await open();
    await press('Save');
    expect(status()).toContain('Saved.');
    await press('Show in folder');
    expect(reveal).toHaveBeenCalledWith('D:\\x\\list.pdf');
  });

  it('a cancelled save returns quietly to the options', async () => {
    save.mockResolvedValue(null);
    await open();
    await press('Save');
    expect(status()).toBeUndefined();
    expect(q('[role="alert"]')).toBeNull();
    expect(button('Save').disabled).toBe(false);
    expect(printed).toHaveLength(0);
  });

  it('images: says how many were saved', async () => {
    await open();
    invokeMock.mockResolvedValue(['D:\\a-1.png', 'D:\\a-2.png']);
    click(box('Image (PNG)'));
    await press('Save');
    expect(status()).toContain('Saved 2 images.');
  });

  it('asks before replacing numbered images, then retries the same path', async () => {
    save.mockResolvedValue('D:\\list.png');
    await open();
    click(box('Image (PNG)'));
    invokeMock.mockRejectedValueOnce({ type: 'ValidationError', details: { field: 'overwrite', message: 'list-1.png exists' } });
    await press('Save');
    expect(q('[data-testid="share-conflict"]').textContent).toContain('list-1.png exists');
    expect(button('Save').disabled).toBe(true);
    await press('Replace');
    expect(save).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenLastCalledWith('export_document', expect.objectContaining({ dest: 'D:\\list.png', overwrite: true }), undefined);
    expect(status()).toContain('Saved');
  });

  it('Keep existing files drops the question without exporting again', async () => {
    await open();
    invokeMock.mockRejectedValueOnce({ type: 'ValidationError', details: { field: 'overwrite', message: 'x exists' } });
    await press('Save');
    await press('Keep existing files');
    expect(q('[data-testid="share-conflict"]')).toBeNull();
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it('shows an export error and allows a retry', async () => {
    await open();
    invokeMock.mockRejectedValueOnce({ type: 'IoError', details: 'open in another program' });
    await press('Save');
    expect(q('[role="alert"]').textContent).toBe('open in another program');
    await press('Save');
    expect(status()).toContain('Saved');
  });

  it('a double click exports once and the dialog cannot be closed meanwhile', async () => {
    let finish!: (p: string[]) => void;
    invokeMock.mockImplementation(() => new Promise((r) => (finish = r as (p: string[]) => void)));
    await open();
    act(() => {
      button('Share').click();
      button('Share').click();
      button('Save').click();
    });
    await settle();
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    click(q('[data-modal-close]'));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialog()).not.toBeNull();
    invokeMock.mockResolvedValue(null);
    finish(['C:\\t\\a.pdf']);
    await settle();
    expect(status()).toBe('Share window opened with the PDF.');
    click(q('[data-modal-close]'));
    expect(dialog()).toBeNull();
  });

  it('browser mode says it printed, never "Saved"', async () => {
    const globals = window as unknown as Record<string, unknown>;
    const saved = { __TAURI__: globals.__TAURI__, __TAURI_INTERNALS__: globals.__TAURI_INTERNALS__ };
    await open();
    delete globals.__TAURI__;
    delete globals.__TAURI_INTERNALS__;
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    try {
      await press('Save');
      expect(print).toHaveBeenCalledTimes(1);
      expect(status()).toContain('print window');
      expect(status()).not.toContain('Saved');
    } finally {
      Object.assign(globals, saved);
      print.mockRestore();
    }
  });
});
