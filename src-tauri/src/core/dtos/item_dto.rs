use serde::{Deserialize, Serialize};
use crate::core::value_objects::{ItemType, LotSource};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CreateItemPayload {
    pub name: String,
    pub category: Option<String>,
    pub barcode: Option<String>,
    pub base_unit: String,
    pub mrp: Option<f64>,
    pub default_sale_price: f64,
    pub initial_stock: Option<f64>,
    pub initial_cost: Option<f64>,
    pub bundles: Option<Vec<CreateBundlePayload>>,
    /// `None` => `PHYSICAL`.
    #[serde(default)]
    pub item_type: Option<ItemType>,
    /// `None` => 5 (DEFAULT_LOW_STOCK_THRESHOLD). 0 = never low.
    #[serde(default)]
    pub low_stock_threshold: Option<f64>,
    /// SERVICE only (FR-36): intended cost per service unit, >= 0 or `None`.
    #[serde(default)]
    pub service_cost: Option<f64>,
    /// SERVICE only (FR-36): the bill of materials.
    #[serde(default)]
    pub components: Option<Vec<ServiceComponentInput>>,
}

/// One component of a service (FR-36): base units of a physical item used by one service unit.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ServiceComponentInput {
    pub component_item_id: i64,
    pub quantity_per_unit: f64,
}

/// Component row of a service as the edit drawer shows it (FR-36).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ServiceComponentView {
    pub component_item_id: i64,
    pub name: String,
    pub base_unit: String,
    pub quantity_per_unit: f64,
    pub current_stock: f64,
}

/// Input of `preview_service_cost` (FR-36, DD-56): the unsaved component list and Service cost.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PreviewServiceCostPayload {
    #[serde(default)]
    pub components: Vec<ServiceComponentInput>,
    #[serde(default)]
    pub service_cost: Option<f64>,
}

/// Cost of one service unit at today's FIFO lots (FR-36).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ServiceCostPreview {
    /// FIFO cost of the components one unit would draw now.
    pub components_cost: f64,
    /// `max(0, service_cost - components_cost)`.
    pub misc_cost: f64,
    /// `components_cost + misc_cost`.
    pub unit_cost: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UpdateItemPayload {
    pub name: String,
    pub category: Option<String>,
    pub barcode: Option<String>,
    pub base_unit: String,
    pub mrp: Option<f64>,
    pub default_sale_price: f64,
    /// `None` => keep the current type. A different type is rejected (FR-36).
    #[serde(default)]
    pub item_type: Option<ItemType>,
    /// `None` => keep the current level.
    #[serde(default)]
    pub low_stock_threshold: Option<f64>,
    /// SERVICE only: full replacement (`None` clears the Service cost).
    #[serde(default)]
    pub service_cost: Option<f64>,
    /// SERVICE only: `Some(list)` replaces the components, `None` keeps them.
    #[serde(default)]
    pub components: Option<Vec<ServiceComponentInput>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CreateBundlePayload {
    pub item_id: Option<i64>,
    pub bundle_name: String,
    pub units_per_bundle: f64,
    pub mrp: Option<f64>,
    pub default_bundle_price: Option<f64>,
    pub barcode: Option<String>,
}

/// Full replacement of a bundle's editable fields (DD-28: any field, no reference guard).
/// A bundle cannot be moved to another item.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UpdateBundlePayload {
    pub bundle_name: String,
    pub units_per_bundle: f64,
    pub mrp: Option<f64>,
    pub default_bundle_price: Option<f64>,
    pub barcode: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BundleSuggestion {
    pub bundle_name: String,
    pub units_per_bundle: f64,
    pub usage_count: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ItemSearchResult {
    #[serde(alias = "id")]
    pub item_id: i64,
    pub name: String,
    pub category: Option<String>,
    pub barcode: Option<String>,
    pub base_unit: String,
    #[serde(default)]
    pub item_type: ItemType,
    pub mrp: Option<f64>,
    pub default_sale_price: f64,
    pub current_stock: f64,
    pub is_low_stock: bool,
    #[serde(default = "crate::core::stock_rules::default_low_stock_threshold")]
    pub low_stock_threshold: f64,
    pub bundles: Vec<ItemBundleSearchResult>,
    /// Set when the hit came from a bundle barcode row (scanner on a pack barcode).
    #[serde(default)]
    pub matched_bundle_id: Option<i64>,
    /// SERVICE only (FR-36): intended cost per unit.
    #[serde(default)]
    pub service_cost: Option<f64>,
    /// SERVICE only (FR-36): "Can make N" from the components' stock; `None` without components.
    #[serde(default)]
    pub can_make: Option<i64>,
    /// FR-45: `false` for a deleted item (only `get_item` can return one).
    #[serde(default = "default_true")]
    pub is_active: bool,
}

fn default_true() -> bool {
    true
}

/// FR-45: what deleting an item would do, computed by the backend (DD-56). Writes nothing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ItemDeletePreview {
    pub item_id: i64,
    pub name: String,
    pub item_type: ItemType,
    pub stock: f64,
    pub base_unit: String,
    /// `SUM(remaining_quantity * unit_cost)` of the item's lots.
    pub stock_value: f64,
    /// Active services that use the item as a component.
    pub blocking_services: Vec<String>,
    pub can_delete: bool,
    /// Why `can_delete` is false (backend sentence).
    pub reason: Option<String>,
    /// FR-45 A1 (DD-79): what `delete_item` would do. HARD = never used, removed permanently.
    pub mode: DeleteMode,
    /// Why the item is SOFT (where it is used); empty for HARD.
    pub reasons_used: Vec<String>,
    /// FR-58 / DD-93: what "Book as loss" would write off (dry run of the delete with `write_off`).
    /// `None` without stock, for HARD, or when the delete is blocked.
    #[serde(default)]
    pub write_off: Option<WriteOffPreview>,
}

/// FR-58: the reduction a write-off delete would post: the whole stock at its FIFO cost.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WriteOffPreview {
    pub quantity: f64,
    pub base_unit: String,
    pub loss: f64,
}

