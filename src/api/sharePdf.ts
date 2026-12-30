/**
 * Save or share a printable document as PDF or PNG pages: mounts it in `#print-root`, runs the
 * backend commands and always unmounts. Outside Tauri it prints with `window.print()` instead.
 */
import type { ReactElement } from 'react';
import { mountPrintHost } from '@/components/print/printHost';
import { todayLocal } from '@/lib/dates';
import { documentsPath, pickSavePath, type FileFilter } from './fileDialog';
import { isTauri } from './index';
import { invokeCmd } from './ipc';

export type ExportFormat = 'PDF' | 'PNG';

export interface ExportResult {
  /** One path for a PDF, one per page for PNG; empty when `printed`. */
  paths: string[];
  /** Browser mode: the print window was opened instead, no file was made. */
  printed?: boolean;
}

export interface ExportToFileOptions {
  format: ExportFormat;
  /** Suggested name without extension. */
  fileName: string;
  /** A path already chosen (retry after `ExportConflictError`): no save dialog. */
  dest?: string;
  overwrite?: boolean;
}

export interface ExportAndShareOptions {
  format: ExportFormat;
  fileName: string;
  /** Title shown by the share window. */
  title: string;
}

/** Numbered image files exist already. Retry with `{ dest, overwrite: true }`. */
export class ExportConflictError extends Error {
  constructor(
    readonly dest: string,
    message: string,
  ) {
    super(message);
    this.name = 'ExportConflictError';
  }
}

const FILTERS: Record<ExportFormat, FileFilter[]> = {
  PDF: [{ name: 'PDF document', extensions: ['pdf'] }],
  PNG: [{ name: 'PNG image', extensions: ['png'] }],
};

/** "Low stock 2026-12-25", "Ledger - Ramesh 2026-12-25": no characters a file name cannot hold. */
export function exportFileName(label: string, date: string = todayLocal()): string {
  // eslint-disable-next-line no-control-regex
  const safe = label.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${safe} ${date}`;
}

let running = false;

async function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  if (running) throw new Error('A file is still being created. Try again in a moment.');
  running = true;
  try {
    return await work();
  } finally {
    running = false;
  }
}

/** Mounts `doc` for the duration of the backend export. */
async function writeFiles(
  doc: ReactElement,
  format: ExportFormat,
  dest: string | null,
  fileName: string,
  overwrite: boolean,
): Promise<string[]> {
  const host = mountPrintHost();
  host.hold();
  try {
    host.render(doc);
    await host.settle();
    return await invokeCmd<string[]>('export_document', { format, dest, fileName, overwrite });
  } finally {
    host.cleanup();
  }
}

async function printInBrowser(doc: ReactElement): Promise<ExportResult> {
  const host = mountPrintHost();
  host.render(doc);
  await host.settle();
  if (!host.isDone()) host.print();
  return { paths: [], printed: true };
}

const isOverwriteConflict = (e: unknown): boolean =>
  (e as { type?: string }).type === 'ValidationError' &&
  (e as { details?: { field?: string } }).details?.field === 'overwrite';

/** Save as a file the user picks. Null when the save dialog is cancelled. */
export function exportToFile(doc: ReactElement, options: ExportToFileOptions): Promise<ExportResult | null> {
  const { format, fileName, overwrite = false } = options;
  return oneAtATime(async () => {
    if (!isTauri()) return printInBrowser(doc);
    let dest = options.dest;
    if (!dest) {
      const name = `${fileName}.${format.toLowerCase()}`;
      const picked = await pickSavePath(FILTERS[format], (await documentsPath(name)) ?? name);
      if (!picked) return null;
      dest = picked;
    }
    try {
      return { paths: await writeFiles(doc, format, dest, fileName, overwrite) };
    } catch (e) {
      if (isOverwriteConflict(e)) throw new ExportConflictError(dest, (e as Error).message);
      throw e;
    }
  });
}

/** Export into the share folder, then open the Windows share window with those files. */
export function exportAndShare(doc: ReactElement, options: ExportAndShareOptions): Promise<ExportResult> {
  const { format, fileName, title } = options;
  return oneAtATime(async () => {
    if (!isTauri()) return printInBrowser(doc);
    const paths = await writeFiles(doc, format, null, fileName, false);
    await invokeCmd<void>('share_files', { paths, title });
    return { paths };
  });
}
