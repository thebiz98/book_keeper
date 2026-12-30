import React, { useEffect, useRef, useState } from 'react';
import { api } from '@/api';
import { deletedNameClash, errorMessage } from '@/api/errors';
import type { DeleteMode, ItemSearchResult } from '@/types';
import { ItemDeleteDialog } from './ItemDeleteDialog';
import { Drawer } from '../ui/Drawer';
import { Button } from '../ui/Button';
import { FormActions } from '../ui/FormActions';
import { SetStockDialog } from './SetStockDialog';
import { TextInput } from '../ui/TextInput';
import { BundleTable } from './BundleTable';
import { LotInspector } from './LotInspector';
import { validationField } from './formUtils';
import { FIELD_MAP, validateItemForm, type ItemField } from './itemForm';
import { useFieldErrors } from '@/hooks/useFieldErrors';
import { ServiceComponentsEditor, toComponentInputs, type ComponentRow } from './ServiceComponentsEditor';

export interface ItemEditDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** null = create a new item. */
  item: ItemSearchResult | null;
  /** Called after a successful save or any bundle change. */
  onSaved: () => void;
  /** FR-45: after the item was deleted (the drawer has been closed). */
  onDeleted?: (name: string, mode: DeleteMode) => void;
  /** FR-45: after a deleted item was restored from the name-clash action; open it in edit. */
  onRestoredOpen?: (itemId: number) => void;
}

const numText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

