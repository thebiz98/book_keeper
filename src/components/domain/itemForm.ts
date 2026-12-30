import { parseOptional } from './formUtils';

/** Item form fields shared by the edit drawer and the quick-create modal. */
export type ItemField =
  | 'name'
  | 'baseUnit'
  | 'mrp'
  | 'defaultSalePrice'
  | 'initialStock'
  | 'initialCost'
  | 'lowStockThreshold'
  | 'serviceCost'
  | 'components';

/** Backend ValidationError `details.field` -> form field. Category/barcode are not in the item UI (D5). */
export const FIELD_MAP: Record<string, ItemField> = {
  name: 'name',
  base_unit: 'baseUnit',
  mrp: 'mrp',
  default_sale_price: 'defaultSalePrice',
  initial_stock: 'initialStock',
  initial_cost: 'initialCost',
  low_stock_threshold: 'lowStockThreshold',
  service_cost: 'serviceCost',
};

export type ItemFormErrors = Partial<Record<ItemField, string>>;

export interface ItemFormInput {
  name: string;
  baseUnit: string;
  mrp: string;
  price: string;
  lowStock: string;
  initialStock: string;
  initialCost: string;
  /** Service form only (FR-36). */
  serviceCost?: string;
  componentQtys?: string[];
}

export type ItemFormMode =
  /** Edit drawer: stock fields are not part of the form. */
  | 'edit'
  /** Create drawer: opening stock is optional, cost required when stock is entered. */
  | 'create'
  /** Quick create on New Sale: stock and purchase price are both required. */
  | 'quick-stock'
  /** Quick create on New Purchase: no stock fields. */
  | 'quick'
  /** Service create / edit (FR-36): no stock, bundles or low stock level; optional Service cost. */
  | 'service';

export interface ItemFormValues {
  mrp: number | null;
  price: number;
  lowStock: number;
  stock: number | null;
  cost: number | null;
  serviceCost: number | null;
}

/** Validate the item fields; returns the errors and, when clean, the parsed numbers. */
export function validateItemForm(
  input: ItemFormInput,
  mode: ItemFormMode
): { errors: ItemFormErrors; values: ItemFormValues | null } {
  const errs: ItemFormErrors = {};
  const mrpVal = parseOptional(input.mrp);
  const priceVal = parseOptional(input.price);
  const stockVal = parseOptional(input.initialStock);
  const costVal = parseOptional(input.initialCost);
  const lowVal = parseOptional(input.lowStock);

  // Required, format and simple range checks only (DD-56, DD-97), worded as the backend's refusals.
  // Rules that need stored data (duplicate names, stock) stay in the backend (see FIELD_MAP).
  const notNumber = (v: number | null) => v !== null && !Number.isFinite(v);
  const negative = (v: number | null) => v !== null && v < 0;
  const service = mode === 'service';
  if (!input.name.trim()) errs.name = 'Item name is required';
  if (!input.baseUnit.trim()) errs.baseUnit = 'Base unit is required';
  if (priceVal === null || !Number.isFinite(priceVal)) errs.defaultSalePrice = 'Enter a sale price';
  else if (priceVal < 0) errs.defaultSalePrice = 'Sale price must be a number that is 0 or more';
  if (!service && notNumber(lowVal)) errs.lowStockThreshold = 'Enter a number for the low stock level';
  else if (!service && negative(lowVal)) errs.lowStockThreshold = 'Low stock level must be a number that is 0 or more';
  const svcCostVal = parseOptional(input.serviceCost ?? '');
  if (service && notNumber(svcCostVal)) errs.serviceCost = 'Enter a number (leave empty for none)';
  else if (service && negative(svcCostVal)) errs.serviceCost = 'Service cost must be a number that is 0 or more';
  if (!service && notNumber(mrpVal)) errs.mrp = 'Enter a number (leave empty for none)';
  else if (!service && mrpVal !== null && mrpVal <= 0) errs.mrp = 'MRP must be greater than 0 (leave it empty for no MRP)';
  if (service && input.componentQtys?.some((q) => notNumber(parseOptional(q)))) {
    errs.components = 'Enter a number for the component quantity';
  }
  if (mode === 'create') {
    if (notNumber(stockVal)) errs.initialStock = 'Enter a number';
    if (notNumber(costVal)) errs.initialCost = 'Enter a number';
    if (stockVal !== null && costVal === null) errs.initialCost = 'Enter the cost of the opening stock';
  } else if (mode === 'quick-stock') {
    if (stockVal === null || !Number.isFinite(stockVal)) errs.initialStock = 'Enter the stock on hand';
    if (costVal === null || !Number.isFinite(costVal)) errs.initialCost = 'Enter the purchase price';
  }
  if (mode === 'create' || mode === 'quick-stock') {
    if (negative(stockVal)) errs.initialStock = 'Opening stock must be a number that is 0 or more';
    // The cost is only used (and checked by the backend) when there is stock to value.
    if (stockVal !== null && stockVal !== 0 && negative(costVal)) errs.initialCost = 'Purchase price must be 0 or more';
  }
  if (Object.keys(errs).length > 0) return { errors: errs, values: null };
  return {
    errors: errs,
    values: {
      // A service shows neither MRP nor low stock level: text left from Physical must not be sent.
      mrp: service && !(mrpVal !== null && mrpVal > 0) ? null : mrpVal,
      price: priceVal as number,
      lowStock: lowVal === null || (service && !(lowVal >= 0)) ? 5 : lowVal,
      stock: stockVal,
      cost: costVal,
      serviceCost: svcCostVal,
    },
  };
}
