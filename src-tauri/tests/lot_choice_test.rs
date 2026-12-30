// tests/lot_choice_test.rs
//! FR-63 / DD-102: the user picks the lots a sale line draws from. Production services on real
//! SQLite; every scenario ends with the ledger, lot-flow and stock-cache invariants. The draw rules
//! themselves are unit-tested in `core/lot_draw.rs`.

mod common;

use std::sync::Arc;

use book_keeper::core::dtos::*;
use book_keeper::core::error::AppError;
use book_keeper::core::lot_draw::LotPick;
use book_keeper::core::value_objects::*;
use book_keeper::data::contracts::unit_of_work::UnitOfWork;
use book_keeper::services::contracts::inventory_service::InventoryService;
use book_keeper::services::contracts::item_service::ItemService;
use book_keeper::services::contracts::purchase_service::PurchaseService;
use book_keeper::services::contracts::return_service::ReturnService;
use book_keeper::services::contracts::sale_service::SaleService;
use common::invariants::*;
use common::ledger::*;
use common::*;

type Inv = InventoryServiceImpl<FifoStrategy>;
type Acct = AccountingServiceImpl<PaymentServiceImpl>;

struct E {
    db: TestDb,
    inv: Inv,
    items: ItemServiceImpl<Inv>,
    sales: SaleServiceImpl<Inv, PaymentServiceImpl>,
    purchases: PurchaseServiceImpl<Inv, PaymentServiceImpl>,
    rets: ReturnServiceImpl<Inv, PaymentServiceImpl, Acct>,
}

/// One item with lots A (5 @ 40), B (5 @ 50) and C (9 @ 60), oldest first.
struct Lots {
    item: i64,
    a: i64,
    b: i64,
    c: i64,
}

fn any(lot: i64) -> LotPick {
    LotPick { purchase_item_id: lot, quantity: None }
}
fn exact(lot: i64, q: f64) -> LotPick {
    LotPick { purchase_item_id: lot, quantity: Some(q) }
}

/// A line of `qty` at 100 with its picks.
fn line(item: i64, qty: f64, picks: Option<&[LotPick]>) -> CreateSaleItemPayload {
    CreateSaleItemPayload {
        item_id: item,
        bundle_id: None,
        bundle_quantity: qty,
        unit_price: 100.0,
        sale_item_id: None,
        lot_picks: picks.map(<[LotPick]>::to_vec),
    }
}

fn kept(id: i64, l: CreateSaleItemPayload) -> CreateSaleItemPayload {
    CreateSaleItemPayload { sale_item_id: Some(id), ..l }
}

fn bill(lines: Vec<CreateSaleItemPayload>) -> CreateSalePayload {
    let total = lines.iter().map(|l| l.bundle_quantity * l.unit_price).sum();
    CreateSalePayload { items: lines, ..sale_payload(None, PaymentStatus::Paid, total, &[]) }
}

fn as_preview(p: &CreateSalePayload) -> PreviewSalePayload {
    PreviewSalePayload {
        transaction_date: p.transaction_date.clone(),
        party_id: p.party_id,
        payment_status: Some(p.payment_status),
        paid_amount: Some(p.paid_amount),
        payment_mode: p.payment_mode.clone(),
        notes: p.notes.clone(),
        items: p.items.clone(),
        charges: vec![],
        confirm_move_settlements: false,
    }
}

fn message<T: std::fmt::Debug>(r: Result<T, AppError>) -> String {
    match r {
        Err(AppError::ValidationError { field, message }) => {
            assert_eq!(field, "lot_picks", "{message}");
            message
        }
        other => panic!("expected ValidationError(lot_picks), got {other:?}"),
    }
}

