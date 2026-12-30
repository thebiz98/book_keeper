import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { invokeMock } from '../setup';
import { ExportConflictError, exportAndShare, exportFileName, exportToFile } from '@/api/sharePdf';
import { cleanupPrintRoot, mountPrintHost } from '@/components/print/printHost';
import { printBillDocument } from '@/components/print/usePrintBill';
import type { SaleDetailView } from '@/types';

const save = vi.fn<(o: unknown) => Promise<string | null>>();
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: (o: unknown) => save(o) }));
vi.mock('@tauri-apps/api/path', () => ({
  documentDir: async () => 'C:\\Docs',
  join: async (...p: string[]) => p.join('\\'),
}));

const doc = <div>THE DOCUMENT</div>;
const root = () => document.getElementById('print-root');
const commands = () => invokeMock.mock.calls.map((c) => c[0]);
const argsOf = (i: number) => invokeMock.mock.calls[i][1];

beforeEach(() => {
  save.mockReset();
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (cmd) => (cmd === 'export_document' ? ['C:\\t\\a-1.png', 'C:\\t\\a-2.png'] : null));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  act(() => cleanupPrintRoot());
  vi.restoreAllMocks();
});

describe('exportFileName', () => {
  it('appends the date and drops characters a file name cannot hold', () => {
    expect(exportFileName('Low stock', '2026-12-25')).toBe('Low stock 2026-12-25');
    expect(exportFileName('Ledger - A/B "Traders": आगरा', '2026-12-25')).toBe('Ledger - A B Traders आगरा 2026-12-25');
  });
});

describe('exportToFile', () => {
  it('mounts nothing when the save dialog is cancelled', async () => {
    let mounted: HTMLElement | null = null;
    save.mockImplementation(async () => {
      mounted = root();
      return null;
    });
    await expect(exportToFile(doc, { format: 'PDF', fileName: 'List' })).resolves.toBeNull();
    expect(mounted).toBeNull();
    expect(root()).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: 'C:\\Docs\\List.pdf', filters: [{ name: 'PDF document', extensions: ['pdf'] }] }),
    );
  });

  it('exports the mounted document to the chosen path, then removes it', async () => {
    save.mockResolvedValue('D:\\x\\List.pdf');
    let printed: string | null | undefined;
    invokeMock.mockImplementation(async () => {
      printed = root()?.textContent;
      return ['D:\\x\\List.pdf'];
    });
    await expect(exportToFile(doc, { format: 'PDF', fileName: 'List' })).resolves.toEqual({ paths: ['D:\\x\\List.pdf'] });
    expect(printed).toBe('THE DOCUMENT');
    expect(argsOf(0)).toEqual({ format: 'PDF', dest: 'D:\\x\\List.pdf', fileName: 'List', overwrite: false });
    expect(root()).toBeNull();
  });

  it('cleans up after an export error and allows the next export', async () => {
    save.mockResolvedValue('D:\\List.pdf');
    invokeMock.mockRejectedValueOnce({ type: 'IoError', details: 'open in another program' });
    await expect(exportToFile(doc, { format: 'PDF', fileName: 'List' })).rejects.toMatchObject({
      message: 'open in another program',
    });
    expect(root()).toBeNull();
    await expect(exportToFile(doc, { format: 'PDF', fileName: 'List' })).resolves.not.toBeNull();
  });

  it('reports an overwrite conflict, then retries the same path without the dialog', async () => {
    save.mockResolvedValue('D:\\List.png');
    invokeMock.mockRejectedValueOnce({ type: 'ValidationError', details: { field: 'overwrite', message: 'List-1.png exists' } });
    const error = await exportToFile(doc, { format: 'PNG', fileName: 'List' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExportConflictError);
    expect(error).toMatchObject({ dest: 'D:\\List.png', message: 'List-1.png exists' });
    expect(root()).toBeNull();

    const { dest } = error as ExportConflictError;
    await exportToFile(doc, { format: 'PNG', fileName: 'List', dest, overwrite: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(argsOf(1)).toEqual({ format: 'PNG', dest: 'D:\\List.png', fileName: 'List', overwrite: true });
  });

  it('refuses a second export and a bill print while one is running', async () => {
    save.mockResolvedValue('D:\\List.pdf');
    let finish!: (paths: string[]) => void;
    invokeMock.mockImplementation(() => new Promise((r) => (finish = r as (paths: string[]) => void)));
    const first = exportToFile(doc, { format: 'PDF', fileName: 'List' });
    await vi.waitFor(() => expect(invokeMock).toHaveBeenCalled());
    await expect(exportAndShare(doc, { format: 'PDF', fileName: 'L', title: 'L' })).rejects.toThrow(/still being created/);
    await expect(printBillDocument('SALE', { shopName: 'S' }, {} as SaleDetailView)).rejects.toThrow(/still being created/);
    expect(root()?.textContent).toBe('THE DOCUMENT');
    finish(['D:\\List.pdf']);
    await expect(first).resolves.toEqual({ paths: ['D:\\List.pdf'] });
    act(() => mountPrintHost().cleanup());
  });
});

describe('exportAndShare', () => {
  it('exports to the share folder, then shares exactly those files', async () => {
    const result = await exportAndShare(doc, { format: 'PNG', fileName: 'List', title: 'Low stock' });
    expect(result).toEqual({ paths: ['C:\\t\\a-1.png', 'C:\\t\\a-2.png'] });
    expect(commands()).toEqual(['export_document', 'share_files']);
    expect(argsOf(0)).toEqual({ format: 'PNG', dest: null, fileName: 'List', overwrite: false });
    expect(argsOf(1)).toEqual({ paths: result.paths, title: 'Low stock' });
    expect(save).not.toHaveBeenCalled();
    expect(root()).toBeNull();
  });

  it('does not share when the export fails', async () => {
    invokeMock.mockRejectedValueOnce({ type: 'IoError', details: 'no' });
    await expect(exportAndShare(doc, { format: 'PDF', fileName: 'L', title: 'L' })).rejects.toBeTruthy();
    expect(commands()).toEqual(['export_document']);
    expect(root()).toBeNull();
  });
});

describe('outside Tauri', () => {
  const globals = window as unknown as Record<string, unknown>;
  let saved: Record<string, unknown>;
  beforeEach(() => {
    saved = { __TAURI__: globals.__TAURI__, __TAURI_INTERNALS__: globals.__TAURI_INTERNALS__ };
    delete globals.__TAURI__;
    delete globals.__TAURI_INTERNALS__;
  });
  afterEach(() => {
    Object.assign(globals, saved);
  });

  it('prints the mounted document instead and says so', async () => {
    let printed: string | null | undefined;
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      printed = root()?.textContent;
    });
    for (const run of [
      () => exportToFile(doc, { format: 'PDF', fileName: 'L' }),
      () => exportAndShare(doc, { format: 'PDF', fileName: 'L', title: 'L' }),
    ]) {
      await expect(run()).resolves.toEqual({ paths: [], printed: true });
      expect(printed).toBe('THE DOCUMENT');
      act(() => {
        window.dispatchEvent(new Event('afterprint'));
      });
      expect(root()).toBeNull();
    }
    expect(print).toHaveBeenCalledTimes(2);
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
