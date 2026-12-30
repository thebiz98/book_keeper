import React from 'react';
import { formatINR } from '@/lib/money';
import { isService } from '@/lib/itemKind';
import { STOCK_EPS } from '@/components/common/StockStatusBadge';
import type { ItemSearchResult } from '@/types';
import { clean, fmtQty, type PrintShop } from './BillPrintDocument';
import { ShopBand } from './ShopBand';

/** The optional columns of a stock list. Cost and profit are never an option. */
export interface ItemListFields {
  salePrice: boolean;
  mrp: boolean;
  category: boolean;
  status: boolean;
  lowStockLevel: boolean;
}

export interface ItemListDocumentProps {
  shop: PrintShop;
  title: 'Low stock list' | 'Stock list';
  /** YYYY-MM-DD */
  date: string;
  rows: ItemSearchResult[];
  fields: ItemListFields;
  /** Typed "Required" quantity by item id; null / absent = no column, a missing entry prints blank. */
  required?: Map<number, number | null> | null;
}

const NONE = '—';

const quantity = (n: number, unit: string): string => [fmtQty(n), clean(unit)].filter(Boolean).join(' ');

/** The states of StockStatusBadge; low is the server's flag only. */
function stockStatus(item: ItemSearchResult): string {
  if (item.currentStock <= STOCK_EPS) return 'Out of Stock';
  return item.isLowStock ? 'Low Stock' : 'In Stock';
}

interface Column {
  key: string;
  head: string;
  right?: boolean;
  cell: (item: ItemSearchResult) => string;
}

function columns(fields: ItemListFields, required: ItemListDocumentProps['required']): Column[] {
  const all: (Column | false)[] = [
    {
      key: 'qty',
      head: 'Quantity',
      right: true,
      cell: (i) => (isService(i) ? NONE : quantity(i.currentStock, i.baseUnit)),
    },
    fields.salePrice && { key: 'price', head: 'Sale price', right: true, cell: (i) => formatINR(i.defaultSalePrice) },
    fields.mrp && { key: 'mrp', head: 'MRP', right: true, cell: (i) => (i.mrp == null ? NONE : formatINR(i.mrp)) },
    fields.category && { key: 'category', head: 'Category', cell: (i) => clean(i.category) || NONE },
    fields.status && { key: 'status', head: 'Status', cell: (i) => (isService(i) ? NONE : stockStatus(i)) },
    fields.lowStockLevel && {
      key: 'level',
      head: 'Low stock level',
      right: true,
      // A level of 0 means the alert is off.
      cell: (i) =>
        isService(i) || !(i.lowStockThreshold > 0) ? NONE : quantity(i.lowStockThreshold, i.baseUnit),
    },
    !!required && {
      key: 'required',
      head: 'Required',
      right: true,
      cell: (i) => {
        const n = required.get(i.itemId);
        return n == null || Number.isNaN(n) ? '' : quantity(n, i.baseUnit);
      },
    },
  ];
  return all.filter((c): c is Column => !!c);
}

/** Stock list / low stock list for a supplier or anyone else. Styling: `.print-sheet` in index.css. */
export const ItemListDocument: React.FC<ItemListDocumentProps> = ({ shop, title, date, rows, fields, required }) => {
  const cols = columns(fields, required);
  return (
    <div className="print-sheet" data-testid="item-list-doc">
      <ShopBand shop={shop} date={date} />
      <div className="print-meta">
        <div />
        <div className="print-caption">{title}</div>
        <div />
      </div>
      <table className="print-grid" data-dense={cols.length > 4 ? true : undefined}>
        <colgroup>
          <col className="print-col-num" />
          <col />
          {cols.map((c) => (
            <col key={c.key} className={`print-col-${c.key}`} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th className="print-num">#</th>
            <th>Item</th>
            {cols.map((c) => (
              <th key={c.key} className={c.right ? 'print-right' : undefined}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((item, n) => (
            <tr key={item.itemId} data-testid="print-row">
              <td className="print-num">{n + 1}</td>
              <td className="print-item-name">{item.name}</td>
              {cols.map((c) => (
                <td key={c.key} data-col={c.key} className={c.right ? 'print-right' : undefined}>
                  {c.cell(item)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default ItemListDocument;