impl E {
    fn new() -> Self {
        let db = TestDb::new();
        let inv = InventoryServiceImpl::new(FifoStrategy, db.clone());
        let acct = AccountingServiceImpl::new(PaymentServiceImpl, db.clone());
        E {
            items: ItemServiceImpl::new(db.clone(), Arc::new(db.indexer()), inv.clone()),
            sales: SaleServiceImpl::new(inv.clone(), PaymentServiceImpl, db.clone()),
            purchases: PurchaseServiceImpl::new(inv.clone(), PaymentServiceImpl, db.clone()),
            rets: ReturnServiceImpl::new(inv.clone(), PaymentServiceImpl, acct, db.clone()),
            inv,
            db,
        }
    }
    fn item(&self, name: &str) -> i64 {
        self.items
            .create_item(CreateItemPayload {
                item_type: None, service_cost: None, components: None, low_stock_threshold: None,
                name: name.into(), category: None, barcode: None, base_unit: "PCS".into(), mrp: None,
                default_sale_price: 100.0, initial_stock: None, initial_cost: None, bundles: None,
            })
            .unwrap()
    }
    fn lot(&self, item: i64, qty: f64, cost: f64) -> i64 {
        let p = self
            .purchases
            .create_purchase(purchase_payload(None, PaymentStatus::Paid, qty * cost, &[(item, None, qty, cost)]))
            .unwrap()
            .purchase_id;
        self.purchases.get_purchase_details(p).unwrap().items[0].purchase_item.id
    }
    fn lots(&self) -> Lots {
        let item = self.item("Pen");
        Lots { item, a: self.lot(item, 5.0, 40.0), b: self.lot(item, 5.0, 50.0), c: self.lot(item, 9.0, 60.0) }
    }
    fn sell(&self, lines: Vec<CreateSaleItemPayload>) -> i64 {
        self.sales.create_sale(bill(lines)).unwrap().sale_id
    }
    /// `(lot, depleted)` per line of a sale, in draw order.
    fn drawn(&self, sale: i64) -> Vec<Vec<(i64, f64)>> {
        self.sales
            .get_sale_details(sale)
            .unwrap()
            .items
            .iter()
            .map(|d| d.allocations.iter().map(|a| (a.purchase_item_id, a.quantity_depleted)).collect())
            .collect()
    }
    fn line_ids(&self, sale: i64) -> Vec<i64> {
        self.sales.get_sale_details(sale).unwrap().items.iter().map(|d| d.sale_item.id).collect()
    }
    fn left(&self, lot: i64) -> f64 {
        self.db.begin_read().unwrap().purchases().find_purchase_item_by_id(lot).unwrap().unwrap().remaining_quantity
    }
    fn snap(&self) -> String {
        let c = self.db.pool.get().unwrap();
        [
            "SELECT group_concat(id||':'||remaining_quantity||':'||unit_cost) FROM purchase_items",
            "SELECT group_concat(id||':'||current_stock) FROM items",
            "SELECT group_concat(id||':'||sale_item_id||':'||purchase_item_id||':'||quantity_depleted||':'||returned_quantity) FROM sale_stock_allocations",
            "SELECT group_concat(id||':'||quantity||':'||total_amount) FROM sale_items",
            "SELECT group_concat(id||':'||total_amount||':'||COALESCE(updated_at,'-')) FROM sale_transactions",
            "SELECT group_concat(id||':'||amount_paid) FROM payment_settlements",
        ]
        .map(|q| c.query_row(q, [], |r| r.get::<_, Option<String>>(0)).unwrap().unwrap_or_default())
        .join("|")
    }
    fn check(&self) {
        assert_ledger_invariant(&self.db);
        assert_lot_flow_invariant(&self.db);
        let mut tx = self.db.begin_read().unwrap();
        let bad = self.inv.verify_stock_cache(&mut *tx).unwrap();
        assert!(bad.is_empty(), "stock cache drift: {bad:?}");
    }
    /// The units each line of a bill preview takes, per lot in list order, without zeros.
    fn previewed(&self, id: Option<i64>, p: &CreateSalePayload) -> Vec<Vec<(i64, f64)>> {
        let v = self.sales.preview_sale(id, as_preview(p)).unwrap();
        assert!(v.errors.is_empty(), "{:?}", v.errors);
        v.line_lots.iter().map(used).collect()
    }
    fn return_payload(&self, sale: i64, item: i64, sale_item: i64, qty: f64) -> CustomerReturnPayload {
        CustomerReturnPayload {
            original_sale_id: Some(sale),
            party_id: None,
            return_date: DAY.into(),
            settlement_type: SettlementType::Refund,
            reason: None,
            notes: None,
            items: vec![CustomerReturnItemPayload {
                item_id: item,
                sale_item_id: Some(sale_item),
                quantity: qty,
                unit_price: 100.0,
                condition: StockCondition::Restockable,
                unit_cost_override: None,
            }],
            replacement_items: vec![],
        }
    }
}

fn used(l: &LineLots) -> Vec<(i64, f64)> {
    l.lots.iter().filter(|x| x.draw_quantity > 0.0).map(|x| (x.purchase_item_id, x.draw_quantity)).collect()
}

