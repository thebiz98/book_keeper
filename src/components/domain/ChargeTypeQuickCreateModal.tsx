import React, { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/api';
import type { ChargeAppliesTo, ChargeEffect, ChargeType, TransactionType } from '@/types';
import { Modal } from '../ui/Modal';
import { TextInput } from '../ui/TextInput';
import { Select } from '../ui/Select';
import { FormActions, enterToSubmit } from '../ui/FormActions';
import { validationField } from './formUtils';
import { useFieldErrors } from '@/hooks/useFieldErrors';

export interface ChargeTypeQuickCreateModalProps {
  isOpen: boolean;
  initialName: string;
  /** The bill side being edited; "Applies to" defaults to Both. */
  side: TransactionType;
  onClose: () => void;
  onCreated: (ct: ChargeType) => void;
}

/** "New Charge / Discount Type" (FR-19, FR-22): visible Save and Cancel, Enter = Save, Esc = Cancel. */
export const ChargeTypeQuickCreateModal: React.FC<ChargeTypeQuickCreateModalProps> = ({
  isOpen,
  initialName,
  side,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [effect, setEffect] = useState<ChargeEffect>('CHARGE');
  const [appliesTo, setAppliesTo] = useState<ChargeAppliesTo>('BOTH');
  const [defaultAmount, setDefaultAmount] = useState('');
  const amt = defaultAmount.trim() === '' ? null : Number(defaultAmount);
  const fields = useFieldErrors<'name' | 'defaultAmount'>(
    isOpen
      ? {
          name: name.trim() ? null : 'Name is required',
          defaultAmount:
            amt !== null && (!Number.isFinite(amt) || amt <= 0) ? 'Must be greater than 0 (or leave empty)' : null,
        }
      : {}
  );
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setName(initialName);
    setEffect('CHARGE');
    setAppliesTo('BOTH');
    setDefaultAmount('');
    fields.reset();
    submitting.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialName, side]);

  const save = async () => {
    if (submitting.current) return;
    if (!fields.submit()) return;
    submitting.current = true;
    setSaving(true);
    try {
      const ct = await api.createChargeType({ name: name.trim(), effect, appliesTo, defaultAmount: amt });
      onCreated(ct);
    } catch (e) {
      const msg = errorMessage(e);
      const field = validationField(e);
      if (field === 'default_amount') fields.setServerError('defaultAmount', msg);
      else if (field === 'name' || (/name/i.test(msg) && /exists/i.test(msg))) fields.setServerError('name', msg);
      else fields.setFormError(msg);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New Charge / Discount Type"
      description="Reusable on sale and purchase bills"
      size="md"
      footer={
        <FormActions
          onSave={() => void save()}
          onCancel={onClose}
          isSubmitting={saving}
          canSave={name.trim().length > 0}
          saveLabel="Save"
        />
      }
    >
      <div ref={fields.formRef} className="flex flex-col gap-3 py-1" onKeyDown={enterToSubmit(() => void save())}>
        <TextInput
          label="Name *"
          data-testid="charge-type-name"
          value={name}
          onChange={(e) => {
            fields.changed('name');
            setName(e.target.value);
          }}
          onBlur={fields.onBlur('name')}
          error={fields.error('name')}
          autoFocus
          autoComplete="off"
        />
        <fieldset className="flex items-center gap-4 text-sm" data-testid="charge-type-effect">
          <legend className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Effect</legend>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="charge-effect" checked={effect === 'CHARGE'} onChange={() => { fields.changed(); setEffect('CHARGE'); }} />
            Charge (adds)
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="radio" name="charge-effect" checked={effect === 'DISCOUNT'} onChange={() => { fields.changed(); setEffect('DISCOUNT'); }} />
            Discount (subtracts)
          </label>
        </fieldset>
        <Select<ChargeAppliesTo>
          label="Applies to"
          value={appliesTo}
          onChange={(v) => {
            fields.changed();
            setAppliesTo(v);
          }}
          options={[
            { value: 'BOTH', label: 'Sale and Purchase' },
            { value: 'SALE', label: 'Sale only' },
            { value: 'PURCHASE', label: 'Purchase only' },
          ]}
        />
        <TextInput
          label="Default amount (optional)"
          data-testid="charge-type-default"
          type="number"
          min={0}
          step="any"
          value={defaultAmount}
          onChange={(e) => {
            fields.changed('defaultAmount');
            setDefaultAmount(e.target.value);
          }}
          onBlur={fields.onBlur('defaultAmount')}
          error={fields.error('defaultAmount')}
          className="text-right font-mono"
        />
        {fields.formError && (
          <p role="alert" className="text-sm text-red-600">
            {fields.formError}
          </p>
        )}
      </div>
    </Modal>
  );
};

export default ChargeTypeQuickCreateModal;
