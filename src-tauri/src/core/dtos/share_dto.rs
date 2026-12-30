use serde::{Deserialize, Serialize};

/// Format of a shared / saved document.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ExportFormat {
    Pdf,
    Png,
}