// ---- New sales ---------------------------------------------------------------------------------

#[test]
fn a_picked_lot_is_used_first_and_the_oldest_fill_the_rest() {
    let e = E::new();
    let l = e.lots();
    let s = e.sell(vec![line(l.item, 7.0, Some(&[any(l.b)]))]);
    assert_eq!(e.drawn(s), [[(l.b, 5.0), (l.a, 2.0)]]);
    let d = e.sales.get_sale_details(s).unwrap();
    assert_eq!(d.items[0].cost_amount, 5.0 * 50.0 + 2.0 * 40.0);
    assert_eq!((e.left(l.a), e.left(l.b), e.left(l.c)), (3.0, 0.0, 9.0));
    e.check();
}

#[test]
fn the_pick_order_and_typed_quantities_are_respected() {
    let e = E::new();
    let l = e.lots();
    assert_eq!(e.drawn(e.sell(vec![line(l.item, 7.0, Some(&[any(l.b), any(l.c)]))])), [[(l.b, 5.0), (l.c, 2.0)]]);
    // 3 from A and 2 from C, although A is the oldest and has more.
    assert_eq!(e.drawn(e.sell(vec![line(l.item, 5.0, Some(&[exact(l.a, 3.0), exact(l.c, 2.0)]))])), [[(l.a, 3.0), (l.c, 2.0)]]);
    // A typed quantity is exact: the rest skips A.
    assert_eq!(e.drawn(e.sell(vec![line(l.item, 2.5, Some(&[exact(l.a, 0.5)]))])), [[(l.a, 0.5), (l.c, 2.0)]]);
    e.check();
}

#[test]
fn none_and_an_empty_list_are_oldest_first() {
    let e = E::new();
    let l = e.lots();
    assert_eq!(e.drawn(e.sell(vec![line(l.item, 6.0, None)])), [[(l.a, 5.0), (l.b, 1.0)]]);
    assert_eq!(e.drawn(e.sell(vec![line(l.item, 5.0, Some(&[]))])), [[(l.b, 4.0), (l.c, 1.0)]]);
    e.check();
}

#[test]
fn bad_picks_are_refused_with_the_lot_named_and_nothing_is_saved() {
    let e = E::new();
    let l = e.lots();
    let other = e.item("Eraser");
    let foreign = e.lot(other, 5.0, 10.0);
    let code = e.inv.get_item_lots(l.item).unwrap()[0].transaction_code.clone();
    let before = e.snap();
    let refuse = |qty: f64, picks: &[LotPick]| {
        let p = bill(vec![line(l.item, qty, Some(picks))]);
        let pv = e.sales.preview_sale(None, as_preview(&p)).unwrap();
        let m = message(e.sales.create_sale(p));
        // The preview reports the same words and still lists the lots.
        assert_eq!((pv.errors[0].field.as_str(), pv.errors[0].message.as_str()), ("lot_picks", m.as_str()));
        assert_eq!(pv.line_lots[0].pick_error.as_deref(), Some(m.as_str()));
        assert_eq!(pv.line_lots[0].lots.len(), 3);
        assert_eq!(pv.total_amount, qty * 100.0);
        m
    };
    let m = refuse(7.0, &[exact(l.a, 6.0)]);
    assert!(m.contains(&code) && m.contains("only 5 PCS free"), "{m}");
    assert!(refuse(3.0, &[exact(l.a, 2.0), exact(l.b, 2.0)]).contains("add up to 4 PCS, but the line needs 3 PCS"));
    assert!(refuse(3.0, &[any(l.a), any(l.a)]).contains("picked twice"));
    assert!(refuse(3.0, &[exact(l.a, 0.0)]).contains("greater than 0"));
    assert!(refuse(3.0, &[exact(l.a, -1.0)]).contains("greater than 0"));
    assert!(refuse(3.0, &[any(foreign)]).contains("does not belong"));
    assert!(refuse(3.0, &[any(9_999)]).contains("does not belong"));
    assert!(refuse(18.0, &[exact(l.a, 3.0)]).contains("1 PCS have no lot"));
    assert_eq!(e.snap(), before);
    e.check();
}

