use std::sync::Arc;
use crate::core::contact_rules::{check_phone, check_tax_id};
use crate::core::entities::ShopSetting;
use crate::core::error::AppError;
use crate::core::money::round2;
use crate::data::contracts::unit_of_work::UnitOfWork;
use crate::services::contracts::shop_setting_service::ShopSettingService;

fn trimmed(value: Option<&str>) -> Option<String> {
    value.map(str::trim).filter(|v| !v.is_empty()).map(str::to_string)
}

#[derive(Clone)]
pub struct ShopSettingServiceImpl<U: UnitOfWork = Arc<dyn UnitOfWork>> {
    pub uow: U,
}

impl<U: UnitOfWork> ShopSettingServiceImpl<U> {
    pub fn new(uow: U) -> Self {
        Self { uow }
    }
}

impl<U: UnitOfWork> ShopSettingService for ShopSettingServiceImpl<U> {
    fn get_settings(&self) -> Result<ShopSetting, AppError> {
        let mut tx = self.uow.begin_read()?;
        tx.settings().get_shop_setting()
    }

    fn update_settings(&self, settings: ShopSetting) -> Result<(), AppError> {
        let mut s = settings;
        if !s.opening_cash.is_finite() || s.opening_cash < 0.0 {
            return Err(AppError::ValidationError {
                field: "opening_cash".to_string(),
                message: "Opening cash must be a number, zero or more".to_string(),
            });
        }
        s.opening_cash = round2(s.opening_cash);
        let mut tx = self.uow.begin_transaction()?;
        s.id = 1; // Enforce single-row singleton profile id = 1
        // Only a changed phone / tax ID is checked, so an old invalid one never blocks other
        // edits. With no stored row (the read errors) every value counts as changed.
        let stored = tx.settings().get_shop_setting().ok();
        s.phone = trimmed(s.phone.as_deref());
        if s.phone != trimmed(stored.as_ref().and_then(|o| o.phone.as_deref())) {
            check_phone(s.phone.as_deref().unwrap_or(""))?;
        }
        s.tax_id = trimmed(s.tax_id.as_deref());
        if s.tax_id != trimmed(stored.as_ref().and_then(|o| o.tax_id.as_deref())) {
            check_tax_id(s.tax_id.as_deref().unwrap_or(""))?;
            s.tax_id = s.tax_id.map(|t| t.to_ascii_uppercase());
        }
        tx.settings().upsert_shop_setting(&s)?;
        tx.commit()
    }
}