/// FR-45 A1: how a delete is carried out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DeleteMode {
    /// Never used anywhere: removed permanently.
    Hard,
    /// Used in past records: `is_active = 0`, can be restored.
    Soft,
}

/// `delete_item` result.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeleteItemResult {
    pub mode: DeleteMode,
    /// FR-58: the THEFT_LOST adjustment posted by a write-off delete.
    #[serde(default)]
    pub adjustment_id: Option<i64>,
}

/// One row of the Deleted items list (FR-45).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeletedItemRow {
    pub item_id: i64,
    pub name: String,
    pub item_type: ItemType,
    pub category: Option<String>,
    pub base_unit: String,
    pub current_stock: f64,
    pub stock_value: f64,
    /// `updated_at` (the delete time: every other write to a deleted item is rejected).
    pub deleted_at: String,
    /// A1 (DD-79): never used, so it can be removed permanently from this list.
    #[serde(default)]
    pub can_purge: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ItemBundleSearchResult {
    #[serde(alias = "id")]
    pub bundle_id: i64,
    pub bundle_name: String,
    pub units_per_bundle: f64,
    #[serde(alias = "default_bundle_price")]
    pub bundle_price: Option<f64>,
    /// Suggested sale rate per pack: `bundle_price`, else `round2(default_sale_price x units_per_bundle)`.
    #[serde(default)]
    pub default_rate: f64,
    pub barcode: Option<String>,
}

/// Suggested sale rate per pack: the bundle's own price, else `round2(item price x units)`.
pub fn bundle_default_rate(b: &crate::core::entities::ItemBundle, item_default_sale_price: f64) -> f64 {
    b.default_bundle_price
        .unwrap_or_else(|| crate::core::money::round2(item_default_sale_price * b.units_per_bundle))
}

/// `create_bundle` / `update_bundle` result: the saved bundle plus its suggested rate (DD-56).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SavedBundle {
    #[serde(flatten)]
    pub bundle: crate::core::entities::ItemBundle,
    pub default_rate: f64,
}

impl SavedBundle {
    pub fn new(bundle: crate::core::entities::ItemBundle, item_default_sale_price: f64) -> Self {
        let default_rate = bundle_default_rate(&bundle, item_default_sale_price);
        Self { bundle, default_rate }
    }
}

impl std::ops::Deref for SavedBundle {
    type Target = crate::core::entities::ItemBundle;
    fn deref(&self) -> &Self::Target {
        &self.bundle
    }
}

impl ItemBundleSearchResult {
    /// Search/catalog row of a bundle (DD-56: the suggested rate is computed here, not in the UI).
    pub fn from_bundle(b: crate::core::entities::ItemBundle, item_default_sale_price: f64) -> Self {
        let default_rate = bundle_default_rate(&b, item_default_sale_price);
        Self {
            bundle_id: b.id,
            bundle_name: b.bundle_name,
            units_per_bundle: b.units_per_bundle,
            bundle_price: b.default_bundle_price,
            default_rate,
            barcode: b.barcode,
        }
    }
}

