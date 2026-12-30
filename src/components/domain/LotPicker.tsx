import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { checkPicks, fmtQty, freeOf, setPickQuantity, togglePick } from '@/lib/lotPicks';
import type { LotDrawLot, LotPick, LotSource } from '@/types';
import { useEscapeLayer } from '@/hooks/useHotkeys';
import { CurrencyDisplay } from '../common/CurrencyDisplay';
import { NumberBox } from '../ui/NumberBox';

export interface LotPickerProps {
  /** Open lots oldest first, with what the line takes from each (backend preview). */
  lots: LotDrawLot[];
  picks: LotPick[];
  onChange: (picks: LotPick[]) => void;
  /** The line quantity in base units. */
  needed: number;
  baseUnit: string;
  drawCost?: number;
  shortfall?: number;
  /** The backend's reason the picks cannot be used. */
  pickError?: string | null;
  /** What applies while nothing is picked. */
  autoLabel?: string;
  /** Enter leaves the list towards the next field, Esc back to where the user came from. */
  onLeave?: (how: 'enter' | 'escape') => void;
  /** Shown next to the title, e.g. `Alt+L`. */
  hotkey?: string;
  className?: string;
}

export interface LotPickerHandle {
  focus: () => void;
}

const MAX_ROWS = 5;
const fmtMoney = (n: number) => `₹${n.toFixed(2)}`;

const SOURCE_TAG: Partial<Record<LotSource, string>> = {
  OPENING: 'opening',
  ADJUSTMENT: 'unrecorded',
  RETURN: 'return',
};

const shortDate = (d?: string) => {
  const [y, m, day] = (d ?? '').split('-').map(Number);
  return y && m && day ? new Date(y, m - 1, day).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '';
};

/**
 * FR-31 / FR-63: the open lots of an item with their purchase prices. Without a pick the oldest are
 * used. Clicking lots makes them the 1st, 2nd ... choice; a typed quantity takes exactly that many.
 * The split itself always comes from the backend preview.
 */
