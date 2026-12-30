import React, { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/api';
import { todayLocal } from '@/lib/dates';
import type { Expense, ExpenseType } from '@/types';
import { useBusyLock, useHotkeyAction } from '@/hooks/useHotkeys';
import { Button } from '../ui/Button';
import { NumericInput } from '../ui/NumericInput';
import { TextInput } from '../ui/TextInput';
import { ExpenseTypeField } from './ExpenseTypeField';
import { refreshAppMetrics } from './navParams';
import { validationField } from './formUtils';
import { useFieldErrors } from '@/hooks/useFieldErrors';

type ExpenseField = 'date' | 'type' | 'amount' | 'notes';

const BACKEND_FIELDS: Record<string, ExpenseField> = {
  expense_date: 'date',
  expense_type_id: 'type',
  amount: 'amount',
  notes: 'notes',
};

export interface ExpenseFormProps {
  /** Expense being edited, or null for a new one. */
  editing: Expense | null;
  /** Bumped by the page after a list change so the code preview refreshes. */
  codeKey: number;
  onSaved: (e: Expense, wasEdit: boolean) => void;
  onCancelEdit: () => void;
  /** Receives the Type input so the page can focus it (F7). */
  typeInputRef: React.MutableRefObject<HTMLInputElement | null>;
}

/** New / edit expense form (FR-18). Enter moves Type -> Amount -> Notes -> save; Ctrl+Enter saves anywhere. */
export const ExpenseForm: React.FC<ExpenseFormProps> = ({ editing, codeKey, onSaved, onCancelEdit, typeInputRef }) => {
  const [date, setDate] = useState(todayLocal());
  const [type, setType] = useState<ExpenseType | null>(null);
  const [amount, setAmount] = useState(0);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const fields = useFieldErrors<ExpenseField>({
    date: date ? null : 'Date is required',
    type: type ? null : 'Choose or create an expense type.',
    amount: amount > 0 ? null : 'Amount must be greater than 0.',
  });
  const [saved, setSaved] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [resetN, setResetN] = useState(0);
  const amountRef = useRef<HTMLInputElement | null>(null);
  const notesRef = useRef<HTMLInputElement | null>(null);

  useBusyLock(busy);

  useEffect(() => {
    if (editing) {
      setDate(editing.expenseDate);
      setType({ id: editing.expenseTypeId, name: editing.expenseTypeName, isActive: true, createdAt: editing.createdAt });
      setAmount(editing.amount);
      setNotes(editing.notes ?? '');
      fields.reset();
      setSaved(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useEffect(() => {
    if (editing) return;
    let live = true;
    api
      .getNextExpenseCode()
      .then((c) => live && setCode(c))
      .catch(() => live && setCode(''));
    return () => {
      live = false;
    };
  }, [editing, codeKey]);

  const reset = () => {
    // Move focus first: a focused NumericInput re-applies its text on blur, which must not undo the reset.
    typeInputRef.current?.focus();
    setType(null);
    setAmount(0);
    setResetN((n) => n + 1); // remount Amount so its displayed text (and blur re-format) is dropped
    setNotes('');
    fields.reset(); // after the focus move, so the blur it causes leaves nothing showing
  };

  const submit = async () => {
    if (busy) return;
    if (!fields.submit() || !type) {
      setSaved(null);
      return;
    }
    setBusy(true);
    const payload = { expenseDate: date, expenseTypeId: type.id, amount, notes: notes.trim() ? notes.trim() : null };
    try {
      const wasEdit = editing !== null;
      const e = editing ? await api.updateExpense(editing.id, payload) : await api.createExpense(payload);
      setSaved(`${e.expenseCode} ${wasEdit ? 'updated' : 'saved'}`);
      refreshAppMetrics();
      reset();
      onSaved(e, wasEdit);
    } catch (e) {
      const field = BACKEND_FIELDS[validationField(e) ?? ''];
      if (field) fields.setServerError(field, errorMessage(e));
      else fields.setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    if (editing) onCancelEdit();
    reset();
    setSaved(null);
  };

  useHotkeyAction('completeBill', () => void submit(), { scope: 'page' });
  useHotkeyAction('back', clear, { scope: 'page', allowInInputs: true });

  return (
    <form
      data-testid="expense-form"
      className="flex flex-col gap-3 bg-white dark:bg-slate-900 p-4 rounded-lg border border-slate-200 dark:border-slate-800 shadow-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
          {editing ? `Editing ${editing.expenseCode}` : 'New Expense'}
        </h2>
        {!editing && code && (
          <span data-testid="expense-code-preview" className="font-mono text-xs text-slate-500">
            {code}
          </span>
        )}
      </div>

      <div ref={fields.formRef} className="contents">
      <TextInput
        label="Date"
        type="date"
        data-testid="expense-date"
        value={date}
        max={todayLocal()}
        onChange={(e) => {
          fields.changed('date');
          setDate(e.target.value);
        }}
        onBlur={fields.onBlur('date')}
        error={fields.error('date')}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            typeInputRef.current?.focus();
          }
        }}
      />

      <ExpenseTypeField
        value={type}
        onChange={(t) => {
          fields.changed('type');
          setType(t);
        }}
        invalidMessage={fields.error('type')}
        inputRef={typeInputRef}
        onPicked={() => setTimeout(() => amountRef.current?.focus(), 0)}
      />

      <NumericInput
        key={resetN}
        ref={amountRef}
        label="Amount (₹)"
        data-testid="expense-amount"
        value={amount}
        min={0}
        onChange={(v) => {
          // NumericInput repeats the value on blur, which must not clear a backend error.
          if (v !== amount) fields.changed('amount');
          setAmount(v);
        }}
        onBlur={fields.onBlur('amount')}
        error={fields.error('amount')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.ctrlKey) {
            e.preventDefault();
            notesRef.current?.focus();
          }
        }}
      />

      <TextInput
        ref={notesRef}
        label="Notes"
        data-testid="expense-notes"
        value={notes}
        onChange={(e) => {
          fields.changed('notes');
          setNotes(e.target.value);
        }}
        error={fields.error('notes')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.ctrlKey) {
            e.preventDefault();
            void submit();
          }
        }}
      />

      </div>

      {fields.formError && (
        <div role="alert" data-testid="expense-error" className="text-xs text-rose-600 dark:text-rose-400">
          {fields.formError}
        </div>
      )}
      {saved && !fields.formError && (
        <div role="status" data-testid="expense-saved" className="text-xs text-emerald-600 dark:text-emerald-400">
          {saved}
        </div>
      )}

      <div className="flex items-center justify-end gap-2" data-form-actions>
        <Button type="button" variant="outline" size="sm" onClick={clear} disabled={busy} hotkey="Esc">
          {editing ? 'Cancel edit' : 'Clear'}
        </Button>
        <Button type="submit" size="sm" isLoading={busy} hotkey="Enter" data-testid="expense-save">
          {editing ? 'Update' : 'Save Expense'}
        </Button>
      </div>
    </form>
  );
};

export default ExpenseForm;
