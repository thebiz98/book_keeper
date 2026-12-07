//! Test Suite: FR-47 / DD-82 — a typed line total survives the save, on real SQLite.
//!
//! The entry rows send `rate = total ÷ qty` at full precision (frontend `src/lib/lineMath.ts`,
//! DD-56 amendment). The backend stores `round2(qty × rate)`, which must be the typed total.
//! Vectors shared with Vitest: `tests/fixtures/line_total_vectors.json`.

mod common;

use book_keeper::core::money::round2;
use book_keeper::core::value_objects::*;
use book_keeper::data::contracts::unit_of_work::UnitOfWork;
use book_keeper::services::contracts::purchase_service::PurchaseService;
use book_keeper::services::contracts::sale_service::SaleService;
use common::fixtures::*;
use common::ledger::*;
use common::*;
use PaymentStatus::*;

fn vectors() -> Vec<(f64, f64)> {
    let text =
        std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/line_total_vectors.json")).unwrap();
    let v: Vec<(f64, f64)> = serde_json::from_str(&text).unwrap();
    assert!(v.len() > 10);
    v
}

#[test]
fn round2_of_qty_times_total_over_qty_is_the_total() {
    for (qty, total) in vectors() {
        assert_eq!(round2(qty * (total / qty)), total, "{qty} × ({total} ÷ {qty})");
    }
}

#[test]
fn a_sale_at_the_derived_rate_saves_the_typed_total_and_no_charge_lines() {
    let db = TestDb::new();
    let inv = InventoryServiceImpl::new(FifoStrategy, db.clone());
    seed_party(&db, 1, "Cust", PartyType::Customer);
    seed_stocked_item(&db, &inv, 1, 50.0, 60.0, 100.0);
    let sales = SaleServiceImpl::new(inv, PaymentServiceImpl, db.clone());

    for (qty, total) in [(3.0, 1000.0), (7.0, 99.99), (3.0, 0.01), (1.0, 2.5), (0.333, 0.5)] {
        let rate = total / qty;
        let id = sales.create_sale(sale_payload(Some(1), Unpaid, 0.0, &[(1, None, qty, rate)])).unwrap().sale_id;
        let mut tx = db.begin_read().unwrap();
        let lines = tx.sales().list_items_by_transaction_id(id).unwrap();
        assert_eq!(lines.iter().map(|l| l.total_amount).collect::<Vec<_>>(), vec![total], "{qty} @ {total}");
        let h = tx.sales().find_transaction_by_id(id).unwrap().unwrap();
        assert_eq!((h.items_subtotal, h.charges_total, h.discounts_total, h.total_amount), (total, 0.0, 0.0, total));
        assert!(tx.bill_charges().list_by_transaction(TransactionType::Sale, id).unwrap().is_empty());
    }
}

#[test]
fn a_purchase_at_the_derived_bundle_cost_saves_the_typed_total_and_its_lot_cost() {
    let db = TestDb::new();
    let inv = InventoryServiceImpl::new(FifoStrategy, db.clone());
    seed_party(&db, 2, "Vendor", PartyType::Vendor);
    seed_stocked_item(&db, &inv, 1, 0.0, 0.0, 100.0);
    {
        let mut tx = db.begin_transaction().unwrap();
        tx.bundles().create(&create_test_bundle(5, 1, "Box", 12.0, None, None)).unwrap();
        tx.commit().unwrap();
    }
    let purchases = PurchaseServiceImpl::new(inv, PaymentServiceImpl, db.clone());

    for (qty, total) in vectors() {
        let cost = total / qty; // per Box
        let id = purchases
            // A zero-value bill must be PAID; any other bill is left unpaid.
            .create_purchase(purchase_payload(Some(2), if total == 0.0 { Paid } else { Unpaid }, 0.0, &[(1, Some(5), qty, cost)]))
            .unwrap()
            .purchase_id;
        let mut tx = db.begin_read().unwrap();
        let lots = tx.purchases().list_items_by_transaction_id(id).unwrap();
        assert_eq!(lots.len(), 1);
        assert_eq!(lots[0].total_amount, total, "{qty} Box @ {total}");
        assert_eq!(lots[0].unit_cost, total / (qty * 12.0), "lot cost per base unit");
        let h = tx.purchases().find_transaction_by_id(id).unwrap().unwrap();
        assert_eq!((h.items_subtotal, h.total_amount), (total, total));
    }
}