#[test]
fn more_than_the_stock_is_still_the_stock_error() {
    let e = E::new();
    let l = e.lots();
    let r = e.sales.create_sale(bill(vec![line(l.item, 20.0, Some(&[any(l.b)]))]));
    assert!(matches!(r, Err(AppError::InsufficientStockError { available, .. }) if available == 19.0), "{r:?}");
}

#[test]
fn a_lot_used_up_since_it_was_picked_falls_back_unless_a_quantity_was_typed() {
    let e = E::new();
    let l = e.lots();
    e.sell(vec![line(l.item, 5.0, Some(&[any(l.b)]))]);
    assert_eq!(e.drawn(e.sell(vec![line(l.item, 1.0, Some(&[any(l.b)]))])), [[(l.a, 1.0)]]);
    assert!(message(e.sales.create_sale(bill(vec![line(l.item, 1.0, Some(&[exact(l.b, 1.0)]))]))).contains("only 0 PCS free"));
    e.check();
}

#[test]
fn picks_win_over_an_earlier_automatic_line_of_the_same_item() {
    let e = E::new();
    let l = e.lots();
    let p = bill(vec![line(l.item, 5.0, None), line(l.item, 4.0, Some(&[any(l.a)]))]);
    let shown = e.previewed(None, &p);
    let s = e.sales.create_sale(p).unwrap().sale_id;
    assert_eq!(e.drawn(s), [vec![(l.a, 1.0), (l.b, 4.0)], vec![(l.a, 4.0)]]);
    assert_eq!(shown, e.drawn(s), "the preview shows what is saved");
    e.check();
}

#[test]
fn a_service_shares_component_lots_with_a_picked_line_and_takes_no_picks_itself() {
    let e = E::new();
    let l = e.lots();
    let service = e
        .items
        .create_item(CreateItemPayload {
            item_type: Some(ItemType::Service), service_cost: None, low_stock_threshold: None,
            components: Some(vec![ServiceComponentInput { component_item_id: l.item, quantity_per_unit: 2.0 }]),
            name: "Engraving".into(), category: None, barcode: None, base_unit: "JOB".into(), mrp: None,
            default_sale_price: 100.0, initial_stock: None, initial_cost: None, bundles: None,
        })
        .unwrap();
    let s = e.sell(vec![line(service, 2.0, None), line(l.item, 3.0, Some(&[any(l.a)]))]);
    assert_eq!(e.drawn(s), [vec![(l.a, 2.0), (l.b, 2.0)], vec![(l.a, 3.0)]]);
    assert!(message(e.sales.create_sale(bill(vec![line(service, 1.0, Some(&[any(l.c)]))]))).contains("service"));
    e.check();
}

#[test]
fn a_pack_line_picks_in_base_units() {
    let e = E::new();
    let l = e.lots();
    let boxed = e
        .items
        .create_bundle(CreateBundlePayload { item_id: Some(l.item), bundle_name: "Box".into(), units_per_bundle: 3.0, barcode: None, default_bundle_price: None, mrp: None })
        .unwrap();
    let mut row = line(l.item, 2.0, Some(&[exact(l.c, 4.0)]));
    row.bundle_id = Some(boxed.id);
    assert_eq!(e.drawn(e.sell(vec![row])), [[(l.c, 4.0), (l.a, 2.0)]]);
    e.check();
}

#[test]
fn the_entry_row_preview_respects_picks_on_both_sides() {
    let e = E::new();
    let l = e.lots();
    let prior = [
        PriorLine { item_id: l.item, quantity: 2.0, lot_picks: vec![] },
        PriorLine { item_id: l.item, quantity: 3.0, lot_picks: vec![any(l.b)] },
    ];
    let d = e.inv.preview_lot_draw(l.item, 7.0, &prior, &[any(l.b), any(l.c)]).unwrap();
    let row = |i: usize| (d.lots[i].free_quantity, d.lots[i].draw_quantity, d.lots[i].pick_order);
    assert_eq!((row(0), row(1), row(2)), ((5.0, 0.0, None), (2.0, 2.0, Some(1)), (9.0, 5.0, Some(2))));
    assert_eq!((d.draw_cost, d.shortfall, d.pick_error), (2.0 * 50.0 + 5.0 * 60.0, 0.0, None));
    assert_eq!(d.lots[0].transaction_date, DAY);
    // A bad pick is data: the lots stay listed.
    let d = e.inv.preview_lot_draw(l.item, 7.0, &prior, &[exact(l.b, 3.0)]).unwrap();
    assert!(d.pick_error.unwrap().contains("only 2 PCS free"));
    assert_eq!(d.lots.len(), 3);
}

