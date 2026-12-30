import React, { useEffect, useMemo, useState } from 'react';
import { usePreview } from '@/hooks/usePreview';
import { api, errorMessage } from '@/api';
import { todayLocal } from '@/lib/dates';
import type { AdjustmentReason, StockAdjustmentPayload, StockAdjustmentPreview, StockAdjustmentResult } from '@/types';
import { Button } from '../ui/Button';
import { NumericInput } from '../ui/NumericInput';
import { Select } from '../ui/Select';
import { CurrencyDisplay } from '../common/CurrencyDisplay';
import { ItemSearchTypeahead } from './ItemSearchTypeahead';
import { UndoWriteoffHint } from './UndoWriteoffHint';
import { TextInput } from '../ui/TextInput';
import { validationField } from './formUtils';
import { useFieldErrors } from '@/hooks/useFieldErrors';

export interface AdjustmentItem {
  itemId: number;
  name: string;
  currentStock: number;
  baseUnit: string;
}

export const ADJUSTMENT_REASONS: { value: AdjustmentReason; label: string }[] = [
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'COUNT_CORRECTION', label: 'Count correction' },
  { value: 'THEFT_LOST', label: 'Theft / lost' },
  { value: 'UNRECORDED_STOCK', label: 'Unrecorded stock (no purchase)' },
];

/**
 * DD-92 (S3): the reasons offered for an Increase, found stock only. The backend enforces the rule
 * (`allows_increase`); this list only keeps the picker from offering a reason it would refuse.
 */
const INCREASE_REASONS: { value: AdjustmentReason; label: string }[] = [
  { value: 'UNRECORDED_STOCK', label: 'Unrecorded stock (no purchase)' },
  { value: 'COUNT_CORRECTION', label: 'Count correction (found)' },
];

type AdjustmentField = 'item' | 'quantity' | 'date';

const BACKEND_FIELDS: Record<string, AdjustmentField> = {
  item_id: 'item',
  quantity: 'quantity',
  adjustment_date: 'date',
};

export interface StockAdjustmentFormProps {
  /** Pre-selected item (e.g. from Inventory). When omitted the user searches for one. */
  item?: AdjustmentItem | null;
  onAdjusted?: (result: StockAdjustmentResult) => void;
  onCancel?: () => void;
}

