# UI Low-Level Design (LLD): Book Keeper
**System:** Offline-First Retail Accounting & Inventory Management Desktop Application  
**Target Environment:** Windows Desktop (Tauri v2 + React 19 + TypeScript + Tailwind CSS)  
**Parent Documents:** [High-Level Design (HLD)](book_keeper_HLD.md) | [UI/UX Specification](book_keeper_UI_UX_Specification.md) | [Backend LLD](book_keeper_LLD.md) | [Design Decisions](DESIGN_DECISIONS.md)  
**Status:** Approved Low-Level Design Baseline (rev. 2026-11-21 alignment)  

---

## 1. Executive Summary & Architectural Decisions

This document details the Low-Level Design (LLD) for the Book Keeper user interface. In accordance with architectural decisions:
1. **Component-First Methodology:** All reusable base primitives (atoms), retail molecules, and domain organisms are engineered and styled prior to page assembly.
2. **Custom Lightweight Components:** Zero reliance on heavy third-party UI component libraries; all primitives are custom-built with React, TypeScript, Tailwind CSS, and Lucide Icons for high rendering velocity and tight keyboard ergonomics.
3. **Dual Theme Architecture (Light & Dark Modes from Day 1):** Built on Tailwind's `class` dark mode strategy with high-contrast slate/zinc neutrals, maintaining crisp legibility in both bright shop environments and low-light evening counters.
4. **Mock Data Abstraction Layer (thin fixtures, DD-27):** Complete decoupling of the UI from Tauri IPC via a typed `ApiClient` interface, enabling immediate in-browser development (`npm run dev`) and UI testing against seeded retail stationery datasets.
5. **Strict Keyboard Ergonomics:** Global hotkey management (`F1`–`F6`, `Ctrl+F`, `Alt+B`, `Alt+C`, `Alt+V`, `Ctrl+B`, `Ctrl+Enter`, `Esc`) and automated sequential focus looping for rapid counter billing.
6. **Single IPC Boundary:** Frontend types are camelCase; `src/api/ipc.ts` (`invokeCmd`) is the only place that converts to/from the backend's snake_case. The mock client is a thin fixture provider for UI work (DD-27): it serves seed data and matches the IPC contract shapes, but does not re-implement business rules; behaviour is verified against the Rust backend.

---

## 2. Directory & Modular Code Structure

```text
src/
├── api/                             # Abstract API Layer & IPC Bridge
│   ├── client.ts                    # Unified ApiClient interface
│   ├── index.ts                     # Runtime factory (returns Mock or Tauri client)
│   ├── mock/                        # Mock API Implementation & Seed Datasets
│   │   ├── seedData.ts              # 160+ stationery items, parties, lots, bills
│   │   └── mockClient.ts            # In-memory reactive state implementation
│   └── tauri/                       # Native Tauri v2 IPC Implementation
│       └── tauriClient.ts           # invoke() wrappers matching Rust commands
│
├── types/                           # Shared Domain & API TypeScript Contracts
│   ├── domain.ts                    # Item, Bundle, Party, Transaction models
│   ├── api.ts                       # Payloads, Filter query DTOs, Responses
│   └── theme.ts                     # Theme and layout types
│
├── styles/                          # Global Styles & Design Tokens
│   ├── index.css                    # Tailwind directives & CSS custom variables
│   └── tokens.ts                    # Semantic constants (colors, hotkey codes)
│
├── hooks/                           # Custom React Hooks
│   ├── useGlobalHotkeys.ts          # Desktop-wide shortcut listener
│   ├── useSequentialFocus.ts        # Focus-ring engine for billing row
│   ├── useTheme.ts                  # Light/Dark mode state & persistence
│   └── useDebounce.ts               # Search typeahead debounce helper
│
├── store/                           # Global Client State (Zustand)
│   ├── useThemeStore.ts             # Theme mode ('light' | 'dark')
│   ├── useAppStore.ts               # Shop profile, live drawer, active route
│   └── useCartStore.ts              # Active sale/purchase bill drafts
│
├── components/
│   ├── ui/                          # Tier 1: Base UI Primitives (Atoms)
│   │   ├── Button.tsx               # Primary, secondary, ghost, hotkey pill
│   │   ├── TextInput.tsx            # Clearable, autoSelectOnFocus, error state
│   │   ├── NumericInput.tsx         # Precision digits, min/max limits
│   │   ├── Select.tsx               # Accessible keyboard dropdown
│   │   ├── Combobox.tsx             # Filterable typeahead combobox
│   │   ├── Badge.tsx                # Semantic status badges
│   │   ├── Modal.tsx                # Accessible dialog with backdrop & trap
│   │   ├── Drawer.tsx               # Slide-over inspector panel
│   │   ├── Table.tsx                # Dense desktop table primitives (sticky header, scroll modes)
│   │   ├── Card.tsx                 # Bordered desktop surface container
│   │   ├── Tabs.tsx                 # Tab list & panels
│   │   └── Tooltip.tsx              # Lightweight hover tooltip
│   │
│   ├── common/                      # Tier 2: Business & Retail Molecules
│   │   ├── CurrencyDisplay.tsx      # ₹ format (en-IN), tabular-nums, color modes
│   │   ├── QuantityInput.tsx        # Base unit badge & bundle multiplier preview
│   │   ├── StockStatusBadge.tsx     # Healthy, Low (< 5), Out of stock
│   │   ├── PaymentStatusBadge.tsx   # PAID, PARTIAL, UNPAID badges
│   │   ├── HotkeyBadge.tsx          # Key styling ([Enter], [F2], [Alt+B])
│   │   ├── DateRangePicker.tsx      # Quick presets (Today, 7D, Month, Year)
│   │   └── ConfirmDialog.tsx        # Standard confirmation modal
│   │
│   ├── domain/                      # Tier 3: Complex Organisms & Engines
│   │   ├── RapidBillingRow.tsx      # Sequential focus counter billing row
│   │   ├── CartTable.tsx            # Bill line-items table with delete shortcut
│   │   ├── SaleSummaryModal.tsx     # Pre-commit payment dialog + post-commit result view
│   │   ├── BundleCreationModal.tsx  # Dynamic packaging suggestions & multiplier
│   │   ├── ItemSearchTypeahead.tsx  # FTS5 instant search dropdown
│   │   ├── PartySelector.tsx        # Customer/Vendor select with balance pill
│   │   ├── SettlementModal.tsx      # FIFO bill payment clearing modal
│   │   ├── StockAdjustmentModal.tsx # Damaged/expired stock write-off modal
│   │   ├── SetStockDialog.tsx       # Set stock on hand / add unrecorded stock
│   │   ├── lotCost.ts               # latestLotCost, estimateFifoCost helpers
│   │   └── DataTable.tsx            # Generic table with search, filter & pagination
│   │
│   └── layout/                      # Global Desktop Shell
│       ├── AppShell.tsx             # Master desktop container
│       ├── Header.tsx               # Shop title, Date, Live Drawer, DB state
│       ├── Sidebar.tsx              # Navigation with F1-F6 key badges
│       └── HotkeyBar.tsx            # Contextual bottom shortcut legend
│
└── pages/                           # Tier 4: Page Views
    ├── DashboardPage.tsx            # F1: KPI cards, Recent Transactions, Low Stock Pane
    ├── NewSalePage.tsx              # F2: Rapid Counter Billing & Cart
    ├── NewPurchasePage.tsx          # F3: Inward Stock Batch Entry
    ├── InventoryPage.tsx            # F6: Item Master, Lot Inspector & Bundles
    ├── CreditDuesPage.tsx           # Khata Ledger (Customer & Vendor Dues)
    ├── SalesHistoryPage.tsx         # Invoice Audit Log & Returns
    ├── PurchaseHistoryPage.tsx      # Inward Lots Audit Log
    ├── ReturnsAdjustmentsPage.tsx   # Customer/Vendor Returns & Corrections
    ├── ReportsPage.tsx              # P&L, Inventory Valuation, Cash Flow
    ├── PartiesPage.tsx              # Customer & Supplier Directory
    └── SettingsPage.tsx             # Shop Profile, Backup to USB, Restore from backup, Integrity
    # (Items import dialog lives on InventoryPage; MigrationPage / VedBill deferred to v2 and removed)
```

---

## 3. Design System & Styling Architecture (Light & Dark Mode)

### 3.1 Design Principles for Retail Desktop
1. **Compact Retail Density:** Default padding of `py-1.5 px-3`, compact font sizing (`text-sm`, `text-xs`), and tight margins to maximize on-screen transaction visibility.
2. **Tabular Numerics:** All currency, quantities, and timestamps enforce `tabular-nums font-mono` to prevent jitter during real-time updates and maintain vertical alignment in tables.
3. **High-Contrast Dark Mode:** Avoiding pitch-black backgrounds; using rich slate/zinc layers (`slate-950` shell, `slate-900` surfaces, `slate-800` borders) for eye comfort during long shifts.
4. **Sticky table headers (FR-10 rev., DD-43)** come from the shared `Table`; screens do not implement their own.

### 3.2 Semantic Color Tokens Across Themes

| Semantic Token | Light Mode | Dark Mode | Retail Meaning |
| :--- | :--- | :--- | :--- |
| **Shell Background** | `bg-slate-100` | `bg-slate-950` | Desktop canvas background |
| **Surface / Card** | `bg-white` | `bg-slate-900` | Panels, tables, modal bodies |
| **Border / Divider** | `border-slate-200` | `border-slate-800` | Crisp container dividers |
| **Primary Text** | `text-slate-900` | `text-slate-100` | Product names, headings |
| **Muted Text** | `text-slate-500` | `text-slate-400` | Labels, categories, units |
| **Accent / Focus** | `blue-600 / ring-blue-500`| `blue-500 / ring-blue-400`| Active input focus & primary CTA |
| **Status: Success** | `bg-emerald-50 text-emerald-700 border-emerald-200` | `bg-emerald-950/60 text-emerald-300 border-emerald-800` | `PAID`, healthy stock, cash inflow |
| **Status: Warning** | `bg-amber-50 text-amber-700 border-amber-200` | `bg-amber-950/60 text-amber-300 border-amber-800` | `PARTIAL`, low stock (`< 5`), due alerts |
| **Status: Danger** | `bg-rose-50 text-rose-700 border-rose-200` | `bg-rose-950/60 text-rose-300 border-rose-800` | `UNPAID`, out of stock, cash outflow |

---

## 4. Keyboard Navigation & Sequential Focus Engine

### 4.1 Global Hotkey Engine (`useGlobalHotkeys`)
* Intercepts `keydown` events at the `window` level.
* Prevents collision when focused inside inputs, unless the shortcut uses `Alt`, `Ctrl`, or is an explicit function key (`F1`–`F6`).
* Global registry mapping:
  - `F1`: Navigate to Dashboard
  - `F2`: Navigate to New Sale (auto-focuses Item Search)
  - `F3`: Navigate to New Purchase
  - `F4` / `Ctrl + F`: Open Global Item Stock & Rate Lookup popover
  - `F5`: Navigate to Credit & Dues (Khata Ledger & Settle Modal)
  - `F6`: Navigate to Inventory Master
  - `Ctrl + B`: Open Backup utility in Settings
  - `Alt + B`: New bundle (billing/purchase unit selector context)
  - `Alt + C` / `Alt + V`: Inline new Customer / Vendor (sale / purchase screens; the inline form also shows Save / Cancel buttons, FR-22)
  - `Ctrl + Enter`: Complete bill (opens payment dialog on sale; records purchase on purchase screen)
  - `Esc`: Close any active modal dialog or dismiss popovers; on the payment dialog, back to the cart without saving
* No other global shortcuts exist; `HotkeyBar` and `Sidebar` badges render from this single registry.

### 4.2 Counter Billing Sequential Focus Engine (`useSequentialFocus`)
The rapid counter billing workflow operates via an explicit ref cycle:

