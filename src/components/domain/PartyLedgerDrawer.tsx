import React, { useEffect, useState } from 'react';
import { Share2 } from 'lucide-react';
import { api, errorMessage } from '@/api';
import { exportFileName } from '@/api/sharePdf';
import { useRowSelection } from '@/hooks/useRowSelection';
import { todayLocal } from '@/lib/dates';
import type { PartyLedgerEntry, PartyLedgerView, PaymentSettlement } from '@/types';
import { LedgerDocument } from '../print/LedgerDocument';
import { loadPrintShop } from '../print/printHost';
import { Button } from '../ui/Button';
import { Drawer } from '../ui/Drawer';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/Table';
import { CurrencyDisplay } from '../common/CurrencyDisplay';
import { BillDetailDrawer, LedgerRows } from './BillDetailDrawer';
import { SettlementEditModal } from './SettlementEditModal';
import { SharePdfDialog } from './SharePdfDialog';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { refreshAppMetrics } from './navParams';

export interface PartyLedgerDrawerProps {
  /** null = closed. */
  partyId: number | null;
  onClose: () => void;
  /** Start in share mode, every entry ticked, once per opening. */
  startSharing?: boolean;
}

/** Ledger entries have no id: a row is selected by its position in one loaded ledger. */
interface LedgerRow {
  position: number;
  entry: PartyLedgerEntry;
}

