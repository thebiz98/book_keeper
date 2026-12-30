import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '../testUtils';
import { SettlementEditModal } from '@/components/domain/SettlementEditModal';
import { BatchSettlementForm } from '@/components/domain/BatchSettlementForm';
import { LotPriceEditModal } from '@/components/domain/LotPriceEditModal';
import { OpeningQtyEditModal } from '@/components/domain/OpeningQtyEditModal';
import { SetStockDialog } from '@/components/domain/SetStockDialog';
import { ReturnFormCustomer } from '@/components/domain/ReturnFormCustomer';
import { ReturnFormVendor } from '@/components/domain/ReturnFormVendor';
import { NewPurchasePage } from '@/pages/NewPurchasePage';
import { NewSalePage } from '@/pages/NewSalePage';
import { __resetHotkeys } from '@/hooks/useHotkeys';
import { installApi, flush, waitFor, click, setInput, bodyText, buttonByText } from './helpers';
import { press } from '../components/saleFixtures';
import type { ItemLot, PaymentSettlement } from '@/types';

const fail = async () => {
  throw { type: 'BillLocked', details: { code: 'X', message: 'Refused' } };
};
const el = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;

const settlement: PaymentSettlement = {
  id: 1, settlementDate: '2026-04-01', partyId: 1, kind: 'SETTLEMENT', transactionType: 'SALE', transactionId: 4,
  returnId: null, amountPaid: 50, paymentMode: 'CASH', notes: null, createdAt: '',
};
const lot: ItemLot = {
  purchaseItemId: 11, purchaseTransactionId: 5, transactionCode: 'OPN-1', source: 'OPENING', transactionDate: '2026-04-01',
  vendorName: '', packLabel: null, packQuantity: 6, quantity: 6, remainingQuantity: 6, unitCost: 10,
};
const bill = {
  id: 1, transactionCode: 'SAL-1', transactionDate: '2026-04-01', totalAmount: 100, paidAmount: 0, balanceDue: 100,
  paymentStatus: 'UNPAID', isOpeningBalance: false,
};

/** Each form is brought to a refusal; then one edit must drop the message. */
const CASES: { name: string; refuse: () => Promise<void>; edit: () => void }[] = [
  {
    name: 'SettlementEditModal',
    refuse: async () => {
      installApi({ updateSettlement: fail });
      render(<SettlementEditModal settlement={settlement} onClose={() => {}} onSaved={() => {}} />);
      click(buttonByText(/^Save/));
    },
    edit: () => setInput(el('#edit-settle-notes'), 'x'),
  },
  {
    name: 'BatchSettlementForm',
    refuse: async () => {
      installApi({ getPartyOpenBills: [bill], settleBillsBatch: fail });
      render(<BatchSettlementForm transactionType="SALE" partyId={1} partyName="A" onClose={() => {}} />);
      await waitFor(() => !buttonByText('Settle bills').disabled);
      click(buttonByText('Settle bills'));
    },
    edit: () => setInput(el('#batch-notes'), 'x'),
  },
  {
    name: 'LotPriceEditModal',
    refuse: async () => {
      installApi({
        previewLotPurchasePrice: async (p: { unitPrice: number }) => ({
          purchaseItemId: 11, oldUnitCost: 10, newUnitCost: p.unitPrice, bill: null,
        }),
        updateLotPurchasePrice: fail,
      });
      render(<LotPriceEditModal lot={lot} baseUnit="PCS" onClose={() => {}} onSaved={() => {}} />);
      setInput(el('input[aria-label="Purchase price"]'), '12');
      await waitFor(() => !buttonByText(/^Save/).disabled);
      click(buttonByText(/^Save/));
    },
    edit: () => setInput(el('input[aria-label="Purchase price"]'), '13'),
  },
  {
    name: 'OpeningQtyEditModal',
    refuse: async () => {
      installApi({
        previewOpeningLotQuantity: async (p: { quantity: number }) => ({
          oldQuantity: 6, newQuantity: p.quantity, consumed: 0, oldStock: 6, newStock: p.quantity, valueChange: 0,
        }),
        updateOpeningLotQuantity: fail,
      });
      render(<OpeningQtyEditModal lot={lot} baseUnit="PCS" onClose={() => {}} onSaved={() => {}} />);
      setInput(el('input[aria-label="Opening quantity"]'), '4');
      await waitFor(() => !buttonByText(/^Save/).disabled);
      click(buttonByText(/^Save/));
    },
    edit: () => setInput(el('input[aria-label="Opening quantity"]'), '3'),
  },
  {
    name: 'SetStockDialog',
    refuse: async () => {
      installApi({
        previewSetItemStock: {
          adjustmentId: null, delta: 2, previousStock: 5, newStock: 7, unitCost: 1, valueChange: 2, options: [],
        },
        setItemStock: fail,
      });
      render(
        <SetStockDialog isOpen item={{ itemId: 1, name: 'Pen', currentStock: 5, baseUnit: 'PCS' }} onClose={() => {}} />
      );
      await waitFor(() => !buttonByText('Save stock').disabled);
      click(buttonByText('Save stock'));
    },
    edit: () => setInput(el('#setstock-notes'), 'x'),
  },
  {
    name: 'ReturnFormCustomer',
    refuse: async () => {
      installApi({});
      render(<ReturnFormCustomer />);
      click(buttonByText('Record Return'));
    },
    edit: () => setInput(el('#ret-reason'), 'x'),
  },
  {
    name: 'ReturnFormVendor',
    refuse: async () => {
      installApi({});
      render(<ReturnFormVendor />);
      click(buttonByText('Record Vendor Return'));
    },
    edit: () => setInput(el('#vret-reason'), 'x'),
  },
  {
    name: 'NewPurchasePage',
    refuse: async () => {
      installApi({ getNextPurchaseCode: 'PUR-1', listParties: [] });
      render(<NewPurchasePage />);
      await flush();
      press(window, 'Enter', { ctrlKey: true });
    },
    edit: () => setInput(el('#purchase-date'), '2026-04-01'),
  },
  {
    name: 'NewSalePage',
    refuse: async () => {
      installApi({ getNextSaleCode: 'SAL-1', listParties: [] });
      render(<NewSalePage />);
      await flush();
      press(window, 'Enter', { ctrlKey: true });
    },
    edit: () => setInput(el('#sale-date'), '2026-04-01'),
  },
];

const alerts = () => Array.from(document.querySelectorAll('[role="alert"]'), (a) => a.textContent).join('');

describe('a refusal message goes away on the next edit', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    __resetHotkeys();
  });

  it.each(CASES)('$name', async ({ refuse, edit }) => {
    await refuse();
    await flush(20);
    expect(alerts(), bodyText()).not.toBe('');
    edit();
    await flush();
    expect(alerts()).toBe('');
  });
});