/** Item master create / edit drawer. Stock is changed only through the Set stock dialog (DD-07, DD-40). */
export const ItemEditDrawer: React.FC<ItemEditDrawerProps> = ({
  isOpen,
  onClose,
  item,
  onSaved,
  onDeleted,
  onRestoredOpen,
}) => {
  const isEdit = item !== null;
  const itemId = item?.itemId;

  const [name, setName] = useState('');
  const [baseUnit, setBaseUnit] = useState('PCS');
  // L6 (DD-97): set when the backend refuses a unit change (the item has stock, lots or bills).
  const [unitLockReason, setUnitLockReason] = useState<string | null>(null);
  const [mrp, setMrp] = useState('');
  const [price, setPrice] = useState('');
  const [initialStock, setInitialStock] = useState('');
  const [initialCost, setInitialCost] = useState('');
  const [lowStock, setLowStock] = useState('5');
  // FR-36: Physical / Service choice (create only; fixed once the item exists).
  const [kind, setKind] = useState<'PHYSICAL' | 'SERVICE'>('PHYSICAL');
  const [serviceCost, setServiceCost] = useState('');
  const [components, setComponents] = useState<ComponentRow[]>([]);
  const isService = isEdit ? item.itemType === 'SERVICE' : kind === 'SERVICE';
  const check = validateItemForm(
    {
      name,
      baseUnit,
      mrp,
      price,
      lowStock,
      initialStock,
      initialCost,
      serviceCost,
      componentQtys: components.map((c) => c.qty),
    },
    isService ? 'service' : isEdit ? 'edit' : 'create'
  );
  const fields = useFieldErrors<ItemField>(isOpen ? check.errors : {});
  // Kept apart from the form message: it must survive edits.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const bundleModalOpen = useRef(false);
  const lotModalOpen = useRef(false);
  const [stockOpen, setStockOpen] = useState(false);
  const stockDialogOpen = useRef(false);
  stockDialogOpen.current = stockOpen;
  // FR-45: delete confirm and the "name belongs to a deleted item" restore action.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteDialogOpen = useRef(false);
  deleteDialogOpen.current = deleteOpen;
  const [clash, setClash] = useState<{ existingId: number } | null>(null);

  // Re-seed the form only when the drawer opens or a different item is chosen, so a bundle
  // refresh (new `item` object, same id) does not wipe unsaved edits.
  useEffect(() => {
    if (!isOpen) return;
    setName(item?.name ?? '');
    setBaseUnit(item?.baseUnit ?? 'PCS');
    setUnitLockReason(null);
    fields.reset();
    setLoadError(null);
    setMrp(numText(item?.mrp));
    setPrice(item ? String(item.defaultSalePrice) : '');
    setInitialStock('');
    setInitialCost('');
    setLowStock(item ? String(item.lowStockThreshold) : '5');
    setKind(item?.itemType === 'SERVICE' ? 'SERVICE' : 'PHYSICAL');
    setServiceCost(numText(item?.serviceCost));
    setComponents([]);
    setClash(null);
    setDeleteOpen(false);
    if (item?.itemType === 'SERVICE') {
      let live = true;
      api
        .getServiceComponents(item.itemId)
        .then((rows) => {
          if (live)
            setComponents(
              rows.map((r) => ({ itemId: r.componentItemId, name: r.name, baseUnit: r.baseUnit, qty: String(r.quantityPerUnit) }))
            );
        })
        .catch((err) => live && setLoadError(errorMessage(err) || 'Failed to load components'));
      busy.current = false;
      return () => {
        live = false;
      };
    }
    busy.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, itemId]);

  const handleSave = async () => {
    if (busy.current) return;
    setClash(null);
    const { values } = check;
    if (!fields.submit() || !values) return;
    const { mrp: mrpVal, price: priceVal, lowStock: lowVal, stock: stockVal, cost: costVal, serviceCost: svcCost } = values;

    busy.current = true;
    setSaving(true);
    const base = {
      name: name.trim(),
      // Category/barcode are not editable in the UI (D5): edit re-sends the stored values, create sends null.
      category: item?.category ?? null,
      barcode: item?.barcode ?? null,
      baseUnit: baseUnit.trim().toUpperCase(),
      mrp: mrpVal, // empty => null, never 0
      defaultSalePrice: priceVal as number,
      lowStockThreshold: lowVal as number,
    };
    const serviceFields = isService ? { serviceCost: svcCost, components: toComponentInputs(components) } : {};
    try {
      if (isEdit) {
        await api.updateItem(item.itemId, { ...base, ...serviceFields });
      } else if (isService) {
        await api.createItem({
          ...base,
          ...serviceFields,
          itemType: 'SERVICE',
          initialStock: null,
          initialCost: null,
          bundles: null,
        });
      } else {
        await api.createItem({
          ...base,
          initialStock: stockVal && stockVal > 0 ? stockVal : null,
          initialCost: stockVal && stockVal > 0 ? costVal : null,
          bundles: null,
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      const dn = deletedNameClash(err);
      if (dn && dn.code === 'ITEM_NAME_DELETED') {
        fields.setServerError('name', dn.message);
        setClash({ existingId: dn.existingId });
        return;
      }
      const f = validationField(err);
      const key = f ? FIELD_MAP[f] : undefined;
      if (f === 'base_unit' && item) {
        // The backend decided the unit is fixed: show the stored unit, not editable. Nothing is left
        // to correct, so its reason is a note, not a field error.
        setBaseUnit(item.baseUnit);
        setUnitLockReason(errorMessage(err));
      } else if (key) fields.setServerError(key, errorMessage(err));
      else fields.setFormError(errorMessage(err) || 'Failed to save item');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const restoreClash = async () => {
    if (!clash || busy.current) return;
    busy.current = true;
    try {
      await api.restoreItem(clash.existingId);
      onSaved();
      onClose();
      onRestoredOpen?.(clash.existingId);
    } catch (err) {
      fields.setFormError(errorMessage(err) || 'Failed to restore item');
    } finally {
      busy.current = false;
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (bundleModalOpen.current || stockDialogOpen.current || lotModalOpen.current || deleteDialogOpen.current) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void handleSave();
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={() => {
        if (!bundleModalOpen.current && !stockDialogOpen.current && !lotModalOpen.current && !deleteDialogOpen.current) onClose();
      }}
      title={isEdit ? `Edit ${isService ? 'Service' : 'Item'}: ${item.name}` : isService ? 'Add New Service' : 'Add New Item'}
      description={
        isEdit && !isService
          ? 'Stock changes through purchases, sales, returns, adjustments or Set stock.'
          : isService
            ? 'A service has no stock. Selling it uses up its components.'
            : undefined
      }
      width="lg"
      footer={
        <div className="flex w-full items-center gap-3">
          {isEdit && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              data-testid="item-delete-button"
              disabled={saving}
              onClick={() => setDeleteOpen(true)}
            >
              Delete {isService ? 'service' : 'item'}
            </Button>
          )}
          <FormActions
            className="ml-auto"
            onSave={() => void handleSave()}
            onCancel={onClose}
            isSubmitting={saving}
            saveLabel={isEdit ? 'Save Changes' : isService ? 'Save Service' : 'Save Item'}
            saveHotkey="Ctrl+Enter"
          />
        </div>
      }
    >
      <div ref={fields.formRef} className="flex flex-col gap-3" onKeyDown={onKeyDown}>
        <div className="flex items-center justify-between rounded-md bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs">
          <span className="text-slate-500">Type</span>
          <span
            data-testid="item-type"
            role="radiogroup"
            aria-label="Item type"
            className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden"
          >
            {(['PHYSICAL', 'SERVICE'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={isService === (k === 'SERVICE')}
                data-testid={k === 'SERVICE' ? 'type-service' : 'type-physical'}
                disabled={isEdit}
                onClick={() => {
                  // Backend errors of fields that stop showing go with the switch.
                  fields.changed(undefined, 'mrp', 'serviceCost', 'lowStockThreshold', 'initialStock', 'initialCost');
                  setKind(k);
                }}
                className={
                  'px-3 py-1 font-medium disabled:cursor-not-allowed ' +
                  (isService === (k === 'SERVICE')
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 disabled:opacity-60')
                }
              >
                {k === 'SERVICE' ? 'Service' : 'Physical'}
              </button>
            ))}
          </span>
        </div>

        <TextInput
          label={isService ? 'Service Name *' : 'Item Name *'}
          value={name}
          onChange={(e) => {
            fields.changed('name');
            setClash(null);
            setName(e.target.value);
          }}
          onBlur={fields.onBlur('name')}
          error={fields.error('name')}
          autoFocus
        />
        {clash && (
          <div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="item-restore-clash"
              onClick={() => void restoreClash()}
            >
              Restore &apos;{name.trim()}&apos;
            </Button>
          </div>
        )}

        <div className="grid grid-cols-3 gap-3">
          <div className="flex flex-col gap-1">
            <TextInput
              label={isService ? 'Unit * (e.g. PRINT)' : 'Base Unit *'}
              value={baseUnit}
              onChange={(e) => {
                fields.changed('baseUnit');
                setBaseUnit(e.target.value.toUpperCase());
              }}
              onBlur={fields.onBlur('baseUnit')}
              disabled={unitLockReason !== null}
              error={fields.error('baseUnit')}
            />
            {unitLockReason && (
              <p data-testid="unit-locked-note" className="text-[10px] text-slate-500">
                {unitLockReason}
              </p>
            )}
          </div>
          {isService ? (
            <TextInput
              label="Service cost (₹/unit, optional)"
              type="number"
              min={0}
              step="any"
              placeholder="none"
              value={serviceCost}
              onChange={(e) => {
                fields.changed('serviceCost');
                setServiceCost(e.target.value);
              }}
              onBlur={fields.onBlur('serviceCost')}
              error={fields.error('serviceCost')}
              className="text-right font-mono"
            />
          ) : (
            <TextInput
              label="MRP (₹, optional)"
              type="number"
              min={0}
              step="any"
              placeholder="none"
              value={mrp}
              onChange={(e) => {
                fields.changed('mrp');
                setMrp(e.target.value);
              }}
              onBlur={fields.onBlur('mrp')}
              error={fields.error('mrp')}
              className="text-right font-mono"
            />
          )}
          <TextInput
            label="Sale Price (₹) *"
            type="number"
            min={0}
            step="any"
            value={price}
            onChange={(e) => {
              fields.changed('defaultSalePrice');
              setPrice(e.target.value);
            }}
            onBlur={fields.onBlur('defaultSalePrice')}
            error={fields.error('defaultSalePrice')}
            className="text-right font-mono"
          />
        </div>

        {isService && (
          <ServiceComponentsEditor
            rows={components}
            onChange={(rows) => {
              fields.changed('components');
              setComponents(rows);
            }}
            serviceCost={serviceCost}
            serviceItemId={item?.itemId}
            qtyError={fields.error('components')}
          />
        )}

        {!isService && (
        <div className="flex flex-col gap-1">
          <TextInput
            label="Low Stock Level (base units)"
            type="number"
            min={0}
            step="any"
            value={lowStock}
            onChange={(e) => {
              fields.changed('lowStockThreshold');
              setLowStock(e.target.value);
            }}
            onBlur={fields.onBlur('lowStockThreshold')}
            error={fields.error('lowStockThreshold')}
            className="text-right font-mono"
          />
          <p className="text-[10px] text-slate-400">Marked Low Stock when stock falls below this. 0 = never</p>
        </div>
        )}

        {isService ? null : isEdit ? (
          <div className="flex items-center justify-between rounded-md bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs">
            <span className="text-slate-500">Stock on hand</span>
            <span className="flex items-center gap-2">
              <span className="font-mono font-semibold" data-testid="readonly-stock">
                {item.currentStock} {item.baseUnit}
              </span>
              {item.itemType !== 'SERVICE' && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="set-stock-button"
                  onClick={() => setStockOpen(true)}
                >
                  Set stock…
                </Button>
              )}
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Opening Stock (optional)"
              type="number"
              min={0}
              step="any"
              value={initialStock}
              onChange={(e) => {
                fields.changed('initialStock', 'initialCost');
                setInitialStock(e.target.value);
              }}
              onBlur={fields.onBlur('initialStock')}
              error={fields.error('initialStock')}
              className="text-right font-mono"
            />
            <TextInput
              label="Purchase Price / base unit (₹)"
              type="number"
              min={0}
              step="any"
              value={initialCost}
              onChange={(e) => {
                fields.changed('initialCost', 'initialStock');
                setInitialCost(e.target.value);
              }}
              onBlur={fields.onBlur('initialCost')}
              error={fields.error('initialCost')}
              className="text-right font-mono"
            />
          </div>
        )}

        {(fields.formError ?? loadError) && (
          <p role="alert" className="text-xs text-rose-600 font-medium">
            {fields.formError ?? loadError}
          </p>
        )}

        {isEdit && !isService && (
          <section
            data-testid="item-edit-lots"
            aria-label="Lots and Purchase Price"
            className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800"
          >
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Lots &amp; Purchase Price</h3>
            <p className="text-[10px] text-slate-400 mb-2">
              Fix a wrong Purchase Price here. Past sale costs and the purchase bill are re-costed by the backend.
            </p>
            <LotInspector
              itemId={item.itemId}
              baseUnit={item.baseUnit}
              editable
              onChanged={onSaved}
              onModalToggle={(o) => {
                lotModalOpen.current = o;
              }}
            />
          </section>
        )}

        {isService ? null : isEdit ? (
          <div className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <BundleTable
              itemId={item.itemId}
              baseUnit={item.baseUnit}
              bundles={item.bundles}
              onChanged={onSaved}
              onModalToggle={(o) => {
                bundleModalOpen.current = o;
              }}
            />
          </div>
        ) : (
          <p className="text-xs text-slate-400">Save the item first to add packaging bundles.</p>
        )}
      </div>
      {isEdit && (
        <ItemDeleteDialog
          itemId={deleteOpen ? item.itemId : null}
          onClose={() => setDeleteOpen(false)}
          onDeleted={(n, mode) => {
            setDeleteOpen(false);
            onSaved();
            onClose();
            onDeleted?.(n, mode);
          }}
        />
      )}
      {isEdit && (
        <SetStockDialog
          isOpen={stockOpen}
          item={{ itemId: item.itemId, name: item.name, currentStock: item.currentStock, baseUnit: item.baseUnit }}
          onClose={() => setStockOpen(false)}
          onDone={onSaved}
          onStockChanged={onSaved}
        />
      )}
    </Drawer>
  );
};

export default ItemEditDrawer;