export const PartyLedgerDrawer: React.FC<PartyLedgerDrawerProps> = ({ partyId, onClose, startSharing }) => {
  const [ledger, setLedger] = useState<PartyLedgerView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editingRow, setEditingRow] = useState<PaymentSettlement | null>(null);
  const [deletingRow, setDeletingRow] = useState<PaymentSettlement | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [bill, setBill] = useState<{ kind: 'SALE' | 'PURCHASE'; id: number } | null>(null);
  const selection = useRowSelection<LedgerRow>((r) => r.position);
  /** The load the selected positions belong to. */
  const [selectionLoad, setSelectionLoad] = useState<{ ledger: PartyLedgerView; reloadKey: number } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  /** The party whose `startSharing` is used up, until the drawer closes or changes party. */
  const [autoSharedId, setAutoSharedId] = useState<number | null>(null);

  const selecting =
    selection.active &&
    selectionLoad?.ledger === ledger &&
    selectionLoad?.reloadKey === reloadKey &&
    ledger?.party.id === partyId;
  // Reset during render, not in an effect: after a reload, a party change or a close, old positions
  // must not meet other entries even for one render.
  if (selection.active && !selecting) {
    selection.stop();
    setShareOpen(false);
  }

  useEffect(() => {
    if (partyId === null) return;
    let live = true;
    setError(null);
    setLoading(true);
    api
      .getPartyLedger(partyId)
      .then((l) => live && setLedger(l))
      .catch((e) => live && setError(errorMessage(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [partyId, reloadKey]);

  useEffect(() => {
    setLedger(null);
  }, [partyId]);

  const isOpeningEntry = (e: { transactionCode: string; transactionType: string }) =>
    (e.transactionType === 'SALE' || e.transactionType === 'PURCHASE') &&
    !!ledger?.bills.find((b) => b.transactionCode === e.transactionCode)?.isOpeningBalance;

  const afterMoneyChange = () => {
    setReloadKey((k) => k + 1);
    refreshAppMetrics();
  };
  const billOf = (r: PaymentSettlement) => ledger?.bills.find((b) => b.id === r.transactionId);
  const doDeleteRow = async () => {
    if (!deletingRow) return;
    setRowError(null);
    try {
      await api.deleteSettlement(deletingRow.id);
      setDeletingRow(null);
      afterMoneyChange();
    } catch (e) {
      setRowError(errorMessage(e));
    }
  };

  const typeLabel = (e: PartyLedgerEntry) => (isOpeningEntry(e) ? 'Opening balance' : e.transactionType);
  const rows: LedgerRow[] = ledger?.entries.map((entry, position) => ({ position, entry })) ?? [];
  /** In ledger order, whatever order they were clicked in. */
  const chosen = rows.filter((r) => selection.isSelected(r.position)).map((r) => r.entry);
  const isFull = chosen.length === rows.length;

  const startSelecting = () => {
    if (!ledger) return;
    setSelectionLoad({ ledger, reloadKey });
    selection.start();
    selection.add(rows);
  };

  // During render (safe to repeat, unlike an effect). The id checks skip another party's stale ledger.
  if (autoSharedId !== null && autoSharedId !== partyId) setAutoSharedId(null);
  if (startSharing && autoSharedId !== partyId && ledger && ledger.party.id === partyId) {
    setAutoSharedId(partyId);
    if (rows.length > 0) startSelecting();
  }

  /** A ledger row that belongs to a bill opens that bill (id found through the bills list). */
  const openBill = (code: string, type: string) => {
    if (type !== 'SALE' && type !== 'PURCHASE') return;
    const b = ledger?.bills.find((x) => x.transactionCode === code);
    if (b) setBill({ kind: type, id: b.id });
  };

  return (
    <Drawer
      isOpen={partyId !== null}
      onClose={onClose}
      title={ledger ? `Ledger - ${ledger.party.name}` : 'Party ledger'}
      description="Bills, payments, credits and refunds in date order"
      width="xl"
      footer={
        selecting ? (
          <div
            data-testid="selection-bar"
            className="w-full flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span>Choose entries to share</span>
              <span role="status" data-testid="selected-count" className="font-semibold">
                {selection.count} selected
              </span>
              <Button variant="outline" size="xs" onClick={() => selection.add(rows)}>
                Select all
              </Button>
              <Button variant="ghost" size="xs" disabled={selection.count === 0} onClick={selection.clear}>
                Clear
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={selection.stop}>
                Cancel
              </Button>
              <Button size="sm" disabled={selection.count === 0} onClick={() => setShareOpen(true)}>
                Share {selection.count} {selection.count === 1 ? 'entry' : 'entries'}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      {loading && <p className="text-xs text-slate-500">Loading ledger...</p>}
      {error && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
      {ledger && (
        <div className="flex flex-col gap-3 text-xs">
          {!ledger.party.isActive && (
            <span
              data-testid="party-deleted-badge"
              className="self-start rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300"
            >
              Deleted
            </span>
          )}
          <div className="flex items-center justify-between p-3 rounded-md bg-slate-50 dark:bg-slate-800">
            <div className="flex items-center gap-3">
              <span className="text-slate-500">Current balance</span>
              {!selecting && ledger.entries.length > 0 && (
                <Button
                  variant="outline"
                  size="xs"
                  data-testid="select-entries-button"
                  title="Pick entries to save or share as PDF or image"
                  disabled={loading}
                  onClick={startSelecting}
                  leftIcon={<Share2 className="h-3.5 w-3.5" />}
                >
                  Share
                </Button>
              )}
            </div>
            <CurrencyDisplay
              amount={ledger.currentBalance}
              size="lg"
              colored
              invertColors={ledger.party.partyType === 'VENDOR'}
            />
          </div>
          {ledger.entries.length === 0 ? (
            <p className="text-slate-500">No ledger entries yet.</p>
          ) : (
            <Table dense scroll="page">
              <TableHeader>
                <TableRow className="text-left text-slate-400">
                  {selecting && (
                    <TableHead className="w-8 text-center">
                      <input
                        type="checkbox"
                        aria-label="Select all entries"
                        checked={isFull}
                        ref={(el) => {
                          if (el) el.indeterminate = chosen.length > 0 && !isFull;
                        }}
                        onChange={() => (isFull ? selection.clear() : selection.add(rows))}
                        className="rounded cursor-pointer"
                      />
                    </TableHead>
                  )}
                  <TableHead className="py-1">Date</TableHead>
                  <TableHead>Ref</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const e = row.entry;
                  const isBill = e.transactionType === 'SALE' || e.transactionType === 'PURCHASE';
                  return (
                    <TableRow
                      key={row.position}
                      onClick={(ev) => {
                        if (!selecting) openBill(e.transactionCode, e.transactionType);
                        // The checkbox toggles itself.
                        else if (!(ev.target as HTMLElement).closest('input')) selection.toggle(row);
                      }}
                      className={selecting || isBill ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800' : undefined}
                    >
                      {selecting && (
                        <TableCell className="text-center">
                          <input
                            type="checkbox"
                            aria-label={`Select ${e.date} ${e.transactionCode} ${typeLabel(e)}`}
                            checked={selection.isSelected(row.position)}
                            onChange={() => selection.toggle(row)}
                            className="rounded cursor-pointer"
                          />
                        </TableCell>
                      )}
                      <TableCell className="py-1 font-mono">{e.date}</TableCell>
                      <TableCell className="font-mono">{e.transactionCode}</TableCell>
                      <TableCell>
                        {isOpeningEntry(e) ? <span data-testid="opening-label">{typeLabel(e)}</span> : typeLabel(e)}
                      </TableCell>
                      <TableCell className="text-right">{e.debit > 0 ? <CurrencyDisplay amount={e.debit} size="sm" /> : ''}</TableCell>
                      <TableCell className="text-right">{e.credit > 0 ? <CurrencyDisplay amount={e.credit} size="sm" /> : ''}</TableCell>
                      <TableCell className="text-right">
                        <CurrencyDisplay amount={e.runningBalance} size="sm" />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {ledger.payments.some((p) => p.kind === 'SETTLEMENT') && (
            <div data-testid="party-settlements">
              <h3 className="font-semibold mb-1">Payments (edit or delete)</h3>
              {/* A disabled fieldset disables edit and delete while selecting. */}
              <fieldset disabled={selecting} className="min-w-0 disabled:opacity-40">
                <LedgerRows
                  rows={ledger.payments.filter((p) => p.kind === 'SETTLEMENT')}
                  billCodeOf={(r) => billOf(r)?.transactionCode ?? ''}
                  onEditSettlement={setEditingRow}
                  onDeleteSettlement={(r) => {
                    setRowError(null);
                    setDeletingRow(r);
                  }}
                />
              </fieldset>
            </div>
          )}
        </div>
      )}
      {selecting && ledger && (
        <SharePdfDialog
          isOpen={shareOpen}
          onClose={() => setShareOpen(false)}
          title="Share ledger"
          description={
            isFull
              ? `All ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}, with running balance.`
              : `${chosen.length} of ${rows.length} entries. Shows the current balance, not the running balance.`
          }
          buildDocument={async () => (
            <LedgerDocument
              shop={await loadPrintShop()}
              ledger={ledger}
              entries={chosen}
              isFull={isFull}
              date={todayLocal()}
            />
          )}
          fileName={exportFileName(`Ledger - ${ledger.party.name}`)}
          shareTitle={`Ledger - ${ledger.party.name}`}
        />
      )}
      <SettlementEditModal
        settlement={editingRow}
        billCode={editingRow ? billOf(editingRow)?.transactionCode : undefined}
        maxAmount={
          editingRow ? (billOf(editingRow)?.balanceDue ?? 0) + editingRow.amountPaid : 0
        }
        onClose={() => setEditingRow(null)}
        onSaved={afterMoneyChange}
      />
      <ConfirmDialog
        isOpen={deletingRow !== null}
        variant="danger"
        title="Delete this payment?"
        message={
          deletingRow
            ? `Removes the payment of ₹${deletingRow.amountPaid.toFixed(2)} against ${billOf(deletingRow)?.transactionCode ?? 'this bill'}. The bill balance goes back up and cash records drop by ₹${deletingRow.amountPaid.toFixed(2)}.`
            : ''
        }
        confirmText="Delete payment"
        onConfirm={doDeleteRow}
        onCancel={() => {
          setDeletingRow(null);
          setRowError(null);
        }}
      >
        {rowError && (
          <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">
            {rowError}
          </p>
        )}
      </ConfirmDialog>
      <BillDetailDrawer
        kind={bill?.kind ?? 'SALE'}
        billId={bill?.id ?? null}
        onClose={() => setBill(null)}
        onChanged={() => setReloadKey((k) => k + 1)}
      />
    </Drawer>
  );
};

export default PartyLedgerDrawer;
