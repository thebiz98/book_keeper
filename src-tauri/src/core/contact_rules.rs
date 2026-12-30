//! Format rules for phone numbers and tax IDs (GSTIN / PAN). The frontend keeps a copy of these
//! rules and of the test examples below; change both together.

use crate::core::error::AppError;

const PHONE_CHARS: &str = "Phone can only have digits, spaces, hyphens and a leading +91";
const PHONE_FORM: &str = "Enter a 10-digit mobile number, or a landline with its STD code";
const TAX_ID_FORM: &str = "Enter a 15-character GSTIN or a 10-character PAN";

fn invalid(field: &str, message: &str) -> AppError {
    AppError::ValidationError { field: field.to_string(), message: message.to_string() }
}

/// Empty is allowed. Spaces and hyphens are ignored; what is left must be a 10-digit mobile
/// (starts 6-9), an 11-digit landline with its STD code (starts 0, then 1-9), or `+91` and 10
/// digits (starts 1-9).
pub fn check_phone(phone: &str) -> Result<(), AppError> {
    let phone = phone.trim();
    if phone.is_empty() {
        return Ok(());
    }
    let allowed = phone.chars().enumerate().all(|(i, c)| c.is_ascii_digit() || c == ' ' || c == '-' || (c == '+' && i == 0));
    if !allowed {
        return Err(invalid("phone", PHONE_CHARS));
    }
    let n: String = phone.chars().filter(|c| *c != ' ' && *c != '-').collect();
    // `n` is ASCII from here on, so byte positions are character positions.
    let b = n.as_bytes();
    let ok = match n.strip_prefix("+91") {
        Some(rest) => rest.len() == 10 && !rest.starts_with('0'),
        None if n.starts_with('+') => false,
        None => match b.len() {
            10 => matches!(b[0], b'6'..=b'9'),
            11 => b[0] == b'0' && b[1] != b'0',
            _ => false,
        },
    };
    if ok {
        Ok(())
    } else {
        Err(invalid("phone", PHONE_FORM))
    }
}

/// `pattern`: `9` is a digit, `A` a letter, `X` either (all ASCII).
fn matches_pattern(value: &str, pattern: &str) -> bool {
    value.chars().count() == pattern.len()
        && value.chars().zip(pattern.chars()).all(|(c, p)| match p {
            '9' => c.is_ascii_digit(),
            'A' => c.is_ascii_alphabetic(),
            _ => c.is_ascii_alphanumeric(),
        })
}

/// Empty is allowed. Otherwise a GSTIN or a PAN, in either case.
pub fn check_tax_id(tax_id: &str) -> Result<(), AppError> {
    let t = tax_id.trim();
    if t.is_empty() || matches_pattern(t, "99AAAAA9999AXXX") || matches_pattern(t, "AAAAA9999A") {
        Ok(())
    } else {
        Err(invalid("tax_id", TAX_ID_FORM))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID_PHONES: &[&str] = &[
        "",
        "  ",
        "9876543210",
        "6000000000",
        " 9876543210 ",
        "98765 43210",
        "98765-43210",
        "+91 98765 43210",
        "+919876543210",
        "+91-11-99887766",
        "011-99887766",
        "01199887766",
    ];

    /// Characters that are not allowed at all.
    const BAD_CHAR_PHONES: &[&str] = &[
        "98765@43210",
        "98765abcde",
        "9876543210+",
        "++919876543210",
        "(011) 99887766",
        "98765\t43210",
        "\u{096F}\u{096E}\u{096D}\u{096C}\u{096B}\u{096A}\u{0969}\u{0968}\u{0967}\u{0966}",
        "\u{FF19}876543210",
        "987654321\u{20B9}",
    ];

    const INVALID_PHONES: &[&str] = &[
        "98765",
        "5876543210",
        "98765432101",
        "12345678901",
        "+92 9876543210",
        "+91 98765",
        "+91 0987654321",
        "+91 98765 432100",
        "+",
        "00123456789",
        "919876543210",
        "-",
        "- -",
    ];

    const VALID_TAX_IDS: &[&str] = &[
        "",
        "  ",
        "07ABCDE1234F1Z5",
        "07abcde1234f1z5",
        " 29AAAAA0000A1ZX ",
        "ABCDE1234F",
        "abcde1234f",
    ];

    const INVALID_TAX_IDS: &[&str] = &[
        "-",
        "ABCDE1234",
        "ABCDE12345",
        "ABCD11234F",
        "07ABCDE1234F1Z",
        "07ABCDE1234F1Z55",
        "AAABCDE1234F1Z5",
        "07ABCDE1234F1Z-",
        "ABCDE 1234F",
        "ABCDE1234\u{00C9}",
        "07ABCDE1234F1Z\u{096B}",
    ];

    fn error_of(r: Result<(), AppError>) -> (String, String) {
        match r {
            Err(AppError::ValidationError { field, message }) => (field, message),
            other => panic!("expected a validation error, got {other:?}"),
        }
    }

    #[test]
    fn phones() {
        for p in VALID_PHONES {
            assert!(check_phone(p).is_ok(), "{p:?}");
        }
        for (list, message) in [(BAD_CHAR_PHONES, PHONE_CHARS), (INVALID_PHONES, PHONE_FORM)] {
            for p in list {
                assert_eq!(error_of(check_phone(p)), ("phone".to_string(), message.to_string()), "{p:?}");
            }
        }
    }

    #[test]
    fn tax_ids() {
        for t in VALID_TAX_IDS {
            assert!(check_tax_id(t).is_ok(), "{t:?}");
        }
        for t in INVALID_TAX_IDS {
            assert_eq!(error_of(check_tax_id(t)), ("tax_id".to_string(), TAX_ID_FORM.to_string()), "{t:?}");
        }
    }
}