// ---- What happens to a hand-picked sale afterwards -----------------------------------------------

#[test]
fn returns_undo_reprice_and_delete_follow_the_picked_lots() {
    let e = E::new();
    let l = e.lots();
    let s = e.sell(vec![line(l.item, 7.0, Some(&[any(l.c), any(l.b)]))]);
    assert_eq!(e.drawn(s), [[(l.c, 7.0)]]);
    e.sales.delete_sale(s).unwrap();
    assert_eq!((e.left(l.a), e.left(l.b), e.left(l.c)), (5.0, 5.0, 9.0));
    e.check();

    let s = e.sell(vec![line(l.item, 7.0, Some(&[any(l.b), any(l.a)]))]);
    let sid = e.line_ids(s)[0];
    // The last pick goes back first: 2 of A, then 1 of B.
    let r = e.rets.create_customer_return(e.return_payload(s, l.item, sid, 3.0)).unwrap();
    assert_eq!((e.left(l.a), e.left(l.b)), (5.0, 1.0));
    e.check();
    e.rets.delete_return(r.return_id).unwrap();
    assert_eq!((e.left(l.a), e.left(l.b)), (3.0, 0.0));
    e.check();
    e.purchases.update_lot_purchase_price(UpdateLotPricePayload { purchase_item_id: l.b, unit_price: 55.0 }).unwrap();
    assert_eq!(e.sales.get_sale_details(s).unwrap().items[0].cost_amount, 5.0 * 55.0 + 2.0 * 40.0);
    e.check();
}

// ---- Editing saved bills ---------------------------------------------------------------------------

#[test]
fn an_edit_can_move_a_line_to_other_lots() {
    let e = E::new();
    let l = e.lots();
    let s = e.sell(vec![line(l.item, 7.0, None), line(l.item, 1.0, None)]);
    let ids = e.line_ids(s);
    assert_eq!(e.drawn(s), [vec![(l.a, 5.0), (l.b, 2.0)], vec![(l.b, 1.0)]]);
    let p = bill(vec![
        kept(ids[0], line(l.item, 7.0, Some(&[any(l.b), exact(l.c, 3.0)]))),
        kept(ids[1], line(l.item, 1.0, None)),
    ]);
    let shown = e.previewed(Some(s), &p);
    e.sales.update_sale(s, p).unwrap();
    // B has 4 for this line: the other line keeps its unit.
    assert_eq!(e.drawn(s), [vec![(l.b, 4.0), (l.c, 3.0)], vec![(l.b, 1.0)]]);
    assert_eq!(shown, e.drawn(s));
    assert_eq!(e.line_ids(s), ids);
    assert_eq!((e.left(l.a), e.left(l.b), e.left(l.c)), (5.0, 0.0, 6.0));
    e.check();
    // An empty list = back to oldest first.
    let p = bill(vec![kept(ids[0], line(l.item, 7.0, Some(&[]))), kept(ids[1], line(l.item, 1.0, None))]);
    e.sales.update_sale(s, p).unwrap();
    assert_eq!(e.drawn(s)[0], [(l.a, 5.0), (l.b, 2.0)]);
    e.check();
}

#[test]
fn without_a_lot_list_an_edit_leaves_picked_lots_alone() {
    let e = E::new();
    let l = e.lots();
    let s = e.sell(vec![line(l.item, 6.0, Some(&[any(l.c)]))]);
    let id = e.line_ids(s)[0];
    let edit = |q: f64| e.sales.update_sale(s, bill(vec![kept(id, line(l.item, q, None))])).unwrap();
    let before = e.drawn(s);
    edit(6.0);
    assert_eq!(e.drawn(s), before);
    edit(8.0); // the extra is oldest first
    assert_eq!(e.drawn(s), [[(l.c, 6.0), (l.a, 2.0)]]);
    edit(5.0); // cuts give back the last drawn first
    assert_eq!(e.drawn(s), [[(l.c, 5.0)]]);
    e.check();
}