```mermaid
sequenceDiagram
    autonumber
    actor User as Shopkeeper
    participant Search as Item Search Input
    participant Qty as Quantity Input
    participant Bundle as Unit/Bundle Selector
    participant Rate as Selling Rate Input
    participant Cart as Cart Table

    User->>Search: Types 2-3 chars or scans barcode
    User->>Search: Presses [Enter] on selected match
    Note over Search,Qty: Item details & price populated
    Search->>Qty: Automated focus transition
    User->>Qty: Enters quantity (defaults to 1) + presses [Enter]
    Qty->>Bundle: Automated focus transition
    User->>Bundle: Selects Unit or Bundle + presses [Enter]
    Bundle->>Rate: Automated focus transition
    User->>Rate: Reviews/edits rate + presses [Enter]
    Rate->>Cart: Line commits to Cart Table (same item+unit+rate merges qty)
    Cart->>Search: Cursor resets to Search Input for next item
    User->>Search: [Enter] on empty search (or Ctrl+Enter)
    Search->>Cart: Opens Payment dialog (nothing saved yet)
```

* **Inline Packaging Shortcut (`Alt + B`):** While focused on the Bundle selector, pressing `Alt + B` immediately opens `BundleCreationModal` without abandoning the current transaction; the new bundle is auto-selected and its price pre-fills Rate.
* **Complete Bill (`Enter` on empty search or `Ctrl + Enter`):** opens `SaleSummaryModal` in **payment** mode. Only on `Enter` inside that dialog is `createSale` invoked. Disabled when the cart is empty.
* **Unit default:** base unit, or the unit last used for that item in the current session.

---

## 5. Component Taxonomy & TypeScript Interface Specifications

### 5.1 Tier 1: Base UI Primitives (`src/components/ui/`)

#### 1. `Button`
```typescript
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  hotkey?: string;                     // e.g. "F2", "Ctrl+Enter", "Esc"
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}
```
* **Behaviors:** Accessible focus ring, dark mode variants, automatically renders `<HotkeyBadge>` in the button's right accessory slot when `hotkey` is provided.

#### 2. `TextInput` & `NumericInput`
```typescript
interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  autoSelectOnFocus?: boolean;         // When true, select() on focus for fast replacement
  prefixIcon?: React.ReactNode;
  suffixAction?: React.ReactNode;      // Clear button or hotkey badge
  allowNegative?: boolean;             // type="number" only: a leading "-" can be typed. Default true (DD-101)
}

interface NumericInputProps extends Omit<TextInputProps, 'onChange'> {
  value: number;
  onChange: (val: number) => void;
  onBlank?: (blank: boolean) => void;  // Blank is not 0: see below
  allowDecimals?: boolean;
  min?: number;
  max?: number;
}
```
* `TextInput type="number"` renders a text box with `inputMode="decimal"`, drops `min`, `max` and `step`, and filters what is typed or pasted through `src/lib/numberText.ts` (DD-101). `NumericInput` allows `-` only when it has no `min` or a negative one.
* Without `onBlank`, a blank or lone `.` in a `NumericInput` sends 0, and leaving the box shows the minimum or 0. With `onBlank`, it calls `onBlank(true)` instead of `onChange`, and the box stays blank. A number calls `onBlank(false)`, then `onChange`. Leaving the box blank shows "Enter a number"; typing hides it. The caller holds the blank flag, blocks Save with it, and clears the flag when it resets the value. Used by `SetStockDialog`, `OpeningQtyEditModal` and `LotPriceEditModal` (DD-101).
* **`NumberBox`** (`src/components/ui/NumberBox.tsx`): an unstyled text box for a value kept as a number, with the same filter. Props: the input attributes except `type`, plus `value: number | null`, `onChange(value: number | null)`, `blankZero?` (show 0 as empty) and `allowNegative?` (default false). It holds the typed text, so `0.` and `12.` survive. Used by `QuantityInput`, the bill edit tables and paid box, the New Purchase paid amount and added charge lines.

#### 3. `Select` & `Combobox`
```typescript
interface ComboboxOption<T = string | number> {
  value: T;
  label: string;
  sublabel?: string;
  badge?: React.ReactNode;
}

interface ComboboxProps<T> {
  options: ComboboxOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  placeholder?: string;
  onSearchChange?: (query: string) => void;
  renderOption?: (option: ComboboxOption<T>) => React.ReactNode;
}
```

#### 4. `Modal` & `Drawer`
```typescript
interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  defaultConfirmAction?: () => void;   // Triggered on Enter if focused outside inputs
}
```
* **Behaviors:** Built-in portal rendering, `Escape` key listener, focus trap returning to previous active element on close.

#### 5. `Table`
```typescript
// Compound desktop table components:
// <Table dense scroll="fill">
//   <TableHeader><TableRow><TableHead align="left">Name</TableHead></TableRow></TableHeader>
//   <TableBody><TableRow><TableCell align="right font-mono">₹120.00</TableCell></TableRow></TableBody>
// </Table>
type TableScroll = 'bounded' | 'fill' | 'page' | 'none';
interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  dense?: boolean;
  scroll?: TableScroll;          // default 'bounded'
  containerClassName?: string;   // extra classes on <div data-table-scroll>
}
```
* The header cells are sticky (`position: sticky; top: 0; z-index: 10`) with an opaque background (`bg-slate-50` / `dark:bg-slate-800`) and a 1px bottom line drawn as an inset box-shadow, because `border-collapse` borders do not travel with sticky cells. (Shipped: `border-collapse` + sticky `th`; row lines stay on `tr`.)
* The four modes:
  * `'bounded'`: the container is `overflow-auto max-h-[60vh]` and scrolls by itself.
  * `'fill'`: `overflow-auto flex-1 min-h-0`; fills a flex-column parent of bounded height. Used by full-page lists.
  * `'page'`: no own scroll box (`overflow-visible`); the header sticks to the nearest scrolling ancestor (drawer or modal body). No horizontal scroll.
  * `'none'`: `overflow-x-auto`, header **not** sticky. Used for tables nested in an expanded row of another table.
* Never put `overflow-*` on an element between `<th>` and `[data-table-scroll]`.
* A full-page list needs the chain: page root `h-full min-h-0 flex flex-col` -> card `flex-1 min-h-[240px] flex flex-col overflow-hidden` -> `Table scroll="fill"`.
* `DataTable` passes `scroll` through and adds no scroll container of its own.
* `ImportItemsDialog` tables keep their own `max-h-44 overflow-auto` box with `sticky top-0` opaque headers (already compliant).

#### 6. `FormActions` (FR-22, DD-44)
```typescript
interface FormActionsProps {
  onSave: () => void;            // click on Save
  onCancel: () => void;          // click on Cancel
  saveLabel?: string;            // default 'Save'
  cancelLabel?: string;          // default 'Cancel'
  isSubmitting?: boolean;        // Save shows spinner + disabled; Cancel disabled
  canSave?: boolean;             // default true; false => Save disabled (required fields empty)
  saveHotkey?: string;           // badge, default 'Enter'
  cancelHotkey?: string;         // badge, default 'Esc'
  size?: 'xs' | 'sm' | 'md';     // default 'sm'
  className?: string;
}
function enterToSubmit(submit: () => void): (e: React.KeyboardEvent) => void;
```
* Renders `<div data-form-actions class="flex items-center justify-end gap-2">` containing Cancel (`variant="outline"`, `type="button"`) and then Save (`variant="primary"`, `type="button"`).
* `enterToSubmit` is attached to the `onKeyDown` of the wrapper around the form fields. Plain Enter or Ctrl+Enter submits.
* It ignores keys when `defaultPrevented`, `repeat`, Shift, or Alt is set, and when the target is a TEXTAREA, SELECT or BUTTON.
* A field marked `data-enter-submit="off"` swallows Enter without submitting. Use this for scanner barcode fields.
* All quick-create forms (new customer/vendor, new bundle, and later new expense type and new charge type) use it.

---

### 5.2 Tier 2: Specialized Retail Molecules (`src/components/common/`)

#### 1. `CurrencyDisplay`
```typescript
interface CurrencyDisplayProps {
  amount: number;
  currencySymbol?: string;             // Defaults to '₹'
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  colored?: boolean;                   // Green for positive, Red for negative
  showSign?: boolean;
  className?: string;
}
```
* **Formatting:** Uses `Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 })` combined with `tabular-nums font-mono`.

#### 2. `QuantityInput`
```typescript
interface QuantityInputProps {
  quantity: number;
  onChange: (qty: number) => void;
  baseUnit: string;                    // e.g. "PCS"
  unitsPerBundle?: number;             // e.g. 10 (multiplier)
  bundleName?: string;                 // e.g. "Box"
  maxStock?: number;                   // Available stock for validation
}
```
* Displays live multiplier hint: `E.g., 2 Boxes × 10 = 20 PCS`.
* The box is a `NumberBox`: blank means 0, which the caller refuses with its own message. There are no `min` or `allowDecimals` props (DD-101).

#### 3. `StockStatusBadge`
```typescript
interface StockStatusBadgeProps {
  currentStock: number;
  isLowStock: boolean;                 // strictly < 5 base units
  baseUnit: string;
}
```
* Status:
  - `currentStock === 0`: Danger badge (`Out of Stock`)
  - `isLowStock === true`: Warning badge (`Low Stock: {currentStock} {unit}`)
  - Normal: Emerald badge (`{currentStock} {unit}`)

#### 4. `PaymentStatusBadge`
```typescript
interface PaymentStatusBadgeProps {
  status: 'PAID' | 'PARTIAL' | 'UNPAID';
  balanceDue?: number;
}
```

---

### 5.3 Tier 3: Domain Organisms (`src/components/domain/`)