/// Lot inspector row (any source): the lot joined with its header (code, source, date, vendor).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ItemLot {
    pub purchase_item_id: i64,
    pub purchase_transaction_id: i64,
    pub transaction_code: String,
    pub source: LotSource,
    pub transaction_date: String,
    pub vendor_name: Option<String>,
    pub pack_label: Option<String>,
    pub pack_quantity: f64,
    pub quantity: f64,
    pub remaining_quantity: f64,
    pub unit_cost: f64,
    /// DD-92 (S7): 1-based place in the FIFO draw (entry order, by id) among lots with stock left;
    /// `None` for a used-up lot.
    #[serde(default)]
    pub fifo_rank: Option<i64>,
    /// DD-97: the price the lot was entered at, per pack when it has a pack label, else per base
    /// unit (4 decimals). It is what the Edit Purchase Price modal starts from and what
    /// `update_lot_purchase_price` takes.
    #[serde(default)]
    pub entry_price: f64,
}

/// One open lot in a sale-row lot draw (FR-31).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LotDrawLot {
    pub purchase_item_id: i64,
    pub transaction_code: String,
    pub source: LotSource,
    pub unit_cost: f64,
    pub remaining_quantity: f64,
    /// Part of the requested quantity taken from this lot, after the prior lines' quantity is consumed first.
    pub draw_quantity: f64,
    /// FR-63: units this line may pick from the lot (what earlier lines' picks leave).
    #[serde(default)]
    pub free_quantity: f64,
    /// Date of the lot's bill.
    #[serde(default)]
    pub transaction_date: String,
    /// 1-based place in the user's picks; `None` = not picked.
    #[serde(default)]
    pub pick_order: Option<i64>,
}

/// The lots of one line and what it takes from each (FR-63).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct LineLots {
    /// In the strategy's order (oldest first).
    pub lots: Vec<LotDrawLot>,
    pub draw_cost: f64,
    /// Why the picks cannot be used; saving would be refused with the same message.
    #[serde(default)]
    pub pick_error: Option<String>,
}

/// Base-unit quantity of an earlier cart line (FR-31, FR-37): the backend expands service lines
/// into their components, the UI only maps its rows.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PriorLine {
    pub item_id: i64,
    pub quantity: f64,
    /// FR-63: the lots that line picked; they are served before any automatic line.
    #[serde(default)]
    pub lot_picks: Vec<crate::core::lot_draw::LotPick>,
}

/// One component's draw inside a service line's lot draw (FR-37).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LotDrawComponent {
    pub item_id: i64,
    pub name: String,
    pub base_unit: String,
    /// Base units of the component this line consumes.
    pub quantity: f64,
    pub lots: Vec<LotDrawLot>,
    pub draw_cost: f64,
    pub available: f64,
    pub shortfall: f64,
}

/// Read-only FIFO draw for the sale entry row (FR-31, DD-60, FR-37). For a physical item `lots` is
/// the draw and `line_cost == draw_cost`; for a service `lots` is empty and `components` carries
/// the per-component draws.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LotDraw {
    pub lots: Vec<LotDrawLot>,
    pub draw_cost: f64,
    pub available: f64,
    pub shortfall: f64,
    #[serde(default)]
    pub components: Vec<LotDrawComponent>,
    /// Service: components' FIFO cost (same as `draw_cost`).
    #[serde(default)]
    pub components_cost: f64,
    /// Service: `max(0, round2(service_cost x quantity) - components_cost)`; physical: 0.
    #[serde(default)]
    pub misc_cost: f64,
    /// `components_cost + misc_cost` for a service, `draw_cost` for a physical item.
    #[serde(default)]
    pub line_cost: f64,
    /// FR-63: why the picks cannot be used; the lots are still listed.
    #[serde(default)]
    pub pick_error: Option<String>,
}

/// One bill that contains an item (Item details drawer, FR-23). Each bill appears once per item.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ItemBillRef {
    pub bill_id: i64,
    pub transaction_code: String,
    pub transaction_date: String,
    pub party_name: Option<String>,
}

/// Inventory catalog query. `search` goes through the FTS indexer; `category` and
/// `low_stock_only` still apply while searching. Defaults: page 1, limit 50 (max 200),
/// `low_stock_only = false`. Blank `category` / `search` mean no filter.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct CatalogFilter {
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub low_stock_only: Option<bool>,
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub page: Option<usize>,
    #[serde(default)]
    pub limit: Option<usize>,
}
