import React from 'react';
import { clean, displayDate, type PrintShop } from './BillPrintDocument';

/** The bill's shop band (name centred, date on the right) for the list and ledger documents. */
export const ShopBand: React.FC<{ shop: PrintShop; date: string }> = ({ shop, date }) => {
  const name = clean(shop.shopName);
  const address = clean(shop.address);
  const phone = clean(shop.phone);
  const taxId = clean(shop.taxId);
  return (
    <header className="print-shop">
      <div />
      <div className="print-shop-main">
        {name && <h1 data-testid="print-shop-name">{name}</h1>}
        {address && <div>{address}</div>}
        {(phone || taxId) && (
          <div className="print-shop-contact">
            {[phone && `Ph: ${phone}`, taxId && `GSTIN: ${taxId}`].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
      <div className="print-shop-date" data-testid="print-date">
        <span className="print-label">Date</span> {displayDate(date)}
      </div>
    </header>
  );
};
