import React from 'react';
import { formatINR } from '@/lib/money';
import type { PartyLedgerEntry, PartyLedgerView, PartyType } from '@/types';
import { clean, displayDate, type PrintShop } from './BillPrintDocument';
import { ShopBand } from './ShopBand';

export interface LedgerDocumentProps {
  shop: PrintShop;
  ledger: PartyLedgerView;
  /** The entries to print, in ledger order. */
  entries: PartyLedgerEntry[];
  /** Every entry is printed: the running balance column is shown. */
  isFull: boolean;
  /** YYYY-MM-DD */
  date: string;
}

/** Bill rows and every `PaymentKind`, plus the informational RETURN row. */
const TYPE_LABELS: Record<string, string> = {
  SALE: 'Sale',
  PURCHASE: 'Purchase',
  RETURN: 'Goods returned',
  UPFRONT: 'Paid with bill',
  SETTLEMENT: 'Payment',
  RETURN_CREDIT: 'Return credit',
  REFUND_OUT: 'Refund',
  REFUND_IN: 'Refund',
};

/** The balance as the recipient (the customer or vendor) reads it; a negative one is an advance. */
function balanceLabel(partyType: PartyType, balance: number): string {
  const customer = partyType === 'CUSTOMER';
  if (balance > 0) return customer ? 'Current balance payable by you' : 'Current balance payable to you';
  if (balance < 0) return customer ? 'Advance received from you' : 'Advance paid to you';
  return 'Current balance (nothing due)';
}

/** Party statement of account. Every figure is the backend's (DD-56); notes are never printed. */
export const LedgerDocument: React.FC<LedgerDocumentProps> = ({ shop, ledger, entries, isFull, date }) => {
  const { party, currentBalance } = ledger;
  const phone = clean(party.phone);
  const openingCodes = new Set(ledger.bills.filter((b) => b.isOpeningBalance).map((b) => b.transactionCode));
  const typeLabel = (e: PartyLedgerEntry): string =>
    (e.transactionType === 'SALE' || e.transactionType === 'PURCHASE') && openingCodes.has(e.transactionCode)
      ? 'Opening balance'
      : (TYPE_LABELS[e.transactionType] ?? e.transactionType);
  const amount = (n: number): string => (n > 0 ? formatINR(n) : '');
  const columnCount = isFull ? 6 : 5;

  return (
    <div className="print-sheet" data-testid="ledger-doc">
      <ShopBand shop={shop} date={date} />
      <div className="print-meta">
        <div className="print-party" data-testid="print-party">
          <span className="print-label">{party.partyType === 'CUSTOMER' ? 'Customer' : 'Vendor'}</span>{' '}
          <b>{party.name}</b>
          {phone && <div>{phone}</div>}
        </div>
        <div className="print-caption">Statement of account</div>
        <div className="print-bill-meta">
          {!isFull && <b data-testid="print-selected">Selected entries</b>}
        </div>
      </div>
      <table className="print-grid print-ledger">
        <colgroup>
          <col className="print-col-date" />
          <col className="print-col-ref" />
          <col />
          <col className="print-col-money" />
          <col className="print-col-money" />
          {isFull && <col className="print-col-money" />}
        </colgroup>
        <thead>
          <tr>
            <th>Date</th>
            <th>Ref</th>
            <th>Type</th>
            <th className="print-right">Debit</th>
            <th className="print-right">Credit</th>
            {isFull && <th className="print-right">Balance</th>}
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => (
            <tr key={i} data-testid="print-row">
              <td>{displayDate(e.date)}</td>
              <td>{e.transactionCode}</td>
              <td>{typeLabel(e)}</td>
              <td className="print-right">{amount(e.debit)}</td>
              <td className="print-right">{amount(e.credit)}</td>
              {isFull && <td className="print-right">{formatINR(e.runningBalance)}</td>}
            </tr>
          ))}
        </tbody>
        <tbody className="print-closing">
          <tr data-testid="print-balance">
            <td colSpan={columnCount - 2} className="print-right">
              {balanceLabel(party.partyType, currentBalance)}
            </td>
            <td colSpan={2} className="print-right">
              {formatINR(Math.abs(currentBalance))}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};

export default LedgerDocument;