export const LotPicker = forwardRef<LotPickerHandle, LotPickerProps>(
  (
    {
      lots, picks, onChange, needed, baseUnit, drawCost = 0, shortfall = 0, pickError = null,
      autoLabel = 'oldest first', onLeave, hotkey, className,
    },
    ref
  ) => {
    const listRef = useRef<HTMLUListElement>(null);
    const [expanded, setExpanded] = useState(false);
    const [focused, setFocused] = useState(false);
    /** A digit typed on a row opens its quantity box; focus follows once the box exists. */
    const [focusBox, setFocusBox] = useState<number | null>(null);

    // A picked or used lot is never hidden behind "+N more".
    const lastNeeded = lots.reduce(
      (last, l, i) => (l.drawQuantity > 0 || picks.some((p) => p.purchaseItemId === l.purchaseItemId) ? i : last),
      -1
    );
    const count = expanded ? lots.length : Math.max(MAX_ROWS, lastNeeded + 1);
    const shown = lots.slice(0, count);
    const hidden = lots.slice(count);

    const rows = () => Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-lot-toggle]') ?? []);
    useImperativeHandle(ref, () => ({ focus: () => rows()[0]?.focus() }));
    useEscapeLayer(() => onLeave?.('escape'), focused && onLeave !== undefined);

    useEffect(() => {
      if (focusBox === null) return;
      const box = listRef.current?.querySelector<HTMLInputElement>(`input[data-lot-qty="${focusBox}"]`);
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
      setFocusBox(null);
    }, [focusBox]);

    if (lots.length === 0) return null;

    const error = checkPicks(picks, lots, needed, baseUnit) ?? pickError;
    const used = lots.some((l) => l.drawQuantity > 0);

    const onKeyDown = (e: React.KeyboardEvent, lot: LotDrawLot, index: number) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const list = rows();
        list[Math.min(Math.max(index + (e.key === 'ArrowDown' ? 1 : -1), 0), list.length - 1)]?.focus();
      } else if (e.key === 'Enter') {
        // Enter moves on; Space picks.
        if (!onLeave) return;
        e.preventDefault();
        if (!e.repeat) onLeave('enter');
      } else if (/^[0-9]$/.test(e.key) && (e.target as HTMLElement).tagName === 'BUTTON') {
        e.preventDefault();
        onChange(setPickQuantity(picks, lot.purchaseItemId, Number(e.key)));
        setFocusBox(lot.purchaseItemId);
      }
    };

    return (
      <div
        data-testid="lot-picker"
        className={cn('flex flex-col gap-0.5 text-xs font-mono', className)}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        <div className="flex flex-wrap items-center gap-x-3 font-sans text-slate-500 dark:text-slate-400">
          <span className="font-semibold">
            Purchase price per lot{' '}
            <span data-testid="lot-mode" className="font-normal">
              ({picks.length === 0 ? autoLabel : 'your choice first, then oldest'})
            </span>
          </span>
          {picks.length > 0 ? (
            <button
              type="button"
              data-testid="lot-clear"
              onClick={() => onChange([])}
              className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Clear choice
            </button>
          ) : (
            lots.length > 1 && <span>Click a lot to use it first{hotkey ? ` (${hotkey})` : ''}</span>
          )}
        </div>
        <ul ref={listRef} className="flex flex-col gap-0.5">
          {shown.map((l, index) => {
            const drawn = l.drawQuantity > 0;
            const order = picks.findIndex((p) => p.purchaseItemId === l.purchaseItemId);
            const picked = order >= 0;
            const tag = SOURCE_TAG[l.source];
            return (
              <li
                key={l.purchaseItemId}
                data-testid="lot-row"
                data-drawn={drawn ? 'true' : 'false'}
                data-picked={picked ? 'true' : 'false'}
                onKeyDown={(e) => onKeyDown(e, l, index)}
                className={cn(
                  'flex items-center gap-x-2 tabular-nums rounded px-1',
                  drawn && 'font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50',
                  picked && 'ring-1 ring-inset ring-blue-400 dark:ring-blue-600'
                )}
              >
                <button
                  type="button"
                  data-lot-toggle
                  aria-pressed={picked}
                  aria-label={`${picked ? `Choice ${order + 1}: ` : 'Use '}${l.transactionCode}, ${fmtMoney(l.unitCost)}, ${fmtQty(freeOf(l))} ${baseUnit} left`}
                  onClick={() => onChange(togglePick(picks, l.purchaseItemId))}
                  className="grid grid-cols-[1.25rem_8rem_5.5rem_5.5rem_8rem] items-center gap-x-2 py-0.5 text-left rounded cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <span
                    data-testid="lot-order"
                    aria-hidden
                    className={cn(
                      'inline-flex h-4 w-4 items-center justify-center rounded border text-[10px] leading-none',
                      picked ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-400 dark:border-slate-600'
                    )}
                  >
                    {picked ? order + 1 : ''}
                  </span>
                  <span className="truncate" title={l.transactionCode}>
                    {l.transactionCode}
                    {tag && <span className="ml-1 font-sans font-normal text-slate-500 dark:text-slate-400">({tag})</span>}
                  </span>
                  <span className="font-normal text-slate-500 dark:text-slate-400">{shortDate(l.transactionDate)}</span>
                  <span className="text-right">{fmtMoney(l.unitCost)}</span>
                  <span>
                    × {fmtQty(freeOf(l))} {baseUnit} left
                  </span>
                </button>
                {picked ? (
                  <label className="flex items-center gap-1">
                    uses
                    <NumberBox
                      data-lot-qty={l.purchaseItemId}
                      aria-label={`Units from ${l.transactionCode}`}
                      title="Leave empty to use as many as needed"
                      value={picks[order].quantity}
                      placeholder={fmtQty(l.drawQuantity)}
                      onChange={(v) => onChange(setPickQuantity(picks, l.purchaseItemId, v))}
                      className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-1.5 py-0.5 text-right focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </label>
                ) : (
                  <span data-testid="lot-uses">{drawn ? `uses ${fmtQty(l.drawQuantity)}` : ''}</span>
                )}
              </li>
            );
          })}
        </ul>
        {hidden.length > 0 && (
          <button
            type="button"
            data-testid="lot-more"
            onClick={() => setExpanded(true)}
            title={hidden.map((l) => `${l.transactionCode} ${fmtMoney(l.unitCost)} × ${fmtQty(freeOf(l))} ${baseUnit} left`).join(' · ')}
            className="self-start px-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            +{hidden.length} more
          </button>
        )}
        {error && (
          <span role="alert" data-testid="lot-error" className="px-1 font-sans font-medium text-rose-600 dark:text-rose-400">
            {error}
          </span>
        )}
        {(used || shortfall > 0) && (
          <span className="flex flex-wrap gap-x-2 px-1">
            {used && !error && (
              <span data-testid="lot-draw-cost" className="tabular-nums">
                → cost <CurrencyDisplay amount={drawCost} size="sm" /> for this qty
              </span>
            )}
            {shortfall > 0 && (
              <span data-testid="lot-shortfall" className="font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                short by {fmtQty(shortfall)}
              </span>
            )}
          </span>
        )}
      </div>
    );
  }
);

LotPicker.displayName = 'LotPicker';
export default LotPicker;