#[test]
fn an_edit_can_change_quantity_and_lots_together_and_add_a_picked_line() {
    let e = E::new();
    let l = e.lots();
    let s = e.sell(vec![line(l.item, 5.0, None)]);
    let id = e.line_ids(s)[0];
    let p = bill(vec![kept(id, line(l.item, 9.0, Some(&[any(l.c)]))), line(l.item, 5.0, Some(&[any(l.a)]))]);
    let shown = e.previewed(Some(s), &p);
    e.sales.update_sale(s, p).unwrap();
    assert_eq!(e.drawn(s), [vec![(l.c, 9.0)], vec![(l.a, 5.0)]]);
    assert_eq!(shown, e.drawn(s));
    e.check();
}

#[test]
fn the_edit_preview_shows_saved_lots_including_a_used_up_one() {
    let e = E::new();
    let l = e.lots();
    let s = e.sell(vec![line(l.item, 7.0, Some(&[any(l.b)]))]);
    let id = e.line_ids(s)[0];
    let v = e.sales.preview_sale(Some(s), as_preview(&bill(vec![kept(id, line(l.item, 7.0, None))]))).unwrap();
    let rows: Vec<_> = v.line_lots[0].lots.iter().map(|x| (x.purchase_item_id, x.free_quantity, x.draw_quantity)).collect();
    // As if the line gave its units back: B is listed although it has nothing left in stock.
    assert_eq!(rows, [(l.a, 5.0, 2.0), (l.b, 5.0, 5.0), (l.c, 9.0, 0.0)]);
    assert_eq!(v.line_lots[0].draw_cost, 5.0 * 50.0 + 2.0 * 40.0);
    // Raising the quantity adds the extra to what the line holds.
    let v = e.sales.preview_sale(Some(s), as_preview(&bill(vec![kept(id, line(l.item, 11.0, None))]))).unwrap();
    assert_eq!(used(&v.line_lots[0]), [(l.a, 5.0), (l.b, 5.0), (l.c, 1.0)]);
}

#[test]
fn a_refused_lot_change_leaves_the_bill_as_it_was() {
    let e = E::new();
    let l = e.lots();
    let s = e.sell(vec![line(l.item, 7.0, None)]);
    let id = e.line_ids(s)[0];
    let before = e.snap();
    let bad = bill(vec![kept(id, line(l.item, 7.0, Some(&[exact(l.b, 6.0)])))]);
    assert!(message(e.sales.update_sale(s, bad)).contains("only 5 PCS free"));
    assert_eq!(e.snap(), before);

    let change = || bill(vec![kept(id, line(l.item, 7.0, Some(&[any(l.c)])))]);
    // A deleted item's line is frozen (DD-90).
    e.items.delete_item(l.item, false).unwrap();
    assert!(matches!(e.sales.update_sale(s, change()), Err(AppError::DeletedReference { .. })));
    e.items.restore_item(l.item).unwrap();
    // A bill with a return stays locked.
    e.rets.create_customer_return(e.return_payload(s, l.item, id, 1.0)).unwrap();
    assert!(matches!(e.sales.update_sale(s, change()), Err(AppError::BillLocked { code, .. }) if code == "LINKED_RETURNS"));
    assert_eq!(e.drawn(s), [[(l.a, 5.0), (l.b, 2.0)]]);
    e.check();
}

#[test]
fn replacing_the_item_of_a_line_uses_the_new_items_picks() {
    let e = E::new();
    let l = e.lots();
    let other = e.item("Eraser");
    let (x, y) = (e.lot(other, 4.0, 10.0), e.lot(other, 4.0, 12.0));
    let s = e.sell(vec![line(l.item, 3.0, None)]);
    let id = e.line_ids(s)[0];
    e.sales.update_sale(s, bill(vec![kept(id, line(other, 5.0, Some(&[any(y)])))])).unwrap();
    assert_eq!(e.drawn(s), [[(y, 4.0), (x, 1.0)]]);
    assert_eq!(e.left(l.a), 5.0);
    e.check();
}

#[test]
fn a_fractional_split_adds_up() {
    let e = E::new();
    let item = e.item("Ribbon");
    let (a, b) = (e.lot(item, 0.3, 10.0), e.lot(item, 0.3, 20.0));
    let s = e.sell(vec![line(item, 0.4, Some(&[exact(b, 0.1)]))]);
    let total: f64 = e.drawn(s)[0].iter().map(|x| x.1).sum();
    assert!((total - 0.4).abs() < 1e-9, "{total}");
    assert_eq!(e.drawn(s)[0][0], (b, 0.1));
    assert!((e.left(a) + e.left(b) - 0.2).abs() < 1e-9);
    e.check();
}