#### 1. `RapidBillingRow`
* Sequential focus container holding:
  1. `ItemSearchTypeahead` (input ref #1)
  2. `StockIndicatorPill` (visual readout of selected item)
  3. `NumericInput` for Quantity (input ref #2, default `1`)
  4. `Select` for Unit/Bundle (input ref #3, `Alt+B` listener)
  5. `NumericInput` for Rate (input ref #4)
  6. `Button` for Add Item (`Enter` trigger)
* Validates stock before appending: `existing cart base qty for this item + new base qty <= available` (aggregate across lines, base units, EPS 1e-9). Shows the inline Negative Stock Alert and keeps focus on Qty when it fails. Purchase screen skips this check.
* Rejects qty ≤ 0 and rate < 0.

#### 2. `SaleSummaryModal` (Payment dialog → Result view)
* **Payment mode** (opened before anything is saved):
  - Prominent **Grand Total (₹)** in hero typography (`text-3xl font-bold font-mono`).
  - Status selector `PAID` (default) / `PARTIAL` / `UNPAID`; `PARTIAL`/`UNPAID` require a selected customer (inline `Alt + C` to create one).
  - Auto-focused **Cash Received (₹)** numeric input (prefilled with total for PAID; disabled and 0 for UNPAID).
  - Live calculation: $\text{Change} = \max(0, \text{Cash} - \text{Total})$ for PAID; $\text{Balance Due} = \text{Total} - \text{Cash}$ for PARTIAL.
  - Validation mirrors the backend cross-check (PAID ⇒ cash ≥ total; PARTIAL ⇒ 0 < cash < total). Color-coded: Emerald when valid, Rose otherwise.
  - `Enter` invokes `createSale({ paymentStatus, paidAmount: cash, … })`; errors (e.g. stock changed) are shown inline and the dialog stays in payment mode. `Esc` returns to the cart with nothing saved.
* **Result mode** (after success): bill code, customer, total, paid, balance due, change (from `SaleSummaryResponse`). `Enter` or `Space` closes, resets the bill, refreshes the next sale code, and focuses Item Search.

#### 3. `BundleCreationModal`
* Triggered from billing unit selector via `Alt + B` or from Item Master.
* Features **dynamic self-learning packaging suggestions** querying historical `(bundle_name, units_per_bundle)` pairs:
  - As the user types `B...`, suggestions appear: `Box (10 units)`, `Box (20 units)`, `Box (50 units)`.
  - Selecting an option auto-fills both name and multiplier.
  - Validates name non-empty, multiplier > 1, prices ≥ 0.
  - Commits to SQLite `ITEM_BUNDLE` via API and auto-selects in the calling line item.
  - In Item Master the same modal edits an existing bundle (`updateBundle`, any field incl. multiplier); delete calls `deleteBundle` (always allowed). Bills keep their own pack snapshot, so neither affects history.
  - Cart and bill views display lines as `pack_quantity × pack_label = quantity base_unit` when a pack was used (e.g. `2 × Box of 10 = 20 PCS`), else `quantity base_unit`.
* Footer uses `FormActions` (Cancel / Create Bundle). Enter in any field saves, except in Bundle Name while suggestions are open (Enter applies the suggestion) and in Outer Barcode (scanner Enter is ignored). Ctrl+Enter saves anywhere. Esc cancels.

#### 4. `SettlementModal`
* Two entry modes:
  - **Single bill** (`transactionId` set): the `[Settle]` button on every open bill — Sales/Purchase History rows and the party's bill list on Credit & Dues.
  - **On account / lump sum** (`transactionId` null): `[Receive on account]` (customer) / `[Pay on account]` (vendor) on Credit & Dues; lists the party's open bills oldest first and previews how the amount will be split.
* Amount must be > 0 and ≤ outstanding (party total or bill balance); date defaults to today.

#### 5. `StockAdjustmentModal`
* Fields: item search, Adjustment Date (default today), Quantity (± base units, non-zero), Reason (`DAMAGED`, `EXPIRED`, `THEFT_LOST`, `COUNT_CORRECTION`, `UNRECORDED_STOCK` "Unrecorded stock (no purchase)"), Unit Cost (shown only for positive quantity; required when the item has no lot history — detected via `getItemLots`), Notes.
* Negative quantity validated against current stock before submit.
* Picking `UNRECORDED_STOCK` forces the Increase direction; the Decrease direction hides it. An Increase shows the valuation effect `qty x unit cost` (`data-testid="valuation-effect"`). The unit cost prefill is the cost of the lot with the highest `purchaseItemId` (`latestLotCost`, matches the backend).

#### 6. Returns forms (`ReturnsAdjustmentsPage`)
* **Customer tab:** pick a bill (search by code / customer) or choose "No receipt". Linked mode lists the bill's lines with `sold`, `already returned`, `returnable` and pre-filled rate (editable down only). Per line: qty, condition. Settlement: `REFUND` (preview "₹X credited to this bill, ₹Y cash to hand back" — a linked return only credits its own bill) or `REPLACEMENT` (linked only; returned lines keep their condition — Restockable for a colour/size swap, Damaged/Scrap for a defective unit — then an "Issue" list where any item can be searched and added with a qty, stock-checked; a non-blocking warning shows the value difference at default prices; no money step). Unlinked mode: item search, qty, rate, condition, unit cost when the item has no lot history; party optional.
* **Vendor tab:** pick a purchase bill or vendor; lines show `PURCHASE`-source lots (`getItemLots`) with remaining qty; per line qty ≤ remaining, or "FIFO" when no lot chosen. Preview of credit vs cash received.
* Result toast shows `returnCode`, `creditedAmount`, `cashRefunded`.

#### 8. `SetStockDialog`
* Props: `{ isOpen, onClose, item: { itemId, name, currentStock, baseUnit }, onDone(result) }`. Modes: "Set counted stock" (default) and "Add quantity".
* Fields: counted qty (default = current) or add qty; Date (today, max today); Unit cost (shown only when delta > 0; prefilled; "required (no lots yet)" when there are no lots); Notes.
* Preview `data-testid="set-stock-preview"`: delta > 0 "+N unit, Unrecorded stock, Adds X to stock value" (X = N x cost); delta < 0 "-N unit, Count correction, Estimated write-off about Y (oldest lots first)"; delta = 0 "No change".
* Footer: `FormActions` `[Cancel]` and `[Save stock]` (FR-22); Ctrl+Enter saves; Esc cancels; Save disabled when delta = 0.
* Set mode calls `setItemStock`; Add mode calls `createStockAdjustment({reason:'UNRECORDED_STOCK'})`. Result view (`data-testid="set-stock-result"`) shows new stock and value change, with Close.
* Entry points: Item List row action "Set stock" (PHYSICAL items only); Item edit drawer line "Stock on hand: N unit - [Set stock...]".
* ApiClient gains `setItemStock(payload: SetItemStockPayload): Promise<SetItemStockResult>`; the mock is a typed stub with no rules (DD-27).

#### 7. `PartySelector` inline create
* Name + Phone + `FormActions size="xs"` (Cancel / Save). Save is disabled while Name is empty or a create is in flight. Enter saves, Esc and Cancel close and refocus the trigger.

---

## 6. Mock API & Data Abstraction Layer

To enable rapid UI development and visual verification without compiling Rust during front-end styling:

### 6.1 Unified `ApiClient` Interface
```typescript
export interface ApiClient {
  // Dashboard
  getDashboardMetrics(): Promise<DashboardMetrics>;
  getLowStockAlerts(): Promise<LowStockItem[]>;
  getSalesPurchaseTrend(period: '7d' | '30d' | '1y'): Promise<TrendDataPoint[]>;
  getRecentTransactions(limit: number): Promise<RecentTransaction[]>;

  // Sales
  getNextSaleCode(): Promise<string>;
  createSale(payload: CreateSalePayload): Promise<SaleSummaryResponse>;
  getSalesHistory(filter: SalesHistoryFilter): Promise<PaginatedResponse<SaleHistoryRow>>;
  getSaleDetails(saleId: number): Promise<SaleDetailResponse>;

  // Purchases
  getNextPurchaseCode(): Promise<string>;
  createPurchase(payload: CreatePurchasePayload): Promise<{ purchaseId: number; transactionCode: string }>;
  getPurchasesHistory(filter: PurchaseHistoryFilter): Promise<PaginatedResponse<PurchaseHistoryRow>>;
  getPurchaseDetails(purchaseId: number): Promise<PurchaseDetailResponse>;

  // Inventory & Typeahead
  // ItemSearchResult.itemType: 'PHYSICAL' | 'SERVICE'; CreateItemPayload/UpdateItemPayload.itemType?: optional (omitted => PHYSICAL)
  searchItemsFts(query: string, limit?: number): Promise<ItemSearchResult[]>;
  getItemsCatalog(filter: ItemCatalogFilter): Promise<PaginatedResponse<ItemSearchResult>>;
  createItem(payload: CreateItemPayload): Promise<number>;            // item id
  updateItem(itemId: number, payload: UpdateItemPayload): Promise<void>;
  getItemLots(itemId: number): Promise<ItemLot[]>;
  getBundleSuggestions(): Promise<BundleSuggestion[]>;
  createBundle(payload: CreateBundlePayload): Promise<number>;        // bundle id
  updateBundle(bundleId: number, payload: UpdateBundlePayload): Promise<void>;
  deleteBundle(bundleId: number): Promise<void>;
  validateItemsImport(filePath: string): Promise<ImportValidationReport>;
  executeItemsImport(filePath: string, strategy: 'SKIP' | 'OVERWRITE' | 'ADD_STOCK'): Promise<ImportSummary>;

  // Credit & Dues
  getPartyDuesSummary(partyType: 'CUSTOMER' | 'VENDOR'): Promise<PartyDueSummary[]>;
  settleBillPayment(payload: SettlePaymentPayload): Promise<SettlementResult>;
  getPartyLedger(partyId: number): Promise<PartyLedgerView>;

  // Parties & Directory
  createParty(payload: CreatePartyPayload): Promise<number>;          // party id
  updateParty(partyId: number, payload: UpdatePartyPayload): Promise<void>;
  getParty(partyId: number): Promise<Party>;
  listParties(partyType?: 'CUSTOMER' | 'VENDOR', activeOnly?: boolean): Promise<PartyListRow[]>;
  searchParties(query: string, partyType?: 'CUSTOMER' | 'VENDOR'): Promise<PartyListRow[]>;

  // Returns & Adjustments
  getNextReturnCode(): Promise<string>;
  createCustomerReturn(payload: CustomerReturnPayload): Promise<ReturnResult>;
  createVendorReturn(payload: VendorReturnPayload): Promise<ReturnResult>;
  listReturns(filter: ReturnsFilter): Promise<PaginatedResponse<ReturnTransaction>>;
  getReturnDetails(returnId: number): Promise<ReturnDetailResponse>;
  createStockAdjustment(payload: StockAdjustmentPayload): Promise<{ adjustmentId: number; lossValue: number }>;
  setItemStock(payload: SetItemStockPayload): Promise<SetItemStockResult>;
  listStockAdjustments(itemId?: number, page?: number, limit?: number): Promise<PaginatedResponse<StockAdjustment>>;

  // Reports & Settings
  getPnLReport(fromDate: string, toDate: string): Promise<PnLReport>;
  getStockValuationReport(): Promise<StockValuationReport>;
  getCashFlowReport(fromDate: string, toDate: string): Promise<CashFlowReport>;
  backupDatabase(destinationPath: string): Promise<string>;
  listBackups(): Promise<BackupFileInfo[]>;                    // FR-60: backup folder, newest first
  previewRestore(path: string): Promise<RestorePreview>;       // backend dry run; the UI only prints it
  stageRestore(path: string): Promise<void>;                   // the app then closes; the swap runs when it is opened again
  dismissRestoreFailure(): Promise<void>;
  verifyDatabaseIntegrity(): Promise<boolean>;
  getShopSettings(): Promise<ShopSettings>;
  updateShopSettings(settings: ShopSettings): Promise<void>;
}
```
* Method names map 1:1 to the HLD §9.3 command catalog (camelCase ↔ snake_case). Shapes follow the HLD/LLD DTOs with camelCase keys. No method exists for deferred features (archive, exports, VedBill, parties import, restore).
* Errors: `invokeCmd` rejects with a typed `AppError` (`{ type, details }` per LLD §10.1); pages show `details.message` inline (validation) or as a toast.

### 6.2 Seed Dataset Profile
The `MockApiClient` provides realistic stationery shop data matching forensic findings from actual retail databases:
* 160+ items across categories (Notebooks, Pens, Adhesives, Files, Geometry, Paper).
* Items seeded with low stock (`< 5`) to test the Dashboard widget.
* Items with pre-configured packaging bundles (e.g., *Classmate Notebook: Pack of 6*, *Apsara Pencils: Box of 10*).
* Customer credit accounts with active dues for Khata settlement testing.
* Simulates network latency (30ms–50ms) to verify loading states.
* All seed items are `PHYSICAL`. The mock does not validate `itemType` (DD-27).

---

## 7. Data Fetching & Async State Management

### 7.1 Strategy
All IPC calls are asynchronous. The UI uses a lightweight custom hook pattern for data fetching to manage loading, error, and success states consistently across all pages:

```typescript
// hooks/useAsync.ts
interface AsyncState<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

function useAsync<T>(fetcher: () => Promise<T>, deps?: any[]): AsyncState<T>;
```

### 7.2 Conventions
1. **Loading States:** Every data-dependent component shows a compact inline skeleton or spinner during initial load. No full-page loading screens — the shell and navigation remain interactive.
2. **Error Boundaries:** A global `ErrorBoundary` component wraps the main workspace area. Unrecoverable render errors display a recoverable error card with a retry button. API errors are caught per-call and displayed as inline error messages or toast notifications.
3. **Optimistic Updates:** For high-frequency actions (adding items to cart, adjusting quantities), state is updated optimistically in the local Zustand store and reconciled after the IPC call resolves.
4. **Stale-While-Revalidate:** Dashboard KPIs and low-stock alerts use a SWR pattern — cached data is displayed immediately while a background refetch runs. This ensures the dashboard loads in < 50ms on subsequent visits.
5. **Debounced Search:** The `useDebounce` hook (50ms default) prevents excessive FTS5 IPC calls during rapid typing in the item search typeahead.

---

## 8. UI Implementation Roadmap (Execution Sequence)

```mermaid
gantt
    title Book Keeper UI Implementation Phases
    dateFormat  X
    axisFormat  Phase %s

    section Phase 1
    Setup, Tailwind Config, Tokens, Dark Mode Store :0, 1
    section Phase 2
    Domain Types, Mock Seed Data & MockApiClient :1, 2
    section Phase 3
    Tier 1 Base Primitives (Button, Input, Modal, Table) :2, 3
    section Phase 4
    Tier 2 Retail Molecules & Keyboard Hooks :3, 4
    section Phase 5
    Tier 3 Organisms (Shell, BillingRow, SummaryModal) :4, 5
    section Phase 6
    Tier 4 Page Assembly (12 Pages) :5, 6
    section Phase 7
    Tauri IPC Integration & Final Polish :6, 7
```

* **Step 1:** Initialize repository structure (`src/`, `components/`, `styles/`, `types/`, `api/`).
* **Step 2:** Configure Tailwind CSS with dual-theme (`class` mode), color tokens, and font settings.
* **Step 3:** Implement mock data provider and TypeScript contracts.
* **Step 4:** Build Tier 1 base primitives (`Button`, `TextInput`, `Select`, `Badge`, `Modal`, `Table`).
* **Step 5:** Build Tier 2 molecules (`CurrencyDisplay`, `QuantityInput`, `StockStatusBadge`, `PaymentStatusBadge`, hotkey hooks).
* **Step 6:** Build Tier 3 organisms (`AppShell`, `RapidBillingRow`, `CartTable`, `SaleSummaryModal`, `BundleCreationModal`, `SettlementModal`).
* **Step 7:** Assemble the 12 pages in priority order:
  1. `NewSalePage` (High-speed counter billing)
  2. `DashboardPage` (Command cockpit & low-stock widget)
  3. `NewPurchasePage` (Inward FIFO batch entry)
  4. `InventoryPage` (Catalog & lot inspector)
  5. `CreditDuesPage` (Khata ledger & settlements)
  6. `SalesHistoryPage` & `PurchaseHistoryPage`
  7. `ReturnsAdjustmentsPage`
  8. `ReportsPage` & `PartiesPage`
  9. `SettingsPage` (+ items import dialog on `InventoryPage`)
* **Step 8:** Connect Tauri v2 `invoke()` commands and verify production builds.

### v1.1 live search (feat/live-search-low-stock, v4)
* New shared pieces: `useLiveSearch` (`src/hooks/useLiveSearch.ts`), `LiveSearchTypeahead` (`src/components/common/LiveSearchTypeahead.tsx`, optional `onCreate`), `LowStockLevelCell` (removed 2026-11-26, FR-50: replaced by `LowStockLevelField` in `ItemDetailsDrawer`, Edit → Save / Cancel). `ItemSearchTypeahead` wraps `LiveSearchTypeahead`. `StockStatusBadge` takes optional `lowStockThreshold` (tooltip/aria); the flag is the server flag.
* ApiClient: `updateItemLowStockThreshold(itemId, threshold)`; `lowStockThreshold` on `ItemSearchResult`, `LowStockItem`, create/update payloads.
* Convention: every search field uses `useLiveSearch`; debounce 50 ms for typeaheads (`TYPEAHEAD_DEBOUNCE_MS`), 150 ms for lists (`LIST_SEARCH_DEBOUNCE_MS`); the hook owns the stale-response guard; pages never hand-roll `setTimeout`; Enter = `flush()`.


---

## 9. Store Expenses UI (FR-18, `feat/expenses`)
* **Hotkey:** `F7` navigates to Expenses and focuses the Type field (`HOTKEYS.expenses`).
* **`ExpenseTypeField`** (`components/domain`): built on `LiveSearchTypeahead` (v4) with `onCreate`/`createLabel`; props `{ value, onChange, autoFocus?, inputRef? }`. Inline create panel (name prefilled/editable) uses `FormActions` + `enterToSubmit` (primary Save, outline Cancel); Save calls `createExpenseType`, selects the result and moves focus to Amount. test-ids: `expense-type-input`, `expense-type-option`, `expense-type-create`, `expense-type-save`, `expense-type-cancel`.
* **`ExpenseForm`:** Date (default today), Type, Amount (> 0), Notes; code preview from `getNextExpenseCode`; edit mode "Edit EXP-xxxx".
* **`ExpenseList`:** `DateRangePicker` (month default), type `Select`, `useLiveSearch` list search at 150 ms, shared `DataTable` with `scroll="fill"`, footer `expense-period-total`, delete via danger `ConfirmDialog`.
* **ApiClient:** `searchExpenseTypes`, `listExpenseTypes`, `createExpenseType`, `updateExpenseType`, `getNextExpenseCode`, `createExpense`, `updateExpense`, `deleteExpense`, `listExpenses`. Mock seed: 3 types, 5 expenses.

## Bill charges (FR-19, `feat/bill-charges`)
* **Hotkey:** `Alt+X` (`addCharge`, sale and purchase screens) opens the charge row and focuses Charge Type; Enter selects the top match, prefills Amount with the default and focuses it; Enter on Amount adds the line and returns focus to item search; Esc/empty Enter closes the row.
* **Components:** `ChargeTypeTypeahead` (on `LiveSearchTypeahead`, `onCreate`), `ChargeTypeQuickCreateModal` (`FormActions` + `enterToSubmit`, R6), `BillChargesPanel`, `BillTotalsSummary`; `lib/billMath.ts`. `SaleSummaryModal` shows the breakdown above Grand Total. Cart store holds `charges`, `chargesTotal`, `discountsTotal`, `grandTotal`.
* **Bills:** drawer "Charges & discounts" table + totals block; history column "Chg / Disc"; customer-return default rate = `netUnitPrice`; P&L lines for sales discounts, other income and purchase charges.
* **ApiClient:** `searchChargeTypes`, `createChargeType`; payloads gain `charges`. Mock seeds 4 types.


## Bill correction (FR-20, `feat/bill-edit-delete`)
* **New files:** `src/lib/billEditDraft.ts` (pure: `saleLineToCart`, `purchaseLineToDraft`, `editStockCredit`), `src/components/domain/ReturnDetailDrawer.tsx`.
* **`ConfirmDialog`** (§5.2) gains `requireText?: string` and `children?: ReactNode`. With `requireText` a text input is shown; Confirm stays disabled and Enter is a no-op until the trimmed input equals `requireText` exactly.
* **`BillDetailDrawer`** (§5.3) gains `onChanged?: () => void` and a guard-driven actions bar: it calls `getBillEditGuard(kind, id)` on open; `[Edit]`/`[Delete]` are disabled with the blocking reasons listed under them. Edit switches the drawer to an in-place edit form (see "In-drawer edit" below); there is no page hand-off. Delete opens a danger `ConfirmDialog` with `requireText = code`; on success it calls `onChanged` and closes. Header shows "Edited <date>" when `updatedAt` is set. Callers pass `onChanged`: `BillHistoryView` (reload), `DashboardPage` (refresh recent transactions and metrics).
* **`ReturnDetailDrawer`**: `getReturnDetails` + guard (`RETURN`), `[Delete return]` with typed confirmation of the return code, showing the cash and credit that will be removed; wired into `ReturnsHistoryList` (row click) with `onChanged` reload.
* **`PartyLedgerDrawer`**: rows of type SALE/PURCHASE open `BillDetailDrawer` (id found via `bills[].transactionCode`), `onChanged` reloads the ledger.
* **Page edit mode removed (C1, DD-57):** `NewSalePage` / `NewPurchasePage`, `SaleSummaryModal` and the cart store have no edit state (`editing`, `loadForEdit`, "Update bill" mode); `billEditHandoff.ts` is deleted. Edit lives in the bill drawer (below).
* **ApiClient (§6.1):** `updateSale`, `deleteSale`, `updatePurchase`, `deletePurchase`, `deleteReturn`, `getBillEditGuard(target, id)`; `errors.ts` gains the `BillLocked` variant. Mock client stays thin (DD-27): updates replace date/party/total of the history row, deletes remove it and return `{removedCashAmount: paidAmount}`, the guard returns "everything allowed".

### Bill delete: always say why (v1.6 G8, no backend rule change)
* `BillDetailDrawer`: a failed guard fetch shows "Could not check whether this bill can be changed: <msg>" with **Retry**; the guard reasons also show for opening (OB-) bills (Edit / Delete stay hidden); Edit / Delete have the title "Checking..." while the guard loads; `actionError` (for example a print error) also shows in the footer. The delete error stays inside the confirm dialog.
* `ConfirmDialog.onConfirm` may return a Promise: the dialog keeps a pending ref + state, Confirm shows `isLoading`, repeat click / Enter is ignored, Cancel / Esc are off while pending. Async callers pass the function (not `() => void fn()`) so the Promise reaches the dialog.
* The `NOT_A_PURCHASE` message names the right tool: OPN- lot: change quantity in the item's Lots & Purchase Price; ADJ- lot: undo in Adjustments history.
* `ItemDetailsDrawer`: after a bill opened from its history changes, the item row (stock), lots and both histories reload.

### In-drawer edit (v1.2 C1, DD-57)
* **Why:** the page hand-off (`queueBillEdit` / `takeBillEdit`) was consumed in a mount effect, so React StrictMode's second effect run found nothing and showed a blank new bill. The hand-off is gone.
* **`BillDetailDrawer`** has `mode: 'view' | 'edit'` (reset to `view` when `billId` changes). `Edit` (enabled by `guard.canEdit`) switches the body to `PurchaseEditForm` / `SaleEditForm` (`src/components/domain/billEdit/`). The drawer widens in edit mode. Closing or Cancel while the draft is dirty asks "Discard changes?".
* **Drafts:** `usePurchaseEditDraft` / `useSaleEditDraft` load details, guard and item bundles (`searchItemsFts(name, 8)` matched on `itemId`, mapped by `purchaseLineToDraft` / `saleLineToCart`) into local state (never the cart store, so a sale in progress is untouched). Every effect run owns its `live` flag; no module-level one-shot state. `toPayload()` builds the same payload the pages built (purchase lines keep `purchaseItemId`).
* **Form:** header (date, party, supplier ref / notes), lines table (unit select, quantity with "Used: N" hint, Purchase Price / Sale Price, line total, remove), add-line typeahead, `BillChargesPanel`, Paid / Partial / Unpaid control with the paid amount, totals block. Lines can be added and removed; a referenced lot cannot be removed and a vendor-returned lot's price is read-only (guard `lotLimits`).
* **DD-56:** every line total, subtotal, charge / discount total, total, open / balance and stock or quantity error comes from `usePreview` over `previewPurchase(payload, billId)` / `previewSale(payload, billId)`. Save is disabled while loading or when errors exist; Ctrl+S saves.
* **Save:** `updatePurchase` / `updateSale`, then back to view mode, reload, `onChanged()`, toast "Bill updated". A failure keeps edit mode and shows the message above Save.

## Item quick create (FR-24, `feat/item-quick-create`, v1.2)
* **Component:** `ItemQuickCreateModal` (`src/components/domain/`), modeled on `ChargeTypeQuickCreateModal` (re-seeded on open, `submitting` ref guard, `FormActions` + `enterToSubmit`). Props `{isOpen, initialName, withStock, onClose, onCreated(item)}`. Fields: Name, Base Unit, MRP (optional), Sale Price*. With `withStock` (New Sale): Stock on hand* (> 0) and Purchase Price / base unit* (> 0), saved as an opening-stock lot via `createItem.initialStock/initialCost`. Without it (New Purchase) the stock fields are hidden. No category or barcode (both sent as null on create). After `createItem` the new item is fetched through `searchItemsFts(name, 8)` matched on `itemId`.
* **Entry points:** the typeahead's `+ Create "q"` row, Enter on no match (`LiveSearchTypeahead.onCreate`, passed through `ItemSearchTypeahead`), and `Alt+N` (`newItem` in `HOTKEYS`, page scope) on New Sale and New Purchase. Enter inside the modal submits the modal only and never completes the bill (the modal layer blocks page hotkeys).
* **After save:** sale: `handleSelectItem` (focus Qty); purchase: `chooseItem` (focus Purchase Price).
* **Category / barcode removal (D5):** Inventory loses the Category column and filter; `ItemEditDrawer` loses both fields but an edit re-sends the stored `category` / `barcode` unchanged (never null). Item validation and the backend `field` to input map live in `itemForm.ts` and are shared by the drawer and the modal.
* **Labels (V3):** lot `unit_cost` is "Purchase Price"; item `default_sale_price` is "Sale Price"; sale screen rates stay "Rate".

## Bill printing (FR-27, DD-53, `feat/bill-print`, v1.2)
* **No Rust, no schema.** A4 print of sale and purchase bills through the webview: render a print view into `#print-root`, call `window.print()` (system dialog: printer or Save as PDF), unmount on `afterprint`.
* **`BillPrintDocument`** (`src/components/print/`): pure `{kind, shop, detail}`. Header from the existing Shop Profile only (name, address, phone, GSTIN/Tax ID; empty fields omitted). Meta: code, date, party (sale: "Walk-in" when empty; purchase: vendor plus `supplierInvoiceRef`). Lines: `# | Item | Qty (pack) | Rate | Amount`, Rate per pack = `total / packQuantity` (per base unit for loose lines). Totals: Items subtotal, each charge (+) and discount (-) by name, Grand Total, Paid, Balance due (only if > 0), status, notes.
* **`usePrintBill`**: mounts a `createRoot` into a `div#print-root` appended to `body`, waits two `requestAnimationFrame`s, calls `window.print()`, and unmounts on `afterprint` (a 60 s timeout is the fallback). `printBillById(kind, id)` loads the bill and the shop profile (`loadShopSettings` when not yet loaded).
* **CSS** (`src/index.css`): screen `#print-root{display:none}`. Print: `@page{size:A4;margin:12mm}`, `body > *:not(#print-root){display:none}`, light colours forced (white background, black text) even in the dark theme, `thead{display:table-header-group}` so the header repeats, `tr{break-inside:avoid}`.
* **Entry points:** `BillDetailDrawer` footer **Print** (Ctrl+P while the drawer is open, `preventDefault`) for both kinds; `SaleSummaryModal` result step **Print bill (P)**. Settings Shop Profile card help text: "Printed at the top of bills".
* **Out of scope:** thermal receipts, logos/footers/templates, direct PDF export, printing returns.


## Previews (DD-56, `refactor/backend-previews`)
* **No business rule in the UI.** Money, payment status, settlement split, refund split, FIFO and stock all come from `preview_*` commands (LLD 17). The UI keeps format checks (empty, not a number), formatting and the mapping of stored rows to form rows. *(Amended 2026-12-30 by DD-101: also phone, tax ID and simple range checks.)*
* **`usePreview<TIn, TOut>({ input, fetcher, debounceMs = 80, enabled })`** returns `{ data, errors, isLoading }`. Only the latest request applies (same guard as `useLiveSearch`), it survives a StrictMode remount, and a thrown `AppError` becomes `errors`. No ad-hoc `setTimeout` for previews.
* **Screens:** New Sale / cart / `SaleSummaryModal` and sale edit (`preview_sale`, `sale_id` in edit); New Purchase and purchase edit (`preview_purchase`); `LotPriceEditModal` (`preview_lot_purchase_price`); `BatchSettlementForm` and `SettlementModal` lump sum (`preview_settlement_allocation`); `ReturnFormCustomer` / `ReturnFormVendor` (`preview_*_return`); `SetStockDialog` / `StockAdjustmentForm` (`preview_set_item_stock` / `preview_stock_adjustment`).
* **Payment dialog:** shows `errors`; Enter is blocked while errors exist or a preview is pending.
* **Removed TS rule copies:** `billTotals`, `purchaseMath` rules, `lotPriceEffect.ts`, `allocateFifo`, `creditSplit`, `lotCost.ts`.

## Entry layout and inline bundle create (FR-29, FR-30, DD-59, `feat/entry-layout`, v1.3 C2)
* **Frontend only.** No schema, no IPC, no rule in TS (DD-56). The "+ New bundle..." option only opens an existing modal.
* **Unit sentinel.** `src/lib/bundleSentinel.ts` exports `NEW_BUNDLE = '__new_bundle__'` and `NEW_BUNDLE_LABEL = '+ New bundle...'`. It is the last `<option>` of the Unit select, rendered only when an item is selected.
  * `RapidBillingRow` (sale): selecting it calls `onOpenBundleModal(item)` and leaves `unit` unchanged; ArrowUp/Down skip it (`options` excludes the sentinel); Enter on the unit select advances to Rate as before. The Bundle button is removed. `Alt+B` (`newBundle` hotkey) and the `newBundle` effect (select the created bundle, refill the rate, refocus the unit select) are unchanged.
  * `NewPurchasePage`: `unitOptions` ends with `{ value: NEW_BUNDLE, label }`; choosing it runs `setIsBundleModalOpen(true)` and keeps `unitChoice`. The New Bundle button and the "Alt+B new" label are removed. `handleBundleCreated` selects the new bundle.
  * Cancel / Esc in `BundleCreationModal` leaves the unit as it was; focus returns to the unit select (the modal restores focus to the previously focused element).
  * Bill edit drawer line forms get the sentinel in C8 (below).
* **Inventory.** Each PHYSICAL row gets a `PackagePlus` icon button (`aria-label="Add bundle for {name}"`, `title="Add packaging bundle"`) that opens `BundleCreationModal` with `initialItemId` / `baseUnit`; on create the catalog refreshes (`refreshAll`).
* **`EntryField`** (`src/components/ui/EntryField.tsx`): `{ label, required?, htmlFor?, helper?, className?, children }`. A label slot of fixed height (`h-4 leading-4 truncate`, `title={label}`), the control, and a helper slot with `min-h-[14px] text-[10px]`, so a row never changes height. Controls inside it are passed no `label` of their own. `QuantityInput` takes `hideConversion` and the page renders the "2 Box x 10 = 20 PCS" line in the helper slot.
* **Purchase row** (one line, `items-start`): Item (helper: "Selected: X"), Unit, Quantity (helper: conversion), "Purchase Price / {pack} *" (wider), and the Add Line button under an empty label. Placeholder "Search item by name or barcode...".
* **Sale header / footer.** Header: `PartySelector` left (`w-80`, `flex-1 max-w-md`), invoice pill and date right. Footer: left = Items / Total Units + Notes; right = a right-aligned stack (`cart-subtotal`; with charges `cart-charges-total`, `cart-discounts-total`, `cart-grand-total`), then Clear and Complete Sale. The payable figure is the largest.
* **New Purchase mirrors New Sale (2026-11-25, `fix/purchase-symmetry`).** Header: `PartySelector` (VENDOR) left (`data-testid="purchase-vendor"`); supplier invoice #, `Next Inward` pill (`code-preview`) and `#purchase-date` right. Entry row: Item, Quantity, Unit, Purchase Price, Add Line; `chooseItem` focuses `#purchase-qty`. Lines table uses the cart's column order (Quantity, Price / base unit in the MRP slot, Purchase Price in the Rate slot). Footer: left = Lines / Total Base Units + Notes; right (`purchase-footer-actions`) = `BillFooterTotals` (`src/components/domain/BillFooterTotals.tsx`, shared with New Sale; test ids `<prefix>-subtotal`, `-charges-total`, `-discounts-total`, `-grand-total`), payment row, messages, then `[Clear (Esc)]` (ConfirmDialog, `clearDraft()`) and `[Record Inward Stock]` (`record-purchase-btn`). Both pages render their errors / hints in the footer above the buttons. `pending` is only an in-flight preview: a rejected preview fetch reports "Could not check the payment…" instead of leaving Save a silent no-op.
* **Tests (Vitest):** sentinel opens the modal and keeps the unit (sale, purchase); arrows skip it; no Bundle / New Bundle button; purchase placeholder; Inventory Add bundle; sale header DOM order; subtotal in the same footer block as `complete-sale-btn`.


## No future dates (FR-28, DD-58, `feat/no-future-dates`, v1.3 C3)
* Every entry `<input type="date">` has `max={todayLocal()}` (input help only; the rule lives in the backend, DD-56): NewSalePage, NewPurchasePage, bill edit forms, ExpenseForm, SettlementModal, SettlementEditModal, BatchSettlementForm, ReturnFormCustomer / Vendor, StockAdjustmentForm, SetStockDialog. `DateRangePicker` (reports) is excluded.
* A hand-typed future date shows the backend message ("Date cannot be in the future") next to the date, via the preview `errors[]` field or the command error.
* Tests (Vitest): date inputs carry `max`; a date preview error renders.

## Sale-row lot prices (FR-31, DD-60, `feat/sale-lot-prices`, v1.3 C4)
*(2026-12-30: `LotDrawLine` is replaced by `LotPicker`, see "Choosing lots" (FR-63). `ServiceDrawLine` has its own file.)*
* `RapidBillingRow` info line (`data-testid="stock-indicator"`): item name | Available | `LotDrawLine` | MRP. The old `Rate:` echo is removed.
* `LotDrawLine` (`src/components/domain/LotDrawLine.tsx`) shows "Purchase price:" then the open lots as `₹40.00 × 5`. Adjacent lots with an equal `unit_cost` merge (summed quantities, joined with `·`) followed by the base unit. Groups with `draw_quantity > 0` are bold with a blue tint, then `→ cost ₹x for this qty` (`draw_cost`). `shortfall > 0` shows `short by N` in rose. More than 4 groups: show 4 and `+N more` with a `title` listing all. Display formatting only (DD-56).
* Data: `previewLotDraw(itemId, quantity, priorQuantity)` through `usePreview` (debounced), keyed on (item, base quantity, prior). `quantity` = qty x unitsPerBundle of the chosen unit; `prior` = Σ base units of cart lines with the same `itemId`, passed by `NewSalePage` as the `priorQuantity(itemId)` prop (row mapping only).
* In-drawer sale edit form: sentinel added in C8 (below).

### "+ New bundle..." in the bill edit drawer (FR-29, DD-59, `feat/drawer-new-bundle`, v1.3 C8)
* Frontend only. `PurchaseEditForm` and `SaleEditForm`: every line's Unit select ends with `NEW_BUNDLE` (label `NEW_BUNDLE_LABEL`), shown only when that select is enabled. The add-line row is an item search only (no unit select), so it has none.
* One `BundleCreationModal` per form. State `bundleTarget: { lineKey, itemId, baseUnit } | null`. Choosing the sentinel sets the target and leaves the line's unit unchanged; Cancel / Esc clears the target and the modal restores focus to the select.
* `onBundleCreated(saved)` calls the draft hook's `addBundle(itemId, bundle)` (appends the bundle to every line of that item, no change to the dirty snapshot) and then `setUnit(lineKey, saved.id)` on the target line only. The sale form's `setUnit` refills the rate from the bundle's backend `defaultRate`; the purchase form keeps its Purchase Price, as on a normal unit change.
* `savedBundleToSearchResult` (`src/lib/billEditDraft.ts`) is row mapping only. All figures still come from `previewPurchase` / `previewSale` (DD-56).
* Tests (Vitest, per form): sentinel opens the modal for the line's item; Cancel keeps the unit; Save selects the bundle on that line only (other lines of the same item gain it as an option); the sale form refills the rate.
* Tests (Vitest): merged prices and highlight from a stubbed `previewLotDraw`; no `Rate:` in the indicator; prior quantity is sent.

## Dashboard cards and cash in hand (FR-32, FR-33, DD-61, DD-62, `feat/dashboard-cash`, v1.3 C5)
* `DashboardSummaryCards` (`src/components/domain/DashboardSummaryCards.tsx`) replaces the eight `Kpi` tiles. Grid `grid-cols-1 md:grid-cols-3 gap-3`; each card is a surface with a header strip (icon chip + uppercase 11px title) and a divided list of rows. A row is a `<button>`: label (13px, medium) with a caption (11px, muted) on the left, the amount (`CurrencyDisplay`, tabular, right-aligned) on the right, hover background, `focus-visible` ring, a chevron that appears on hover. Loading shows "-"; the metrics error banner with Retry stays above the grid.
* Cards: **Today** (Sales "n bills" -> sales-history, Purchases "n batches" -> purchase-history), **Dues** (Receivables "customers owe you", Payables "you owe vendors" -> dues), **Cash & Stock** (Cash in hand = hero row, larger and coloured; Today's expenses -> expenses; Inventory valuation -> reports). The history pages have no date hand-off param, so the rows only navigate.
* Test ids kept: `kpi-sales`, `kpi-purchases`, `kpi-valuation`, `kpi-receivables`, `kpi-payables`, `kpi-expenses`, `kpi-cash` (on the row button). `kpi-profit` is gone.
* Store: `liveCashInDrawer` -> `cashInHand`; unused `salesCash`, `purchaseCash`, `resetCashDrawer` removed. The header pill reads "Cash in hand".
* Settings: an "Opening cash (₹)" numeric field in the Shop Profile card (below a divider), help "Cash already in the drawer when you started using Book Keeper", saved by "Save Profile" with the shop settings, then `refreshMetrics()`. The backend validates and its message is shown on failure.
* Tests (Vitest): three cards with grouped rows; no profit tile; row clicks navigate; header "Cash in hand"; Settings saves opening cash.

## History compaction, icon actions and profit (FR-34, DD-63, `feat/history-profit`, v1.3 C6)
* `DataTable` columns accept `className` (cell) / `headerClassName` and `width`; `BillHistoryView` (shared by sale and purchase history) uses them: code + date narrow and adjacent, Items `w-14 text-center`, Chg/Disc as up to two `whitespace-nowrap` lines (`+Rx` and `-Ry`, only non-zero ones), Paid / Balance tight, `PaymentStatusBadge size="sm"`, Actions header centred.
* Actions are icon buttons (Inventory row-action pattern, `aria-label` + `title`): View (Eye), Edit (Pencil, opens `BillDetailDrawer initialMode="edit"`: edit mode if `guard.canEdit`, else view mode with the guard reasons shown), Settle (HandCoins, only with balance > 0 and a party), Return (Undo2).
* Profit (sale history only): a small column-menu button (`SlidersHorizontal`) in the table toolbar with a "Show profit" checkbox. State `showProfit` lives in the zustand app store, session only (not persisted, default false). On: `getSalesHistory({..., includeProfit: true})` and a right-aligned Profit column (`CurrencyDisplay colored`, `null` shows "-"). Off: the request omits the flag. Purchase history renders no menu.
* Totals row (sales only, DD-98): `getSalesHistory` also sends `includeTotals: true`; `BillHistoryView` keeps `results.totals` and passes `footer` (keyed by column key) to `DataTable`, which renders a `TableFooter` row (`data-testid="history-totals"`) with `sticky bottom-0` opaque cells under the rows. Cells: `code` "Total (N bills)", `total`, `paid`, `due` (`CurrencyDisplay`, due `colored`), and `profit` only while "Show profit" is on (tooltip: bill profit incl. returns of these bills; the P&L dates returns by return date). All sums come from the backend, none in TS (DD-56). Purchase history passes no footer and no flag.
* `BillDetailDrawer` (sale, view mode) reads `showProfit`: the lines table adds Cost and Profit columns, and a footer lists Lines profit, + Charges, - Returns / replacements, = Bill profit from `profitSummary`. No profit arithmetic in TS (DD-56); the values are displayed as received.
* Tests (Vitest): icon actions have accessible names; Edit opens edit mode; Profit hidden by default; toggle shows the column and sends `includeProfit`; drawer shows line profit only when on; Chg/Disc renders two lines; purchase history has no toggle.

## Party opening balance (FR-35, DD-64, `feat/party-opening-balance`, v1.3 C7)
* `PartiesPage` Add / Edit Party dialog gains an "Opening balance" section (below Notes): an amount field labelled by the party type (Customer: "Customer owes you (₹)"; Vendor: "You owe this vendor (₹)") and an "As of" date (`max=today`, default today). The label switches when the type select changes. The payload sends `openingBalance: { amount, asOfDate }` only when the amount field is non-empty; on edit, emptying the field of an existing opening bill sends amount 0 (the backend removes the bill when nothing is settled). On edit with an opening bill the section is prefilled from `party.openingBalance` and shows "₹X already settled" when `settledAmount > 0`. Backend errors (`opening_balance.amount`, `opening_balance.as_of_date`, `party_type`) appear inside the dialog (existing error pattern). The type select is disabled while an opening bill exists. No amount rule in TS (DD-56): format checks only.
* The inline quick-create in `PartySelector` stays name / phone only.
* The flag `isOpeningBalance` (on `PartyLedgerBill` and the bill header of `SaleDetailView` / `PurchaseDetailView`) drives the labels: the party ledger and Credit & Dues show the bill as "Opening balance" (code `OB-nnnn` kept as secondary text). `BillDetailDrawer` for an opening bill is read-only: "Opening balance" and the "As of" date, no lines, no Edit / Delete / Print / Return; Settle stays (balance > 0).
* Tests (Vitest): the dialog sends `openingBalance`; the label switches with the type; the settled hint shows; the opening-bill drawer hides Edit / Delete / Print and keeps Settle.


## Dashboard layout, item lookup and trend chart (FR-40, DD-69, `feat/dashboard-layout`, v1.4 D1)
UI only; no backend, schema or IPC change.
* **Dashboard.** `DashboardSummaryCards` takes `group: 'cash' | 'today-dues' | 'all'` (default `all`). The page renders row 1 `group="cash"` (full width: Cash in hand, Today's expenses, Inventory valuation as three side-by-side cells, stacked below `md`), then `grid grid-cols-1 lg:grid-cols-3 gap-4`: left `lg:col-span-2` = `group="today-dues"` (Today and Dues, `md:grid-cols-2`) over Recent transactions; right = Low stock panel. Testids kept: `kpi-*`, `card-cash|today|dues`, `summary-cards` (now on each group wrapper). Inventory valuation routes to `inventory`; Cash in hand to `reports`; Today's expenses to `expenses`. Low-stock rows show `currentStock / lowStockThreshold baseUnit` as the caption (no category), the Restock button stays.
* **Lookup.** `LiveSearchTypeahead` gains `resultsMode?: 'dropdown' | 'inline'` (default dropdown) and `resultsClassName?`; inline renders the listbox in flow below the input (`shrink-0` input row, list in `flex-1 min-h-0 overflow-y-auto`). `ItemSearchTypeahead` passes both through. `Modal` gains `bodyClassName?` (merged onto the body). `ItemLookupModal` is `size="lg"` with a `h-[70vh] flex flex-col gap-3` wrapper: field on top, selected-item card (`lookup-result`) between field and list, results fill the rest.
* **Trend chart.** `SalesPurchaseTrendPanel` draws a hand-built SVG line chart (Sales, Purchases; y from 0 with nice ticks, compact rupee labels; legend; crosshair + tooltip on hover and Left/Right keys; `role="img"` summary; Chart/Table toggle). No chart library.
* **Tests.** dashboard order/valuation route/low-stock caption; typeahead inline vs dropdown; trend chart paths, ticks, tooltip, table.

## Settlement history (FR-42, DD-72, `feat/settlement-history`, v1.4 D1b)
* `CreditDuesPage` gets a third tab `HISTORY` ("Settlement History", `History` icon) rendering `components/domain/SettlementHistoryView.tsx`.
* **View.** Filter row: `DateRangePicker` (default first of this month to today), side `Select` (All / Received from customers / Paid to vendors), party `useLiveSearch` field. Summary strip: Received, Paid, count (from the page response). Shared `Table` (sticky header) with `Pager`: Date, Party, Bill (mono code button to `BillDetailDrawer`; "Opening balance" for OB), Side badge, Amount, Notes (truncate + title), Actions (Edit / Delete icon buttons with `aria-label` and `title`). Paging, sorting and totals come from `api.getSettlementHistory`.
* **Actions.** Edit opens the existing `SettlementEditModal`; Delete opens a danger `ConfirmDialog` naming amount and bill, then `api.deleteSettlement`. After either: reload the history page, the dues summaries (`onChanged` callback to the page) and `refreshMetrics()`. Backend errors show in the modal / confirm.
* **Keyboard.** `useGridKeyboardNav`: Up/Down, Enter opens the bill, E edits, Delete opens the confirm; keys inside inputs ignored.
* **Tests (Vitest).** tab renders; filters call the API with the right args; Edit opens the modal for the row; Delete confirm calls `deleteSettlement` then reloads; OB label; empty state.


## Service items (FR-36, FR-37, DD-65..DD-67, `feat/service-items`, v1.4 D2)
* **Add / edit item.** `ItemEditDrawer` (create) gains a Type segmented control (Physical / Service). Service mode shows Name, Unit, Sale Price, Service cost (optional) and a `ServiceComponentsEditor` (rows: physical-only item typeahead, quantity per unit with the component's base unit, remove; `+ Add component`), plus the backend line "Components Rs x - Misc Rs y - Cost per unit Rs z" from `preview_service_cost` (debounced, display only). Save/Cancel use `FormActions`. On edit the type control is disabled; components load from `get_service_components`. No opening stock, bundles, low-stock level or lots for a service.
* **Item list.** Service badge next to the name; stock column shows "Can make N" (or "-" with no components) from `can_make`; Adjust, Set stock, Add bundle and lot expansion hidden for services; no low-stock styling.
* **Shared status badge (`fix/service-stock-status`).** `ItemStockStatus` is the one place that picks the badge: physical items get `StockStatusBadge`; services get `ServiceAvailabilityBadge` from the backend `canMake` (N>0 green "Can make N UNIT", 0 red "Can't make", none grey "-"), never "Out of Stock". The item list, the item-search typeahead, the home lookup card and the item details drawer all use it. For a service the drawer's Stock stat reads "Can make", Low Stock Level and the Lots / Purchases tabs are hidden, and Sales is the default tab. No rule in the UI: `canMake` is computed by the backend.
* **New Sale and bill edit.** Services are in the search; the unit select has no bundles and no "+ New bundle..." for services. The info line under a row renders `LotDraw.components` (component draws, components cost, misc cost, line cost) from `preview_lot_draw`; all rows send `prior_lines` (item id + base quantity of earlier rows, a pure mapping).
* **Reports.** P&L shows "Less: Service misc. costs" under COGS (`data-testid="pnl-service-misc"`).
* **Tests (vitest).** service form (type switch, component rows, backend preview line from the mock), item list service row and hidden actions, sale info line for a service, P&L line.

## Bill print layout (FR-43, DD-73, `feat/print-layout`, v1.4 D1c)
* **No Rust, no schema.** Only `BillPrintDocument.tsx` and the print CSS in `src/index.css` change (FR-27 plumbing, `usePrintBill`, entry points unchanged). Party phone comes from `detail.party` (already in the detail view).
* **Structure** (top to bottom): `header.print-shop` (name 20pt bold, address, `Phone:`, `GSTIN:`, rule) -> small caption `Bill` / `Purchase Bill` -> `.print-parties` (left: party name bold + phone, "Walk-in" when none; right: `Date: DD-MM-YYYY`, `Bill No. <code>`, purchase `Supplier Inv: <ref>`) -> one `table.print-lines` (`thead` Sl. No / Item / Qty / Price / Amount, repeats per page) -> `.print-footer` (Paid, Balance due when > 0, Status, Notes).
* **Table body:** lines (Item = name + ` — <pack_label>` when sold in a pack; Qty = pack quantity, loose = base quantity; Price = per-pack rate as FR-27), then `tr.print-spacer`, `tr.print-subtotal` ("Items subtotal" = stored `items_subtotal`, always shown), charge rows (`Less: <name>`, `−` amount for discounts), `tr.print-total` (stored `total_amount`). No arithmetic on totals in TS (DD-56); the only calculation is the existing per-pack rate and the date reformat.
* **Charges at the bottom (pure CSS):** `.print-doc` is a flex column with `min-height` of one A4 content area (297mm - 2 x 15mm = 267mm); the table wrapper is `flex: 1` and the table `height: 100%`, so the spacer row (`height: 100%`, `min-height: 10mm`) absorbs leftover height. When the bill runs over a page the spacer collapses to its 10 mm minimum and the charges follow the last line. No JS measuring.
* **Look:** `@page { size: A4; margin: 15mm }`, system sans, 10.5pt, rules 0.5pt #999, no row shading, black on white forced, `break-inside: avoid` on rows, subtotal / charge rows `break-after: avoid` so the block is not split from the Total.
```
            SHARMA STORES
        12 Main Road  Phone: 98765
 ---------------------------------------
 Ravi Kumar                Date: 20-11-2026
 98xxxxxx                  Bill No. SAL-1005
 +-----+------------------+-----+------+--------+
 |Sl.No| Item             | Qty |Price | Amount |
 |  1  | Pencil - Box x12 |  2  |240.00| 480.00 |
 |  2  | Eraser           |  3  | 20.00|  60.00 |
 |     |   (spacer)       |     |      |        |
 |     | Items subtotal   |     |      | 540.00 |
 |     | Transport        |     |      |  40.00 |
 |     | Less: Festival   |     |      | -50.00 |
 |     | Total            |     |      | 530.00 |
 +-----+------------------+-----+------+--------+
 Paid 300.00   Balance due 230.00   PARTIAL
```
* **Tests (Vitest, `billPrint.test.tsx`):** header order; party left / date + code right; Sl. No; pack text in the item cell; subtotal row after the spacer; charges after the subtotal and before Total (`Less:` and `−`); Total = stored `total_amount`; purchase vendor + supplier ref; walk-in fallback.


## Item profit and inventory speed (FR-38, FR-39, DD-68, `feat/item-analytics`, v1.4 D3)
* **Placement.** `ReportsPage` gets two `Panel`s below Cash Flow and Valuation: **Item profit** and **Inventory speed**. Components `components/domain/ItemProfitPanel.tsx` and `InventorySpeedPanel.tsx` (Panel pattern: loading text, error with Retry). Both use the shared `Table` (R7, sticky header, bounded scroll), `Pager`, and a `useLiveSearch` search box (150 ms, page resets on commit). Sortable headers are buttons with `aria-sort`. Sorting, paging and search are arguments of `api.getItemProfitReport` / `api.getInventorySpeedReport` (DD-56).
* **Item profit.** Uses the page period selector. Columns: Item, Qty, Revenue, Cost, Profit (green / red), Margin % ("-" when null). A totals row (all matching rows) and a reconciliation footer: "Items profit + charges - replacement cost = bills profit" with the four backend figures. Row click opens `ItemDetailsDrawer`.
* **Inventory speed.** Own `DateRangePicker` defaulting to the last 30 days (the page period is usually "this month"; a speed view needs a steady window), labelled in the panel. Tabs All / Fast / Slow / Dead with counts from the response (Normal items show under All). Columns: Item, Units out, Per day, Stock, Days of cover ("-" when null), Class badge. Row click opens `ItemDetailsDrawer`.
* **Mock client + types.** `ItemProfitReport`, `InventorySpeedReport` and friends in `types/api.ts`; `ipc.ts` and `mockClient.ts` implement both commands.
* **Tests (Vitest).** each panel renders rows, totals, reconciliation; sort click and search call the API with the right args; tab click sends the class; error + Retry; row click opens the drawer.

## Imports: Import dialog for items, parties and expenses (FR-41, DD-70, `feat/imports`, v1.4 D4)
* **`ImportDialog`** (`components/domain/ImportDialog.tsx`) generalises the old items dialog; `ImportItemsDialog` is now `<ImportDialog kind="ITEMS" />` so Inventory is unchanged. Props `{ isOpen, onClose, kind: 'ITEMS' | 'PARTIES' | 'EXPENSES', onImported }`.
* Flow (same for every kind): Excel / CSV template buttons (`writeImportTemplate(kind, ...)`; items keep `writeItemsImportTemplate`), file pick / drop / pasted path, automatic dry run, report (header issues with expected columns, row errors table, notes table, backend `info` lines, existing rows), strategy (items: Skip / Overwrite details / Add stock; parties: Skip / Update, and changing it re-runs the dry run because the below-settled check depends on it; expenses: none), Confirm import, summary.
* **Items kind** keeps the source switch and adds **Service components (CSV)** (`validate/executeServiceComponentsImport`, no strategy, its own template). **Parties** and **Expenses** pages get an **Import** button in the page header; after an import the list reloads and the header metrics refresh.
* No rule lives in the dialog (DD-56): all checks, messages and summary sentences come from the backend report.

## Lots & Purchase Price in the item edit screen (FR-44, DD-78, `feat/lots-in-item-edit`, v1.5 E1)
* **Placement.** `ItemEditDrawer` in edit mode for a PHYSICAL item shows a section **Lots & Purchase Price** (testid `item-edit-lots`) below the item fields and above the Bundles table; the drawer body scrolls and `FormActions` stay sticky. Not shown in create mode or for services.
* **Content.** `<LotInspector itemId baseUnit editable />` (same component as the Item details Lots tab): Edit per non-RETURN lot opens `LotPriceEditModal` (`preview_lot_purchase_price` / `update_lot_purchase_price`); no rule in the drawer (DD-56).
* **Refresh.** `LotInspector` gains optional `onChanged` (called after a saved price, after it reloads its own lots) and `onModalToggle`. The drawer passes `onSaved` as `onChanged` so Inventory refreshes stock and costs; the form is seeded only on open / item id change, so unsaved typed values survive. `ReportListParts` passes a no-op `onSaved` so a lot or bundle change no longer closes its drawer.
* **Keyboard.** Lot Edit buttons are tabbable; while the price modal is open the drawer ignores Esc and Ctrl+Enter (same guard as bundle and Set stock dialogs), so Esc closes the modal only.
* **Tests (Vitest).** section with lot rows on a physical edit; absent for a service and create mode; Edit opens the modal for that lot and save calls `updateLotPurchasePrice` and reloads lots; a typed Name survives a lot save; Esc closes the modal but not the drawer.

## Delete and Restore Items (FR-45, DD-74..DD-76, `feat/item-delete`, v1.5 E2)
* **`DeleteConfirmDialog`** (`components/domain/DeleteConfirmDialog.tsx`, shared with E3). Generic over the preview type `P`: props `{ isOpen, title, loadPreview, renderBody(p), canDelete(p), blockedReason(p), confirmLabel, onConfirm, onClose }`. It loads the backend preview on open, renders only what the backend sent, and disables the danger button with the reason when `canDelete` is false (testids `delete-confirm-submit`, `delete-confirm-blocked`). No stock-value or dues math.
* **`DeletedRecordsDialog`** (`components/domain/DeletedRecordsDialog.tsx`, shared with E3). Props `{ isOpen, title, columns, fetchPage(search, page, pageSize), rowId, restore(row), onRestored, onClose }`. Debounced search, backend paging, a Restore button per row (testids `deleted-records-search`, `deleted-restore-<id>`); after a restore the list reloads and `onRestored` refreshes the page.
* **Item drawer.** `ItemEditDrawer` edit mode shows a danger **Delete item** button left of `FormActions` (`item-delete-button`) opening `DeleteConfirmDialog` with `previewItemDelete`; all figures come from the preview. After delete: drawer closes, Inventory refreshes, toast "Deleted '<name>'. Restore it from Deleted items."
* **Inventory.** Toolbar **Deleted items** opens `DeletedRecordsDialog`: Name, Type, Category, Stock, Stock value, Deleted on, Restore.
* **Create form.** On `DeletedNameClash` (`ITEM_NAME_DELETED`) the Name field shows the message plus an inline **Restore '<name>'** button (`item-restore-clash`): `restoreItem(existing_id)`, then the item opens in edit.
* **Details drawer of a deleted item.** "Deleted" badge, edit actions hidden, lots read-only, and **no Restore button**: Restore lives only in the Deleted items list (owner).
* **Pickers.** Returns line pickers disable deleted items; New Sale / Purchase search never returns them (FTS).
* **Tests (Vitest).** delete confirm from a mocked preview (allowed / blocked); Deleted items dialog search and restore; ITEM_NAME_DELETED restore action; deleted item details read-only.


## Delete and Restore Parties (FR-46, DD-77, DD-80, `feat/party-delete`, v1.5 E3)
* **Party edit form.** Edit mode shows a danger **Delete party** button left of `FormActions` (`party-delete-button`) opening E2's `DeleteConfirmDialog` with `previewPartyDelete`; the body renders only backend preview data (DD-56). HARD: "'<name>' has no bills or payments. It will be removed permanently." SOFT: "Kept for its past bills and payments; hidden from pickers and the Parties list." Blocked (`can_delete = false`): the backend `reason` ("₹X due on N bills. Settle them first."). After delete: drawer closes, list reloads, toast.
* **Parties list** shows active parties only. Toolbar **Deleted parties** opens E2's `DeletedRecordsDialog`: Name, Type, Phone, Deleted on, Restore (customers and vendors together, name/phone search, backend paging). This is the only Restore action for parties.
* **Badges only.** Credit & Dues rows and the party ledger header show a small "Deleted" badge for an inactive party (`PartyDueSummary.is_active`, `Party.is_active`); no Restore button.
* **Tests (Vitest).** delete confirm HARD / SOFT / blocked; Deleted parties dialog lists both types, search, restore; dues row badge without a Restore action.

## Edit Opening Quantity (FR-51, DD-84, `feat/opening-qty-edit`, v1.6 G6)
* **Lots table (`LotInspector`, editable mode).** An OPENING row gets a second action, **Edit quantity** (`Edit quantity of OPN-0001`), next to the price pencil. It opens `OpeningQtyEditModal` (pattern of `LotPriceEditModal`, `usePreview`).
* **Modal.** Shows opening quantity, already used and minimum allowed (both from the backend preview's `consumed`), a quantity input, the preview block (stock on hand old to new, stock value change) and "Not recorded as a loss or adjustment." Backend refusals (`LOT_BELOW_CONSUMED`, ...) show as alerts and block Save; Save is disabled while unchanged. After save the lots reload, `onChanged` fires and `refreshAppMetrics()` runs. The UI only checks the input is a number >= 0.
* **Set stock dialog.** When the count is below the stock and the item has an Opening lot (a read of `get_item_lots`), a hint: "Opening stock was entered wrong? Edit the Opening lot in Lots & Purchase Price instead. That isn't a loss."
* **Tests (Vitest, `openingQty.test.tsx`).** used / minimum / preview / save; backend refusal blocks Save; save error shown.

## Undo a Stock Adjustment (FR-52, DD-85, `feat/adjustment-undo`, v1.6 G7)
* **`AdjustmentsHistoryList`.** Every row has an **Undo** button (`Undo adjustment #N`). It opens a `ConfirmDialog` after fetching `get_adjustment_undo_guard`; the text is built only from the guard's numbers ("Puts 5 PCS back into stock and removes ₹X from Inventory Losses" / "Removes 5 PCS added by this adjustment"). When the guard blocks, the reason is shown and Undo is disabled. Confirm passes the async function to `ConfirmDialog` (pending guard). After success the list reloads and `refreshAppMetrics()` runs. The columns are Ref, Date, Item, Change, Reason, Value, Notes and Undo; the Value comes from the backend `list_stock_adjustments` row (loss = FIFO cost of the write-off, matching Inventory Losses; added = qty × unit cost), never computed in the UI.
* **Tests (Vitest).** Undo opens the effect, confirm calls `undoStockAdjustment`; blocked reason disables Undo.

## v1.7 money and stock correctness (FR-53..FR-59, DD-86..DD-97, H1..H7)
All rules stay in the backend (DD-56): the UI renders preview and guard fields and backend errors, and holds no money or stock math. Backend sections: LLD §31–§37.

### Shared: `DELETED_REFERENCE` with Restore (DD-90, ships in H3, used from H2 on)
* `errors.ts` gains the `DeletedReference` variant `{ entity: 'ITEM' | 'PARTY', id, name, message }`.
* `DeletedReferenceAlert` (`components/common/DeletedReferenceAlert.tsx`, shipped in H2): shows the message and a **Restore '<name>'** button (`deleted-ref-restore`). Restore calls `restoreItem(id)` / `restoreParty(id)`, then the caller's `onRestored()`, which re-runs the preview. The form keeps its draft; the user continues where they were. Used by the bill edit forms, the settle dialogs, the return forms and the lot price modal (any `usePreview` caller: a preview error with `deleted` set renders the alert in place of the plain error line; `usePreview({ refreshKey })` re-runs the preview after the restore). The bill edit forms get it through `billEdit/useBillEditSave` (also the move-payments dialog).
* **Tests (Vitest).** Restore calls the right API and re-runs the preview; the draft survives.

### Vendor return lot picker (FR-53, DD-86, H1)
* `ReturnFormVendor`: the "FIFO (any lot)" option and the local lot filter and maximum are removed. After vendor (and optional bill) and item are chosen, the lot select is fed by `listVendorReturnLots(itemId, partyId, purchaseId?)`: rows "PUR-0012 · 12 Nov · ₹40.00 (net ₹36.00) · 8 PCS left", in the order received. Exactly one row → preselected. No rows → "No stock of this item from <vendor> to return". The quantity hint "max N" is the row's `remaining_quantity`; the backend still validates.
* The preview block shows Value, Credited, Cash refund and, when > 0, "Purchase discount reversed ₹X" from `ReturnResult`.
* Errors `VENDOR_LOT_REQUIRED` / `VENDOR_LOT_NOT_ELIGIBLE` / per-line stock errors show under the line they name.
* **Tests (Vitest).** lot list from the mock; single lot preselected; changing the vendor or bill reloads the lots; no FIFO option.

### Party-move confirm dialog (FR-54, DD-88, H2)
* `SaleEditForm` / `PurchaseEditForm`: when the party changed and `guard.settlementsToMove.count > 0`, Save opens a `ConfirmDialog` "Move 2 earlier payments (₹1,500.00) to '<new party>'?" with **Move and save** / Cancel. Confirm re-sends the payload with `confirmMoveSettlements: true`. Count and amount come from the guard; the preview's `SETTLEMENTS_ON_BILL` error is shown as an info line ("Saving will ask to move 2 payments") instead of blocking the form.
* Party form: a backend refusal of a type change shows on the Type field.
* **Tests (Vitest).** dialog text from the guard; Cancel keeps the form; Confirm sends the flag.

### Edit forms: line detail by id and `dirty` gating (FR-55, DD-89, H3)
* **Load by id (E4).** `useSaleEditDraft` / `usePurchaseEditDraft` no longer call `searchItemsFts(name, 8)`. For each distinct `itemId` they call `getItem(itemId)` (inactive items included, `isActive` flag) and its bundles, and pick the line's pack by `bundleId` from the details (`null` = base units). `saleLineToCart` / `purchaseLineToDraft` keep `saleItemId` / `purchaseItemId`, and `toPayload()` sends `sale_item_id` per kept sale line.
* **Deleted items (E5).** A line of a deleted item shows a "Deleted" badge; its inputs stay editable, and a change produces the backend's `DeletedReference` through the preview, shown with `DeletedReferenceAlert`. The add-line typeahead never offers deleted items (FTS).
* **Dirty gating (E3).** The draft keeps the loaded payload snapshot; `dirty = !samePayload(current, loaded)` (structural compare of the payload, no business rule). `canSave = dirty && !loading && errors.length === 0`; Ctrl+S is ignored while not dirty; the Save button shows "No changes" as its title.
* **Tests (Vitest).** renamed item keeps its pack from `bundleId`; untouched form: Save disabled and Ctrl+S sends nothing; one edit enables Save; payload carries `sale_item_id`.

### Return dating labels (FR-56, DD-91, H4)
* Reports P&L: new rows "Returned goods cost" (under COGS, as a credit) and "Purchase discount reversed" (under Other Income) from `PnLReport`. Item profit table gains "Returns" and "Returned cost" columns.
* Dues: the "Total Paid" column becomes **Paid & credited** (`paidAndCredited` from the row). Dashboard Today card: "Sales" → **Item sales**.
* **Tests (Vitest).** labels and backend values rendered without TS sums.

### Undo hint in Set stock and Adjustment (FR-57, DD-92, H5)
* `StockAdjustmentForm`: for Increase the reason list is Unrecorded stock and Count correction (found) only (display list; the backend enforces it). A typed cost of 0 is sent as `0`, never as `null` (S4); an empty field sends `null` (backend default).
* `SetStockDialog` and `StockAdjustmentForm` (Increase): when the preview's `undoableWriteoffs` is non-empty, `UndoWriteoffHint` lists each write-off (`#id · date · −qty · loss ₹X`) with an **Undo** button. *(As built)* the button calls `undoStockAdjustment(adjustmentId)` directly (the listed rows already passed the G7 guard in the preview's dry run, so no second confirm); the preview then reloads (`refreshKey`) and `SetStockDialog` calls `onStockChanged` so the drawer / catalog refresh.
* **Tests (Vitest).** cost 0 reaches the API as 0; hint from the mocked preview; Undo calls the G7 undo and re-runs the preview.

### Set stock reason picker (FR-57 scope B, H5)
* `SetStockDialog` ("Set counted stock") sends `mode` (the user's pick, `null` until picked; reset when the count or the dialog mode changes). When the preview's `options` has more than one entry, a radio group "Why is the stock different?" lists each option's `label` and `detail`; a disabled option is greyed with its `disabledReason`. Checked = the user's pick, else the backend's `mode` (the only enabled option is preselected). With `choiceRequired` no radio is checked, the preview line reads "Choose why the stock is different to see the effect." and Save stays disabled: there is no default to the loss. The unit cost field shows when the selected option `takesUnitCost` (Add quantity always). An opening correction previews "Opening stock corrected · No loss · Stock value ₹X" and the result says "No loss was booked."
* The old grey hint (a UI read of `getItemLots` for an Opening lot) is removed; the options are the backend's.
* **Tests (Vitest).** two enabled paths: nothing checked, Save disabled, the pick is sent; one disabled: its reason shown, the other preselected, the write-off listed; Undo.

### Lot Inspector order and label (FR-57, S7, H5)
* `LotInspector` renders lots in the order `get_item_lots` returns (id order); no client sort. A caption reads "FIFO order (entry order): sales use the lot marked 1 first, whatever its date."; a FIFO column shows `fifoRank` (— for used-up lots).

### Reprice modal note (FR-57, S11, H5)
* `LotPriceEditModal`: when the preview's `recostsHistory` is true, a note under the effect block: "Past COGS and losses that used this lot will change." The per-pack price shown is the backend's `perPackPrice` (H7).

### Item delete choice dialog (FR-58, DD-93, H6)
* `ItemDeleteDialog` (the item use of `DeleteConfirmDialog`): when `preview.writeOff` is non-null and the mode is SOFT, a radio group: **Just delete** (pre-selected) "12 PCS worth ₹840 leave Inventory value. No loss is booked; restore brings them back." and **Book as loss** "₹840 booked as Inventory Losses today, then the item is deleted." Confirm calls `deleteItem(itemId, writeOff)`. No choice when `writeOff` is null.
* **Tests (Vitest).** Just delete pre-selected and sends `false`; Book as loss sends `true`; no radios without stock.

### Date order and UI rule moves (FR-59, DD-94, DD-97, H7)
* `DATE_ORDER` errors land on the date field of the return, settle, bill edit and party forms (the backend `field`).
* Rules moved to the backend: `itemForm` and `BundleCreationModal` show the backend's validation errors (no stricter local checks; amended 2026-12-30 by DD-101: simple range checks are back); `openBills.ts` no longer sorts (backend order); dues totals render backend sums; `NewPurchasePage` shows `costPerBaseUnit` from `preview_purchase`; `money.ts` `round2` matches Rust (shared vectors test).
* **Tests (Vitest).** `DATE_ORDER` on the date field; `money.test.ts` vectors.

## Save or share as PDF / image (FR-61, DD-100, `feat/share-pdf`)
* **Documents** (`src/components/print/`): `ItemListDocument` and `LedgerDocument` with a common `ShopBand`, styled by `.print-sheet` / `.print-grid` in `src/index.css` (page numbers, repeated table header). `printHost` owns `#print-root` for these and `usePrintBill`; it is held while a file is being written.
* **`src/api/sharePdf.ts`:** `exportToFile` (save dialog, then `export_document`; `ExportConflictError` for the Replace retry), `exportAndShare` (share folder, then `share_files`), `exportFileName`. One export at a time. Browser mode calls `window.print()`.
* **`useRowSelection`:** select mode and an id → row map, so a selection survives paging, search and filters.
* **Dialogs:** `SharePdfDialog` (format PDF / Image, Save, Share, Show in folder, Replace confirm). `ItemSharePdfDialog` wraps it with the optional columns and "Add required quantity" (on by default under the low stock filter; services get none).
* **Inventory:** **Share** shows checkboxes, nothing ticked, and a selection bar ("Choose items to share", Select all N matching, Clear, Cancel, Share N items); row actions, Import and New item are disabled; Enter / Space toggle a row.
* **Dashboard → Inventory:** the low stock card's **Share** sends the one-shot nav param `shareLowStock` (low stock filter on, share mode).
* **`PartyLedgerDrawer`:** **Share** adds checkboxes, every entry ticked, and a footer bar ("Choose entries to share", Select all, Clear, Cancel, Share N entries); settlement edit / delete are disabled. Entries have no id, so they are selected by position; the selection is dropped when the ledger reloads, the party changes or the drawer closes.
* **Parties list:** the **Share ledger** icon on a row opens the drawer with `startSharing`, which starts share mode once per opening (not when the ledger has no entries).
* **Parties list, opening a ledger:** clicking a row, or arrow keys and Enter, opens the party's ledger. The row icons keep their own actions.

## Field errors and contact checks (FR-62, DD-101)
* **`useFieldErrors<K>(problems, { immediate })`** (`src/hooks/useFieldErrors.ts`). The form computes `problems` (field → message or null) from its current values on every render.
  * Returns `error(key)`, `onBlur(key)`, `changed(key?, ...linked)`, `setServerError(key, message)`, `formError`, `setFormError`, `submit()`, `reset()` and `formRef`.
  * `error(key)` is the backend error if there is one, else the problem once shown: after an edit and a blur, after `submit`, or while the key is in `immediate` (used when `phoneCannotRecover`).
  * `changed` runs on every edit: it hides the problem of `key` until the next blur or `submit`, and drops the backend errors of `key` and `linked`, and the form message. `changed()` marks no field.
  * `submit()` returns false when there is a problem, shows every problem and focuses the first `aria-invalid` element inside `formRef`.
  * `onBlur` does nothing when focus moves into `[data-form-actions]` or `[data-modal-close]`.
  * `reset()` runs when a form opens or switches record.
* **Number boxes** (DD-101): every number box is a text box with the shared filter in `src/lib/numberText.ts` (`cleanNumberText`, `parseNumberText`), so there is no unreadable-number state. A lone `-` or `.` is left to the form problems. See `TextInput` and `NumberBox` above.
* **Used by:** the party dialog (`PartiesPage`), `PartySelector` inline create, the Shop Profile (`SettingsPage`), `ItemEditDrawer`, `ItemQuickCreateModal`, `BundleCreationModal`, `ChargeTypeQuickCreateModal`, `ExpenseForm`, `SettlementModal` and `StockAdjustmentForm`.
* **Messages without the hook** clear on any edit: New Sale, New Purchase, the return forms, `BatchSettlementForm`, `LotPriceEditModal`, `OpeningQtyEditModal`, `SetStockDialog`, `SettlementEditModal`.
* **Contact checks:** `src/lib/contactRules.ts` (`phoneProblem`, `phoneCannotRecover`, `taxIdProblem`). The saved value a form opened with is passed in, so an unchanged one is not checked. The Shop Profile upper-cases the tax ID as typed.
* **Base unit lock:** `ItemEditDrawer` shows the backend's reason as a note under the locked box.
* **Guard:** `components/numberBoxes.test.tsx` fails if any source file renders a raw `<input type="number">`.

## Choosing lots (FR-63, DD-102, `feat/lot-choice`)
* **`LotPicker`** (`src/components/domain/LotPicker.tsx`): one row per open lot, oldest first: order badge, code and source, date, purchase price, units left, units used. Clicking a row toggles the pick; a picked row gets an optional quantity box whose placeholder is the preview's figure. "Clear choice" returns to oldest first. Five rows, then "+N more"; picked and used lots are always visible.
* **Rules in `src/lib/lotPicks.ts`:** `togglePick`, `setPickQuantity`, `checkPicks` (above 0, not above the lot's free units, total not above the line), `lotSummary`. The split itself is never computed in TS.
* **Entry row (`RapidBillingRow`):** picks are local state, cleared when the item changes or the line is added, kept when quantity or unit changes. Add is blocked while the picker shows an error.
* **Cart:** `CartLine.lotPicks`; `addItem` never merges a line that has picks. `CartTable` shows "Lots: ..." under the name when the item has two or more open lots or the line has picks, from `totals.lineLots`. It opens `LotPickDialog`, whose changes apply at once.
* **Keyboard:** Alt+L (`pickLots`) enters the list. Up / Down move, Space picks, a digit starts a quantity, Enter goes to Rate, Esc to Qty. The normal Qty → Unit → Rate flow never stops there.
* **Tests:** `pages/lotChoice.test.tsx`, `pages/lotDraw.test.tsx`.
