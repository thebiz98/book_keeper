//! Save / share: file names, share folder rules and the last-page crop.

mod common;

use std::time::{Duration, SystemTime};
use book_keeper::core::error::AppError;
use book_keeper::services::r#impl::share_export::*;
use common::TempDir;

#[test]
fn file_names_are_made_safe_for_windows() {
    let cases = [
        ("Low stock", "Low stock"),
        ("a<b>c:d\"e/f\\g|h?i*j", "a_b_c_d_e_f_g_h_i_j"),
        ("tab\there\n", "tab_here_"),
        ("  trailing... . ", "trailing"),
        ("..", "document"),
        ("", "document"),
        ("   ", "document"),
        ("CON", "_CON"),
        ("nul.old", "_nul.old"),
        ("com1", "_com1"),
        ("LPT9.pdf", "_LPT9"),
        ("COMET", "COMET"),
        ("Ledger.PNG", "Ledger"),
        ("खाता - रवि ₹", "खाता - रवि ₹"),
        ("..\\..\\x", ".._.._x"),
    ];
    for (input, expected) in cases {
        assert_eq!(sanitise_file_name(input), expected, "input {input:?}");
    }
    assert_eq!(sanitise_file_name(&"क".repeat(400)).chars().count(), 100);
}

#[test]
fn extension_follows_the_format() {
    let ext = |d: &str, e: &str| with_format_extension(d, e).to_string_lossy().to_string();
    assert_eq!(ext(r"C:\x\list.pdf", "pdf"), r"C:\x\list.pdf");
    assert_eq!(ext(r"C:\x\list.PDF", "pdf"), r"C:\x\list.PDF");
    assert_eq!(ext(r"C:\x\list.pdf", "png"), r"C:\x\list.png");
    assert_eq!(ext(r"C:\x\stock v1.2", "png"), r"C:\x\stock v1.2.png");
}

#[test]
fn image_files_are_numbered_only_when_there_are_several() {
    assert_eq!(output_names("list", "png", 1), ["list.png"]);
    assert_eq!(output_names("list", "png", 3), ["list-1.png", "list-2.png", "list-3.png"]);
}

#[test]
fn existing_numbered_files_are_not_replaced_silently() {
    let dir = TempDir::new("share");
    let confirmed = dir.join("list.png");
    let outputs = [dir.join("list-1.png"), dir.join("list-2.png")];
    assert!(check_overwrite(&outputs, &confirmed.to_string_lossy(), false).is_ok());

    std::fs::write(&outputs[1], b"old").unwrap();
    match check_overwrite(&outputs, &confirmed.to_string_lossy(), false) {
        Err(AppError::ValidationError { field, message }) => {
            assert_eq!(field, "overwrite");
            assert!(message.contains("list-2.png") && !message.contains("list-1.png"), "{message}");
        }
        other => panic!("expected overwrite error, got {other:?}"),
    }
    assert!(check_overwrite(&outputs, &confirmed.to_string_lossy(), true).is_ok());

    // The path the save dialog confirmed is allowed, whatever its case.
    std::fs::write(&confirmed, b"old").unwrap();
    let upper = confirmed.to_string_lossy().to_uppercase();
    assert!(check_overwrite(std::slice::from_ref(&confirmed), &upper, false).is_ok());
}

#[cfg(windows)]
#[test]
fn a_locked_share_file_gets_another_name() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = TempDir::new("share");
    std::fs::write(dir.join("list-2.png"), b"old").unwrap();
    assert_eq!(free_stem(dir.path(), "list", "png", 2), "list");
    assert!(!dir.join("list-2.png").exists());

    std::fs::write(dir.join("list-2.png"), b"old").unwrap();
    let _held = std::fs::OpenOptions::new().read(true).share_mode(1).open(dir.join("list-2.png")).unwrap();
    assert_eq!(free_stem(dir.path(), "list", "png", 2), "list (2)");
}

#[cfg(windows)]
#[test]
fn a_target_open_elsewhere_is_reported_and_leaves_no_temp_file() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = TempDir::new("share");
    let target = dir.join("list.png");
    std::fs::write(&target, b"old").unwrap();
    let _held = std::fs::OpenOptions::new().read(true).share_mode(1).open(&target).unwrap();
    match write_files(std::slice::from_ref(&target), &[b"new".to_vec()]) {
        Err(AppError::IoError(m)) => assert!(m.contains("list.png is open in another program"), "{m}"),
        other => panic!("expected IoError, got {other:?}"),
    }
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn only_files_directly_in_the_share_folder_can_be_shared() {
    let root = TempDir::new("share");
    let dir = root.join("book_keeper_share");
    let lookalike = root.join("book_keeper_share_evil");
    std::fs::create_dir_all(dir.join("sub")).unwrap();
    std::fs::create_dir_all(&lookalike).unwrap();
    for p in [dir.join("ok.pdf"), dir.join("sub").join("deep.pdf"), lookalike.join("x.pdf"), root.join("out.pdf")] {
        std::fs::write(p, b"x").unwrap();
    }
    let ok = file_in_dir(&dir, &dir.join("ok.pdf").to_string_lossy()).unwrap();
    assert!(!ok.to_string_lossy().starts_with(r"\\?\"));
    assert!(ok.ends_with("ok.pdf"));
    for bad in [
        dir.join("..").join("out.pdf"),
        dir.join("sub").join("deep.pdf"),
        dir.join("sub"),
        lookalike.join("x.pdf"),
        dir.join("missing.pdf"),
        dir.clone(),
    ] {
        assert!(file_in_dir(&dir, &bad.to_string_lossy()).is_err(), "{bad:?}");
    }
}

#[test]
fn only_old_files_in_the_share_folder_are_removed() {
    let dir = TempDir::new("share");
    let now = SystemTime::now();
    let set_age = |name: &str, hours: u64| {
        let path = dir.join(name);
        std::fs::write(&path, b"x").unwrap();
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(now - Duration::from_secs(hours * 3600)).unwrap();
        path
    };
    let old = set_age("old.pdf", 25);
    let recent = set_age("recent.pdf", 23);
    std::fs::create_dir(dir.join("folder")).unwrap();
    let nested = dir.join("folder").join("nested.pdf");
    std::fs::write(&nested, b"x").unwrap();

    remove_old_files(dir.path(), SHARE_MAX_AGE, now + Duration::from_secs(1));
    assert!(!old.exists());
    assert!(recent.exists() && nested.exists());
}

/// White BGRA page with the given rows painted black.
fn page(width: usize, height: usize, dark_rows: &[usize]) -> Vec<u8> {
    let mut pixels = vec![255u8; width * height * 4];
    for &y in dark_rows {
        pixels[y * width * 4..y * width * 4 + 4].copy_from_slice(&[0, 0, 0, 255]);
    }
    pixels
}

#[test]
fn last_page_is_cropped_below_the_content_ignoring_the_page_number() {
    // 297 rows = 1 row per mm: band = bottom 8 rows, padding = 4.
    let (w, h) = (10, 297);
    assert_eq!(crop_height(&page(w, h, &[20, 100, 292]), w, h), 105);
    // Content near the bottom is kept, and the page number band is still cut off.
    assert_eq!(crop_height(&page(w, h, &[288, 292]), w, h), 289);
    // A blank page keeps only the padding.
    assert_eq!(crop_height(&page(w, h, &[]), w, h), 4);
}
