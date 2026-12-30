//! Phone / tax ID format rules as enforced by the party and shop setting services. A stored value
//! that predates the rules never blocks other edits; a changed one must be valid.

mod common;

use std::sync::Arc;
use book_keeper::core::entities::*;
use book_keeper::core::error::AppError;
use book_keeper::core::value_objects::PartyType;
use book_keeper::services::contracts::party_service::PartyService;
use book_keeper::services::contracts::shop_setting_service::ShopSettingService;
use common::*;

fn refused<T: std::fmt::Debug>(r: Result<T, AppError>, expected: &str) {
    match r {
        Err(AppError::ValidationError { field, .. }) => assert_eq!(field, expected),
        other => panic!("expected a {expected} validation error, got {other:?}"),
    }
}

fn create(phone: &str) -> CreatePartyPayload {
    CreatePartyPayload { name: "Ravi".into(), phone: Some(phone.into()), party_type: PartyType::Customer, notes: None, opening_balance: None }
}

fn update(phone: Option<&str>, notes: &str) -> UpdatePartyPayload {
    UpdatePartyPayload {
        name: "Ravi".into(),
        phone: phone.map(Into::into),
        party_type: PartyType::Customer,
        notes: Some(notes.into()),
        opening_balance: None,
    }
}

#[test]
fn party_create_and_update_refuse_a_bad_phone() {
    let db = TestDb::new();
    let svc = PartyServiceImpl::new(db.clone(), Arc::new(db.party_index()));
    refused(svc.create_party(create("98765")), "phone");
    assert!(svc.list_parties(None, Some(true)).unwrap().is_empty());

    let id = svc.create_party(create(" +91 98765 43210 ")).unwrap();
    assert_eq!(svc.get_party(id).unwrap().phone.as_deref(), Some("+91 98765 43210"), "stored as typed, trimmed");
    refused(svc.update_party(id, update(Some("12345"), "x")), "phone");
    assert_eq!(svc.get_party(id).unwrap().phone.as_deref(), Some("+91 98765 43210"));
}

#[test]
fn party_with_an_old_invalid_phone_can_still_be_edited() {
    let db = TestDb::new();
    let svc = PartyServiceImpl::new(db.clone(), Arc::new(db.party_index()));
    let id = svc.create_party(create("")).unwrap();
    db.pool.get().unwrap().execute("UPDATE parties SET phone = '12345' WHERE id = ?1", [id]).unwrap();

    svc.update_party(id, update(Some(" 12345 "), "new note")).unwrap();
    let p = svc.get_party(id).unwrap();
    assert_eq!((p.phone.as_deref(), p.notes.as_deref()), (Some("12345"), Some("new note")));
    refused(svc.update_party(id, update(Some("123456"), "new note")), "phone");
    svc.update_party(id, update(None, "new note")).unwrap();
    assert_eq!(svc.get_party(id).unwrap().phone, None);
}

#[test]
fn shop_settings_refuse_bad_values_and_normalise_good_ones() {
    let db = TestDb::new();
    let svc = book_keeper::services::ShopSettingServiceImpl::new(db.clone());
    let base = svc.get_settings().unwrap();

    refused(svc.update_settings(ShopSetting { phone: Some("98765".into()), ..base.clone() }), "phone");
    refused(svc.update_settings(ShopSetting { tax_id: Some("GST123".into()), ..base.clone() }), "tax_id");

    svc.update_settings(ShopSetting { phone: Some(" 011-99887766 ".into()), tax_id: Some(" 07abcde1234f1z5 ".into()), ..base.clone() })
        .unwrap();
    let s = svc.get_settings().unwrap();
    assert_eq!((s.phone.as_deref(), s.tax_id.as_deref()), (Some("011-99887766"), Some("07ABCDE1234F1Z5")));

    svc.update_settings(ShopSetting { phone: Some("  ".into()), tax_id: Some("".into()), ..base }).unwrap();
    let s = svc.get_settings().unwrap();
    assert_eq!((s.phone, s.tax_id), (None, None));
}

#[test]
fn shop_settings_with_old_invalid_values_can_still_be_saved() {
    let db = TestDb::new();
    let svc = book_keeper::services::ShopSettingServiceImpl::new(db.clone());
    db.pool.get().unwrap().execute("UPDATE shop_settings SET phone = '12345', tax_id = 'gst-old'", []).unwrap();
    let mut s = svc.get_settings().unwrap();
    assert_eq!(s.phone.as_deref(), Some("12345"));

    s.shop_name = "Renamed".into();
    svc.update_settings(s.clone()).unwrap();
    let saved = svc.get_settings().unwrap();
    assert_eq!(saved.shop_name, "Renamed");
    assert_eq!((saved.phone.as_deref(), saved.tax_id.as_deref()), (Some("12345"), Some("gst-old")));

    refused(svc.update_settings(ShopSetting { phone: Some("123456".into()), ..s.clone() }), "phone");
    refused(svc.update_settings(ShopSetting { tax_id: Some("gst-new".into()), ..s.clone() }), "tax_id");
    svc.update_settings(ShopSetting { phone: None, tax_id: None, ..s }).unwrap();
    let cleared = svc.get_settings().unwrap();
    assert_eq!((cleared.phone, cleared.tax_id), (None, None));
}