export const StockAdjustmentForm: React.FC<StockAdjustmentFormProps> = ({ item: initial = null, onAdjusted, onCancel }) => {
  const [item, setItem] = useState<AdjustmentItem | null>(initial);
  const [date, setDate] = useState(todayLocal());
  const [direction, setDirection] = useState<'DECREASE' | 'INCREASE'>('DECREASE');
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState<AdjustmentReason>('DAMAGED');
  /** Typed unit cost; null = not typed, the backend uses the latest lot cost. */
  const [typedCost, setTypedCost] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = useFieldErrors<AdjustmentField>({
    item: item ? null : 'Select an item first',
    quantity: quantity > 0 ? null : 'Enter a quantity greater than 0',
    date: date ? null : 'Adjustment date is required',
  });
  const [result, setResult] = useState<StockAdjustmentResult | null>(null);
  const [addedValue, setAddedValue] = useState<number | null>(null);

  useEffect(() => {
    setItem(initial);
    fields.reset();
  }, [initial?.itemId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setTypedCost(null);
  }, [item?.itemId]);

  const increase = direction === 'INCREASE';
  const delta = increase ? quantity : -quantity;

  // DD-56: the default unit cost, the stock value added / the FIFO write-off and every refusal
  // (more than the stock, no cost for an item without lots ...) come from `preview_stock_adjustment`.
  const payload = useMemo<StockAdjustmentPayload | null>(
    () =>
      item && quantity > 0 && date
        ? {
            adjustmentDate: date,
            itemId: item.itemId,
            quantity: delta,
            reason,
            // S4: a typed 0 is a real cost (free stock); only "not typed" lets the backend pick the default.
            unitCost: increase && typedCost !== null ? typedCost : null,
            notes: notes.trim() || null,
          }
        : null,
    [item, quantity, date, delta, reason, increase, typedCost, notes]
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const preview = usePreview<StockAdjustmentPayload, StockAdjustmentPreview>({
    input: payload,
    fetcher: (p) => api.previewStockAdjustment(p),
    refreshKey,
  });
  const view = preview.data;

  const submit = async () => {
    if (!fields.submit() || !payload) return;
    if (preview.isLoading) return;
    if (preview.errors.length > 0) return fields.setFormError(preview.errors[0].message);
    setBusy(true);
    try {
      const res = await api.createStockAdjustment(payload);
      setAddedValue(increase ? view?.valueChange ?? null : null);
      setResult(res);
      onAdjusted?.(res);
    } catch (e) {
      const field = BACKEND_FIELDS[validationField(e) ?? ''];
      if (field) fields.setServerError(field, errorMessage(e));
      else fields.setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setResult(null);
    setItem(initial);
    setQuantity(1);
    setNotes('');
    fields.reset();
  };

  if (result) {
    return (
      <div className="flex flex-col gap-3" data-testid="adjustment-result">
        <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          Adjustment #{result.adjustmentId} recorded.
        </p>
        {addedValue !== null ? (
          <p className="text-sm">
            Stock value added: <CurrencyDisplay amount={addedValue} colored />
          </p>
        ) : (
          <p className="text-sm">
            Write-off value: <CurrencyDisplay amount={result.lossValue} colored />
          </p>
        )}
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={reset}>
            Adjust another
          </Button>
          {onCancel && (
            <Button size="sm" onClick={onCancel}>
              Close
            </Button>
          )}
        </div>
      </div>
    );
  }

  const itemError = fields.error('item');

  return (
    <div ref={fields.formRef} className="flex flex-col gap-3">
      {item ? (
        <div className="flex items-center justify-between p-2.5 rounded-md bg-slate-50 dark:bg-slate-800 text-sm">
          <div>
            <div className="font-semibold">{item.name}</div>
            <div className="text-xs text-slate-500">
              Current stock: {view?.previousStock ?? item.currentStock} {item.baseUnit}
              {view != null && view.newStock !== view.previousStock && ` -> ${view.newStock}`}
            </div>
          </div>
          {!initial && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                fields.changed('item');
                setItem(null);
              }}
            >
              Change
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Item (name or barcode) *</span>
          <ItemSearchTypeahead
            autoFocus
            physicalOnly
            placeholder="Search item to adjust..."
            errorId={itemError ? 'adj-item-error' : undefined}
            onSelectItem={(r) => {
              fields.changed('item');
              setItem({ itemId: r.itemId, name: r.name, currentStock: r.currentStock, baseUnit: r.baseUnit });
            }}
          />
          {itemError && (
            <p id="adj-item-error" role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {itemError}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <TextInput
          id="adj-date"
          label="Adjustment Date"
          type="date"
          value={date}
          max={todayLocal()}
          onChange={(e) => {
            fields.changed('date');
            setDate(e.target.value);
          }}
          onBlur={fields.onBlur('date')}
          error={fields.error('date')}
        />
        <Select
          label="Direction"
          value={direction}
          onChange={(v) => {
            fields.changed();
            const next = v === 'INCREASE' ? 'INCREASE' : 'DECREASE';
            setDirection(next);
            if (next === 'DECREASE' && reason === 'UNRECORDED_STOCK') setReason('COUNT_CORRECTION');
            if (next === 'INCREASE' && !INCREASE_REASONS.some((r) => r.value === reason)) setReason('UNRECORDED_STOCK');
          }}
          options={[
            { value: 'DECREASE', label: 'Decrease (write-off)' },
            { value: 'INCREASE', label: 'Increase (add stock)' },
          ]}
        />
        <NumericInput
          label={`Quantity${item ? ` (${item.baseUnit})` : ''} *`}
          value={quantity}
          onChange={(v) => {
            if (v !== quantity) fields.changed('quantity');
            setQuantity(v);
          }}
          onBlur={fields.onBlur('quantity')}
          error={fields.error('quantity')}
          min={0}
          precision={3}
        />
        <Select
          label="Reason"
          value={reason}
          onChange={(v) => {
            fields.changed();
            setReason(v as AdjustmentReason);
            if (v === 'UNRECORDED_STOCK') setDirection('INCREASE');
          }}
          options={increase ? INCREASE_REASONS : ADJUSTMENT_REASONS.filter((r) => r.value !== 'UNRECORDED_STOCK')}
        />
      </div>

      {increase && item && (
        <UndoWriteoffHint
          writeoffs={view?.undoableWriteoffs}
          baseUnit={item.baseUnit}
          onUndone={() => {
            fields.changed();
            setRefreshKey((k) => k + 1);
          }}
        />
      )}

      {increase && (
        <div>
          <NumericInput
            label="Unit Cost (₹)"
            value={typedCost ?? view?.unitCost ?? 0}
            onChange={(v) => {
              // NumericInput repeats the shown value on blur.
              if (v !== (typedCost ?? view?.unitCost ?? 0)) fields.changed();
              setTypedCost(v);
            }}
            min={0}
          />
          <p data-testid="valuation-effect" className="text-[11px] text-slate-500 mt-1">
            Adds <CurrencyDisplay amount={view?.valueChange ?? 0} /> to stock value
          </p>
        </div>
      )}
      {preview.errors.length > 0 && (
        <p role="alert" data-testid="adjustment-preview-error" className="text-xs text-rose-600 dark:text-rose-400 font-medium">
          {preview.errors[0].message}
        </p>
      )}
      {!increase && view != null && preview.errors.length === 0 && (
        <p data-testid="writeoff-effect" className="text-[11px] text-slate-500">
          Write-off value: <CurrencyDisplay amount={view.lossValue} />
        </p>
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor="adj-notes" className="text-xs font-medium text-slate-700 dark:text-slate-300">
          Notes
        </label>
        <input
          id="adj-notes"
          type="text"
          value={notes}
          onChange={(e) => {
            fields.changed();
            setNotes(e.target.value);
          }}
          className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm px-3 py-1.5"
        />
      </div>

      {fields.formError && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium">
          {fields.formError}
        </p>
      )}

      <div className="flex justify-end gap-2" data-form-actions>
        {onCancel && (
          <Button variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button size="sm" onClick={submit} isLoading={busy}>
          Apply Adjustment
        </Button>
      </div>
    </div>
  );
};

export default StockAdjustmentForm;
