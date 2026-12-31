import React, {
  useState,
  useRef,
  useEffect,
  useImperativeHandle,
  forwardRef,
} from 'react';
import { Plus } from 'lucide-react';
import { NEW_BUNDLE, NEW_BUNDLE_LABEL } from '@/lib/bundleSentinel';
import { cn } from '@/lib/utils';
import type {
  LotDraw,
  LotPick,
  ItemBundleSearchResult,
  PriorLine,
  SavedBundle,
  ItemSearchResult,
} from '@/types';
import type { BundleInput } from '@/types/store';
import { api } from '@/api';
import { usePreview } from '@/hooks/usePreview';
import { useLineAmount } from '@/hooks/useLineAmount';
import { hotkeyBadge, useEscapeLayer, useHotkeyAction } from '@/hooks/useHotkeys';
import { Button } from '../ui/Button';
import { CurrencyDisplay } from '../common/CurrencyDisplay';
import { ItemSearchTypeahead } from './ItemSearchTypeahead';
import { ItemQuickCreateModal } from './ItemQuickCreateModal';
import { LotPicker, type LotPickerHandle } from './LotPicker';
import { ServiceDrawLine } from './ServiceDrawLine';
import { checkPicks, fmtQty } from '@/lib/lotPicks';
import { cleanNumberText } from '@/lib/numberText';

export interface BillingLineEntry {
  item: ItemSearchResult;
  quantity: number;
  /** `null` = base unit. */
  bundle: BundleInput | null;
  rate: number;
  /** FR-63: lots to use first, in order; empty = oldest first. */
  lotPicks: LotPick[];
}

export interface RapidBillingRowProps {
  /** Commit a line. Return `false` to report a rejection (the row stays filled). */
  onAddLine?: (entry: BillingLineEntry) => boolean | void;
  /** Enter on an empty search box. */
  onCompleteBill?: () => void;
  /** Alt+B / Bundle button. The selected item (if any) is passed so the modal can preselect it. */
  onOpenBundleModal?: (item: ItemSearchResult | null) => void;
  /** A bundle just created through the modal; it is added to the unit list and selected. */
  newBundle?: { bundle: SavedBundle; seq: number } | null;
  /** Earlier cart lines as `{ itemId, quantity }` in base units (row mapping of the cart, FR-31 / FR-37). */
  priorLines?: () => PriorLine[];
  autoFocus?: boolean;
  className?: string;
}

export interface RapidBillingRowHandle {
  focusSearch: () => void;
}

const BASE = 'base';

function toBundleInput(b: ItemBundleSearchResult, mrp: number | null): BundleInput {
  return {
    id: b.bundleId,
    bundleName: b.bundleName,
    unitsPerBundle: b.unitsPerBundle,
    salePrice: b.bundlePrice,
    mrp,
  };
}

function defaultRate(item: ItemSearchResult, bundle: ItemBundleSearchResult | null): number {
  if (!bundle) return item.defaultSalePrice;
  return bundle.defaultRate;
}

const inputClass =
  'w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm px-3 py-1.5 text-right tabular-nums font-mono focus:outline-none focus:ring-2 focus:ring-blue-500';

