/**
 * The share dialog for a stock list: optional columns and a typed "Required" quantity per item.
 * Keep it mounted while the selection lasts, so the choices survive closing the dialog.
 */
import React, { useState } from 'react';
import { exportFileName } from '@/api/sharePdf';
import { ItemListDocument, type ItemListFields } from '@/components/print/ItemListDocument';
import { loadPrintShop } from '@/components/print/printHost';
import { TextInput } from '@/components/ui/TextInput';
import { todayLocal } from '@/lib/dates';
import { isService } from '@/lib/itemKind';
import type { ItemSearchResult } from '@/types';
import { parseOptional } from './formUtils';
import { SharePdfDialog } from './SharePdfDialog';
import { cleanNumberText } from '@/lib/numberText';

const FIELD_LABELS: [keyof ItemListFields, string][] = [
  ['salePrice', 'Sale price'],
  ['mrp', 'MRP'],
  ['category', 'Category'],
  ['status', 'Stock status'],
  ['lowStockLevel', 'Low stock level'],
];

/** Prices stay off until asked for, so a supplier does not get them by accident. */
const DEFAULT_FIELDS: ItemListFields = {
  salePrice: false,
  mrp: false,
  category: false,
  status: true,
  lowStockLevel: false,
};

const isValid = (n: number | null): boolean => n === null || (Number.isFinite(n) && n >= 0);

export interface ItemSharePdfDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** The selected items, any order. */
  items: ItemSearchResult[];
  /** The low stock filter was on when the selection was finished. */
  lowStock: boolean;
}

export const ItemSharePdfDialog: React.FC<ItemSharePdfDialogProps> = ({ isOpen, onClose, items, lowStock }) => {
  const [fields, setFields] = useState<ItemListFields>(DEFAULT_FIELDS);
  /** Null until the user touches the toggle: then the default follows the low stock filter. */
  const [requiredChoice, setRequiredChoice] = useState<boolean | null>(null);
  const [typed, setTyped] = useState<Map<number, string>>(() => new Map());

  if (!isOpen) return null;

  const rows = [...items].sort((a, b) => a.name.localeCompare(b.name));
  const title = lowStock && rows.every((i) => i.isLowStock) ? 'Low stock list' : 'Stock list';
  const withRequired = requiredChoice ?? lowStock;
  const quantities = new Map<number, number | null>(
    rows.filter((i) => !isService(i)).map((i) => [i.itemId, parseOptional(typed.get(i.itemId) ?? '')]),
  );
  const invalid = withRequired && !Array.from(quantities.values()).every(isValid);

  const buildDocument = async () => (
    <ItemListDocument
      shop={await loadPrintShop()}
      title={title}
      date={todayLocal()}
      rows={rows}
      fields={fields}
      required={withRequired ? quantities : null}
    />
  );

  return (
    <SharePdfDialog
      isOpen
      onClose={onClose}
      title={`Share ${title.toLowerCase()}`}
      description={`${rows.length} item${rows.length === 1 ? '' : 's'}. Name, quantity and unit are always included.`}
      buildDocument={buildDocument}
      fileName={exportFileName(title)}
      shareTitle={title}
      disabled={invalid}
    >
      <div role="group" aria-label="Also include" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="font-semibold">Also include</span>
        {FIELD_LABELS.map(([key, label]) => (
          <label key={key} className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={fields[key]}
              onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.checked }))}
              className="rounded"
            />
            {label}
          </label>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <label className="flex items-center gap-1.5 font-semibold cursor-pointer select-none">
          <input
            type="checkbox"
            checked={withRequired}
            onChange={(e) => setRequiredChoice(e.target.checked)}
            className="rounded"
          />
          Add required quantity
        </label>
        {withRequired && (
          <ul
            data-testid="required-list"
            className="max-h-56 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800"
          >
            {rows.map((item) => {
              const n = quantities.get(item.itemId) ?? null;
              return (
                <li key={item.itemId} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  {isService(item) ? (
                    <span className="text-slate-400">Service: no quantity</span>
                  ) : (
                    <>
                      <div className="w-32 shrink-0">
                        <TextInput
                          aria-label={`Required quantity for ${item.name}`}
                          inputMode="decimal"
                          autoComplete="off"
                          value={typed.get(item.itemId) ?? ''}
                          onChange={(e) => {
                            const value = cleanNumberText(e.target.value, true, typed.get(item.itemId) ?? '');
                            if (value === null) return;
                            setTyped((prev) => new Map(prev).set(item.itemId, value));
                          }}
                          error={isValid(n) ? undefined : 'Enter 0 or more'}
                          className="text-right text-xs py-1"
                        />
                      </div>
                      <span className="w-12 shrink-0 truncate text-slate-500">{item.baseUnit}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SharePdfDialog>
  );
};

export default ItemSharePdfDialog;
