/**
 * Save or share a printable document as PDF or image. Knows nothing about what is in the
 * document: the caller passes how to build it, plus optional option controls as children.
 */
import React, { useRef, useState, type ReactElement } from 'react';
import { FolderOpen, Save, Share2 } from 'lucide-react';
import { errorMessage } from '@/api/errors';
import { revealInFolder } from '@/api/fileDialog';
import { ExportConflictError, exportAndShare, exportToFile, type ExportFormat } from '@/api/sharePdf';
import { useBusyLock } from '@/hooks/useHotkeys';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

export interface SharePdfDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  /** Called once per Save / Share, just before the export. */
  buildDocument: () => ReactElement | Promise<ReactElement>;
  /** Suggested file name without extension (see `exportFileName`). */
  fileName: string;
  /** Title shown by the Windows share window. */
  shareTitle: string;
  /** The options are not valid: Save and Share are blocked. */
  disabled?: boolean;
  /** Option controls; disabled while an export runs. */
  children?: React.ReactNode;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'saved'; paths: string[]; format: ExportFormat }
  | { kind: 'shared'; count: number; format: ExportFormat }
  | { kind: 'printed' }
  | { kind: 'conflict'; dest: string; message: string; format: ExportFormat }
  | { kind: 'error'; message: string };

const images = (n: number): string => `${n} image${n === 1 ? '' : 's'}`;

export const SharePdfDialog: React.FC<SharePdfDialogProps> = (props) =>
  // Mounted per opening, so format and result start fresh each time.
  props.isOpen ? <ShareDialogBody {...props} /> : null;

const ShareDialogBody: React.FC<SharePdfDialogProps> = ({
  onClose,
  title = 'Save or share',
  description,
  buildDocument,
  fileName,
  shareTitle,
  disabled = false,
  children,
}) => {
  const [format, setFormat] = useState<ExportFormat>('PDF');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  /** Set before React re-renders, so a double click cannot export twice. */
  const running = useRef(false);
  useBusyLock(busy);

  const run = async (work: () => Promise<Status>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setStatus({ kind: 'idle' });
    try {
      setStatus(await work());
    } catch (e) {
      setStatus({ kind: 'error', message: errorMessage(e) });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const save = (fmt: ExportFormat, retry?: { dest: string }) =>
    run(async () => {
      try {
        const result = await exportToFile(await buildDocument(), {
          format: fmt,
          fileName,
          ...(retry ? { dest: retry.dest, overwrite: true } : {}),
        });
        if (!result) return { kind: 'idle' };
        return result.printed ? { kind: 'printed' } : { kind: 'saved', paths: result.paths, format: fmt };
      } catch (e) {
        if (e instanceof ExportConflictError) {
          return { kind: 'conflict', dest: e.dest, message: e.message, format: fmt };
        }
        throw e;
      }
    });

  const share = () =>
    run(async () => {
      const result = await exportAndShare(await buildDocument(), { format, fileName, title: shareTitle });
      return result.printed ? { kind: 'printed' } : { kind: 'shared', count: result.paths.length, format };
    });

  const close = () => {
    if (!running.current) onClose();
  };

  const conflict = status.kind === 'conflict' ? status : null;
  const blocked = busy || disabled || !!conflict;

  return (
    <Modal
      isOpen
      onClose={close}
      title={title}
      description={description}
      size="lg"
      closeOnBackdrop={!busy}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={close} disabled={busy}>
            Close
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void share()}
            disabled={blocked}
            leftIcon={<Share2 className="h-3.5 w-3.5" />}
          >
            Share
          </Button>
          <Button size="sm" onClick={() => void save(format)} disabled={blocked} leftIcon={<Save className="h-3.5 w-3.5" />}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-xs text-slate-700 dark:text-slate-300" data-testid="share-dialog">
        {/* Changing an option drops the message about the file made with the old ones. */}
        <fieldset
          disabled={busy || !!conflict}
          className="flex min-w-0 flex-col gap-4 disabled:opacity-60"
          onChange={() => setStatus({ kind: 'idle' })}
        >
          <div role="radiogroup" aria-label="Format" className="flex items-center gap-4">
            <span className="font-semibold">Format</span>
            {(['PDF', 'PNG'] as const).map((f) => (
              <label key={f} className="flex items-center gap-1.5 cursor-pointer select-none">
                <input type="radio" name="share-format" value={f} checked={format === f} onChange={() => setFormat(f)} />
                {f === 'PDF' ? 'PDF' : 'Image (PNG)'}
              </label>
            ))}
          </div>
          {children}
        </fieldset>

        {busy && (
          <p role="status" className="text-slate-500 dark:text-slate-400">
            Creating the file…
          </p>
        )}

        {status.kind === 'saved' && (
          <div
            role="status"
            data-testid="share-status"
            className="flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <span>{status.format === 'PNG' ? `Saved ${images(status.paths.length)}.` : 'Saved.'}</span>
            <Button
              variant="outline"
              size="xs"
              onClick={() => void revealInFolder(status.paths[0])}
              leftIcon={<FolderOpen className="h-3.5 w-3.5" />}
            >
              Show in folder
            </Button>
          </div>
        )}
        {(status.kind === 'shared' || status.kind === 'printed') && (
          <p
            role="status"
            data-testid="share-status"
            className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50"
          >
            {status.kind === 'printed'
              ? 'The print window was opened instead. No file was saved by the app.'
              : `Share window opened with ${status.format === 'PNG' ? images(status.count) : 'the PDF'}.`}
          </p>
        )}
        {conflict && (
          <div
            role="alert"
            data-testid="share-conflict"
            className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <span className="break-words">{conflict.message}</span>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="xs" onClick={() => setStatus({ kind: 'idle' })}>
                Keep existing files
              </Button>
              <Button variant="danger" size="xs" onClick={() => void save(conflict.format, { dest: conflict.dest })}>
                Replace
              </Button>
            </div>
          </div>
        )}
        {status.kind === 'error' && (
          <p role="alert" className="break-words text-rose-600 dark:text-rose-400">
            {status.message}
          </p>
        )}
      </div>
    </Modal>
  );
};

export default SharePdfDialog;