export const RapidBillingRow = forwardRef<RapidBillingRowHandle, RapidBillingRowProps>(
  (
    { onAddLine, onCompleteBill, onOpenBundleModal, newBundle, priorLines, autoFocus = false, className },
    ref
  ) => {
    const [item, setItem] = useState<ItemSearchResult | null>(null);
    const [bundles, setBundles] = useState<ItemBundleSearchResult[]>([]);
    const [bundleMrp, setBundleMrp] = useState<Record<number, number | null>>({});
    const [qty, setQty] = useState('1');
    const [unit, setUnit] = useState<string>(BASE);
    /** FR-47 / DD-82: the Rate and Total boxes (input arithmetic, DD-56 amendment). */
    const amount = useLineAmount(parseFloat(qty));
    const [error, setError] = useState<string | null>(null);
    /** FR-63: the lots picked for this line. Kept when the quantity or unit changes. */
    const [picks, setPicks] = useState<LotPick[]>([]);
    const lotsRef = useRef<LotPickerHandle>(null);

    const searchRef = useRef<HTMLInputElement | null>(null);
    const qtyRef = useRef<HTMLInputElement>(null);
    const unitRef = useRef<HTMLSelectElement>(null);
    const rateRef = useRef<HTMLInputElement>(null);
    const totalRef = useRef<HTMLInputElement>(null);
    const handledBundleSeq = useRef<number | null>(null);

    useImperativeHandle(ref, () => ({ focusSearch: () => searchRef.current?.focus() }));

    const selectedBundle =
      unit === BASE ? null : bundles.find((b) => String(b.bundleId) === unit) ?? null;

    const mrpShown = item
      ? selectedBundle
        ? bundleMrp[selectedBundle.bundleId] ?? null
        : item.mrp
      : null;

    // FR-31 / FR-63: the open lots' purchase prices and what this quantity takes from each (backend dry run).
    const typedQty = parseFloat(qty);
    const drawQty = Number.isFinite(typedQty) && typedQty >= 0 ? typedQty * (selectedBundle?.unitsPerBundle ?? 1) : 0;
    const prior = item ? priorLines?.() ?? [] : [];
    const lotDraw = usePreview<{ itemId: number; quantity: number; prior: PriorLine[]; picks: LotPick[] }, LotDraw>({
      input: item ? { itemId: item.itemId, quantity: drawQty, prior, picks } : null,
      fetcher: async (i) => api.previewLotDraw(i.itemId, i.quantity, i.prior, i.picks),
    });
    const isService = item?.itemType === 'SERVICE';
    const draw = lotDraw.data && lotDraw.data.lots.length > 0 ? lotDraw.data : null;
    const serviceDraw = isService && lotDraw.data && (lotDraw.data.components?.length ?? 0) > 0 ? lotDraw.data : null;

    // Focus Qty whenever a new item is selected.
    useEffect(() => {
      if (item) {
        qtyRef.current?.focus();
        qtyRef.current?.select();
      }
    }, [item]);

    useEffect(() => {
      if (autoFocus) searchRef.current?.focus();
    }, [autoFocus]);

    const clearEntry = (focusSearch = true) => {
      setItem(null);
      setPicks([]);
      setBundles([]);
      setQty('1');
      setUnit(BASE);
      amount.reset();
      setError(null);
      if (focusSearch) searchRef.current?.focus();
    };

    // Esc first backs out of a half-entered line; with nothing pending it falls through to the page.
    useEscapeLayer(() => clearEntry(), item !== null);

    // A bundle created from the modal is auto-selected for the current item.
    useEffect(() => {
      if (!newBundle || handledBundleSeq.current === newBundle.seq) return;
      handledBundleSeq.current = newBundle.seq;
      if (!item || newBundle.bundle.itemId !== item.itemId) return;
      const b = newBundle.bundle;
      const row: ItemBundleSearchResult = {
        bundleId: b.id,
        bundleName: b.bundleName,
        unitsPerBundle: b.unitsPerBundle,
        bundlePrice: b.defaultBundlePrice,
        defaultRate: b.defaultRate,
        barcode: b.barcode,
      };
      setBundles((prev) => (prev.some((x) => x.bundleId === b.id) ? prev : [...prev, row]));
      setBundleMrp((prev) => ({ ...prev, [b.id]: b.mrp }));
      setUnit(String(b.id));
      amount.setPrice(defaultRate(item, row));
      setError(null);
      // After the modal's own focus restore has run.
      setTimeout(() => unitRef.current?.focus(), 0);
    }, [newBundle, item]);

    useHotkeyAction('newBundle', () => onOpenBundleModal?.(item), {
      scope: 'page',
      enabled: !!onOpenBundleModal,
    });

    useHotkeyAction('pickLots', () => lotsRef.current?.focus(), { scope: 'page', enabled: draw !== null });

    // Alt+N / "+ Create" / Enter on no match: quick-create an item with opening stock (FR-24).
    const [quickName, setQuickName] = useState<string | null>(null);
    useHotkeyAction('newItem', () => setQuickName(searchRef.current?.value.trim() ?? ''), { scope: 'page' });

    const chooseUnit = (next: string, list: ItemBundleSearchResult[] = bundles) => {
      if (!item) return;
      if (next === NEW_BUNDLE) {
        // The unit stays as it was; the modal's Cancel leaves it there (FR-29).
        onOpenBundleModal?.(item);
        return;
      }
      setUnit(next);
      const b = next === BASE ? null : list.find((x) => String(x.bundleId) === next) ?? null;
      amount.setPrice(defaultRate(item, b));
      setError(null);
    };

    const handleSelectItem = (it: ItemSearchResult, matchedBundleId: number | null) => {
      setItem(it);
      setPicks([]);
      setBundles(it.bundles);
      setBundleMrp({});
      setQty('1');
      setError(null);
      const matched = matchedBundleId != null ? it.bundles.find((b) => b.bundleId === matchedBundleId) : null;
      setUnit(matched ? String(matched.bundleId) : BASE);
      amount.setPrice(defaultRate(it, matched ?? null));
    };

    const parsedQty = parseFloat(qty);

    const commit = () => {
      if (!item) {
        searchRef.current?.focus();
        return;
      }
      // A typed total gives its rate at full precision, so the saved round2(qty × rate) is that total.
      const res = amount.resolve();
      if (!res.ok) {
        setError(res.message);
        (res.field === 'qty' ? qtyRef : res.field === 'price' ? rateRef : totalRef).current?.focus();
        return;
      }
      // The simple limits at once; the preview's verdict when it is about these picks.
      // The picker shows the message.
      const badPicks =
        picks.length > 0 &&
        (checkPicks(picks, draw?.lots ?? [], drawQty, item.baseUnit) ?? (lotDraw.isLoading ? null : draw?.pickError)) != null;
      if (badPicks) {
        lotsRef.current?.focus();
        return;
      }
      const ok = onAddLine?.({
        item,
        quantity: parsedQty,
        bundle: selectedBundle ? toBundleInput(selectedBundle, bundleMrp[selectedBundle.bundleId] ?? null) : null,
        rate: res.rate,
        lotPicks: picks,
      });
      if (ok === false) {
        setError(`Cannot add "${item.name}": invalid quantity or rate`);
        return;
      }
      clearEntry(true);
    };

    const onQtyKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
          setError('Enter a quantity greater than 0');
          return;
        }
        unitRef.current?.focus();
      }
    };

    const options = [BASE, ...bundles.map((b) => String(b.bundleId))];
    const onUnitKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = options.indexOf(unit);
        const n = e.key === 'ArrowDown' ? Math.min(i + 1, options.length - 1) : Math.max(i - 1, 0);
        chooseUnit(options[n]);
      } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        rateRef.current?.focus();
        rateRef.current?.select();
      }
    };

    // FR-47: Enter in Rate moves to Total; Enter in Total adds the line.
    const onRateKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        totalRef.current?.focus();
        totalRef.current?.select();
      }
    };

    const onTotalKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        commit();
      }
    };

    return (
      <div
        className={cn(
          'flex flex-col gap-1.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs',
          className
        )}
      >
        <div className="flex flex-wrap md:flex-nowrap items-center gap-2">
          <div className="flex-1 min-w-[200px]">
            <ItemSearchTypeahead
              inputRef={searchRef}
              autoFocus={autoFocus}
              onSelectItem={() => undefined}
              onSelect={(it, info) => handleSelectItem(it, info.matchedBundleId)}
              selectedLabel={item?.name ?? null}
              onQueryChange={(q) => {
                // FR-48: once the text is not the picked name any more, nothing is picked.
                if (item && q !== item.name) clearEntry(false);
              }}
              onLabelEnter={() => {
                qtyRef.current?.focus();
                qtyRef.current?.select();
              }}
              onEmptyEnter={onCompleteBill}
              onCreate={(q) => setQuickName(q)}
            />
          </div>

          <div className="w-24">
            <input
              ref={qtyRef}
              data-testid="quantity-input"
              aria-label="Quantity"
              type="text"
              inputMode="decimal"
              placeholder="Qty"
              disabled={!item}
              value={qty}
              onChange={(e) => {
                const text = cleanNumberText(e.target.value, false);
                if (text !== null) {
                  amount.freeze(); // before the new qty: keeps a rate derived from a typed total
                  setQty(text);
                  setError(null);
                }
              }}
              onKeyDown={onQtyKeyDown}
              className={inputClass}
            />
          </div>

          <div className="w-40">
            <select
              ref={unitRef}
              data-testid="bundle-select"
              aria-label="Unit"
              disabled={!item}
              value={unit}
              onChange={(e) => chooseUnit(e.target.value)}
              onKeyDown={onUnitKeyDown}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm px-2.5 py-1.5 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value={BASE}>Base ({item?.baseUnit ?? 'PCS'})</option>
              {bundles.map((b) => (
                <option key={b.bundleId} value={String(b.bundleId)}>
                  {b.bundleName}
                </option>
              ))}
              {item && !isService && onOpenBundleModal && <option value={NEW_BUNDLE}>{NEW_BUNDLE_LABEL}</option>}
            </select>
          </div>

          <div className="w-28">
            <input
              ref={rateRef}
              data-testid="rate-input"
              aria-label="Rate"
              type="text"
              inputMode="decimal"
              placeholder="Rate"
              disabled={!item}
              title={amount.fromTotal ? 'Set from the item total' : undefined}
              value={amount.priceText}
              onChange={(e) => {
                const text = cleanNumberText(e.target.value, false);
                if (text !== null) {
                  amount.editPrice(text);
                  setError(null);
                }
              }}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={onRateKeyDown}
              className={cn(inputClass, amount.fromTotal && 'border-amber-500 dark:border-amber-600')}
            />
          </div>

          <div className="w-32">
            <input
              ref={totalRef}
              data-testid="total-input"
              aria-label="Total"
              type="text"
              inputMode="decimal"
              placeholder="Total"
              title="Item total. Type a different total to change this line's rate."
              disabled={!item}
              value={amount.totalText}
              onChange={(e) => {
                if (amount.editTotal(e.target.value)) setError(null);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={onTotalKeyDown}
              className={inputClass}
            />
          </div>

          <Button
            type="button"
            data-testid="add-item-btn"
            variant="primary"
            size="md"
            disabled={!item}
            onClick={commit}
            leftIcon={<Plus className="h-4 w-4" />}
            className="shrink-0"
          >
            Add
          </Button>
        </div>

        {item && (
          <div
            data-testid="stock-indicator"
            className="flex flex-col gap-1 text-xs font-mono text-slate-600 dark:text-slate-300 pl-1"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              {isService ? (
                <span data-testid="can-make">
                  Can make: {item.canMake != null ? fmtQty(item.canMake) : '—'} {item.baseUnit}
                </span>
              ) : (
                <span>
                  Available: {fmtQty(item.currentStock)} {item.baseUnit}
                </span>
              )}
              <span>|</span>
              {serviceDraw && (
                <>
                  <ServiceDrawLine draw={serviceDraw} />
                  <span>|</span>
                </>
              )}
              <span>
                MRP: {mrpShown != null ? <CurrencyDisplay amount={mrpShown} size="sm" /> : '—'}
              </span>
            </div>
            {/* FR-48: one row per lot, below the stock line. */}
            {draw && (
              <LotPicker
                ref={lotsRef}
                lots={draw.lots}
                picks={picks}
                onChange={(next) => {
                  setPicks(next);
                  setError(null);
                }}
                needed={drawQty}
                baseUnit={item.baseUnit}
                drawCost={draw.drawCost}
                shortfall={draw.shortfall}
                pickError={draw.pickError}
                hotkey={hotkeyBadge('pickLots')}
                onLeave={(how) => {
                  const next = how === 'enter' ? rateRef.current : qtyRef.current;
                  next?.focus();
                  next?.select();
                }}
              />
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            data-testid="stock-error"
            className="text-xs font-medium text-rose-600 dark:text-rose-400 pl-1"
          >
            {error}
          </div>
        )}

        <ItemQuickCreateModal
          isOpen={quickName !== null}
          initialName={quickName ?? ''}
          withStock
          onClose={() => {
            setQuickName(null);
            setTimeout(() => searchRef.current?.focus(), 0);
          }}
          onCreated={(it) => {
            setQuickName(null);
            handleSelectItem(it, null);
            // After the modal's own focus restore has run.
            setTimeout(() => {
              qtyRef.current?.focus();
              qtyRef.current?.select();
            }, 0);
          }}
        />
      </div>
    );
  }
);

RapidBillingRow.displayName = 'RapidBillingRow';
export default RapidBillingRow;
