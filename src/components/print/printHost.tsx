/**
 * The `#print-root` host shared by bill printing and the PDF / image exports: one view mounted at a
 * time, settled over two frames, then torn down.
 */
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { useAppStore } from '@/store/useAppStore';
import type { PrintShop } from './BillPrintDocument';

const PRINT_ROOT_ID = 'print-root';
/** If the webview never fires `afterprint`, clean up anyway. */
export const PRINT_CLEANUP_TIMEOUT_MS = 60_000;

export interface PrintHost {
  el: HTMLDivElement;
  /** Renders synchronously into the host. */
  render: (node: ReactNode) => void;
  nextFrame: () => Promise<void>;
  /** Two frames, so layout settles. */
  settle: () => Promise<void>;
  /** True once the host was torn down. */
  isDone: () => boolean;
  /** While held (a file is being written from this view), nothing else may replace it. */
  hold: () => void;
  cleanup: () => void;
  /** `window.print()`, removing the host on `afterprint` (timeout as a fallback). */
  print: () => void;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

let active: { cleanup: () => void; held: boolean } | null = null;

/** Tears down any print view that is still mounted. */
export function cleanupPrintRoot(): void {
  active?.cleanup();
}

/** Mounts an empty `#print-root` on `body`, replacing the previous one. Throws while that one is held. */
export function mountPrintHost(): PrintHost {
  if (active?.held) throw new Error('A file is still being created. Try again in a moment.');
  cleanupPrintRoot();
  const el = document.createElement('div');
  el.id = PRINT_ROOT_ID;
  document.body.appendChild(el);
  const root: Root = createRoot(el);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    window.removeEventListener('afterprint', cleanup);
    if (timer) clearTimeout(timer);
    root.unmount();
    el.remove();
    if (active === entry) active = null;
  };
  const entry = { cleanup, held: false };
  active = entry;
  return {
    el,
    render: (node) => flushSync(() => root.render(node)),
    nextFrame,
    settle: async () => {
      await nextFrame();
      await nextFrame();
    },
    isDone: () => done,
    hold: () => {
      entry.held = true;
    },
    cleanup,
    print: () => {
      window.addEventListener('afterprint', cleanup);
      timer = setTimeout(cleanup, PRINT_CLEANUP_TIMEOUT_MS);
      window.print();
    },
  };
}

/** The Shop Profile from the store, loaded on demand. */
export async function loadPrintShop(): Promise<PrintShop> {
  const store = useAppStore.getState();
  if (!store.shopLoaded) await store.loadShopSettings();
  return useAppStore.getState().shopProfile;
}
