//! Pure logic behind saving / sharing a printed document: names, paths, the share folder and the
//! image crop. The Windows calls live in `api/share_controller.rs`.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use crate::core::error::AppError;

/// Folder under the system temp directory that holds files handed to the share window.
pub const SHARE_DIR_NAME: &str = "book_keeper_share";
/// Share files older than this are removed on the next export.
pub const SHARE_MAX_AGE: Duration = Duration::from_secs(24 * 60 * 60);

const MAX_NAME_CHARS: usize = 100;
const DEFAULT_NAME: &str = "document";

pub fn share_dir() -> PathBuf {
    std::env::temp_dir().join(SHARE_DIR_NAME)
}

/// A file stem (no extension) that Windows accepts. Unicode is kept.
pub fn sanitise_file_name(name: &str) -> String {
    let mut s: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect();
    let trimmed = s.trim().to_lowercase();
    if trimmed.ends_with(".pdf") || trimmed.ends_with(".png") {
        s = s.trim().to_string();
        s.truncate(s.len() - 4);
    }
    let s: String = s.trim().chars().take(MAX_NAME_CHARS).collect();
    let s = s.trim_end_matches(|c: char| c == '.' || c.is_whitespace()).trim_start();
    if s.is_empty() {
        return DEFAULT_NAME.to_string();
    }
    // Device names are reserved even with an extension ("CON.old").
    let base = s.split('.').next().unwrap_or("").trim_end().to_uppercase();
    let numbered = ["COM", "LPT"].iter().any(|p| {
        base.strip_prefix(p).is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
    });
    if numbered || ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&base.as_str()) {
        format!("_{s}")
    } else {
        s.to_string()
    }
}

/// `dest` with the extension of the format: a wrong `pdf`/`png` is replaced, anything else is kept
/// and `ext` appended.
pub fn with_format_extension(dest: &str, ext: &str) -> PathBuf {
    let mut path = PathBuf::from(dest);
    let current = path.extension().map(|e| e.to_string_lossy().to_lowercase());
    match current.as_deref() {
        Some(c) if c == ext => path,
        Some("pdf" | "png") => {
            path.set_extension(ext);
            path
        }
        _ => PathBuf::from(format!("{dest}.{ext}")),
    }
}

/// `<stem>.<ext>` for one page, `<stem>-1.<ext>`, `<stem>-2.<ext>`... for several.
pub fn output_names(stem: &str, ext: &str, pages: usize) -> Vec<String> {
    if pages == 1 {
        vec![format!("{stem}.{ext}")]
    } else {
        (1..=pages).map(|n| format!("{stem}-{n}.{ext}")).collect()
    }
}

/// Refuses to replace existing files other than `confirmed` (the path the save dialog asked about).
pub fn check_overwrite(outputs: &[PathBuf], confirmed: &str, overwrite: bool) -> Result<(), AppError> {
    if overwrite {
        return Ok(());
    }
    let key = |p: &str| p.replace('/', "\\").to_lowercase();
    let existing: Vec<String> = outputs
        .iter()
        .filter(|p| key(&p.to_string_lossy()) != key(confirmed) && p.exists())
        .map(|p| file_label(p))
        .collect();
    if existing.is_empty() {
        return Ok(());
    }
    Err(AppError::ValidationError {
        field: "overwrite".into(),
        message: format!("These files already exist: {}", existing.join(", ")),
    })
}

/// A stem whose output files can all be (re)written in `dir`. A file a receiving app still holds
/// cannot be removed, so the next name (`stem (2)`) is tried.
pub fn free_stem(dir: &Path, stem: &str, ext: &str, pages: usize) -> String {
    let free = |s: &str| {
        output_names(s, ext, pages).iter().all(|n| {
            let p = dir.join(n);
            !p.exists() || std::fs::remove_file(&p).is_ok()
        })
    };
    if free(stem) {
        return stem.to_string();
    }
    (2..100)
        .map(|i| format!("{stem} ({i})"))
        .find(|s| free(s))
        .unwrap_or_else(|| format!("{stem} {}", uuid::Uuid::new_v4().simple()))
}

/// A unique temporary name next to `target`.
pub fn temp_path(target: &Path) -> PathBuf {
    let mut name = target.as_os_str().to_os_string();
    name.push(format!(".tmp-{}", uuid::Uuid::new_v4().simple()));
    PathBuf::from(name)
}

fn file_label(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

pub fn save_error(e: impl std::fmt::Display, dest: &Path) -> AppError {
    let name = file_label(dest);
    let msg = e.to_string();
    if msg.contains("os error 32") || msg.to_lowercase().contains("being used by another process") {
        AppError::IoError(format!("{name} is open in another program. Close it and try again."))
    } else {
        AppError::IoError(format!("Could not save {name}: {msg}"))
    }
}

/// Renames finished temp files into place; on failure the remaining temps are removed.
pub fn commit_files(files: &[(PathBuf, PathBuf)]) -> Result<Vec<String>, AppError> {
    for (i, (tmp, target)) in files.iter().enumerate() {
        if let Err(e) = std::fs::rename(tmp, target) {
            // A target that is open elsewhere reports "access denied" (os error 5) on rename.
            let locked = target.is_file() && e.kind() == std::io::ErrorKind::PermissionDenied;
            for (rest, _) in &files[i..] {
                let _ = std::fs::remove_file(rest);
            }
            return Err(if locked {
                AppError::IoError(format!("{} is open in another program. Close it and try again.", file_label(target)))
            } else {
                save_error(e, target)
            });
        }
    }
    Ok(files.iter().map(|(_, t)| t.to_string_lossy().to_string()).collect())
}

/// Writes every page to a temp file first, then renames them all.
pub fn write_files(targets: &[PathBuf], contents: &[Vec<u8>]) -> Result<Vec<String>, AppError> {
    let mut files: Vec<(PathBuf, PathBuf)> = Vec::new();
    for (target, bytes) in targets.iter().zip(contents) {
        let tmp = temp_path(target);
        files.push((tmp.clone(), target.clone()));
        if let Err(e) = std::fs::write(&tmp, bytes) {
            for (tmp, _) in &files {
                let _ = std::fs::remove_file(tmp);
            }
            return Err(save_error(e, target));
        }
    }
    commit_files(&files)
}

/// Removes files directly inside `dir` last modified more than `max_age` before `now`.
pub fn remove_old_files(dir: &Path, max_age: Duration, now: SystemTime) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.filter_map(Result::ok) {
        // `metadata` does not follow links, so only real files in this folder qualify.
        let old = entry
            .metadata()
            .ok()
            .filter(|m| m.is_file())
            .and_then(|m| m.modified().ok())
            .and_then(|t| now.duration_since(t).ok())
            .is_some_and(|age| age > max_age);
        if old {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// The canonical form of `path` if it is a file directly inside `dir`.
pub fn file_in_dir(dir: &Path, path: &str) -> Result<PathBuf, AppError> {
    let refused = || AppError::ValidationError {
        field: "paths".into(),
        message: "Only files prepared for sharing can be shared".into(),
    };
    let dir = dir.canonicalize().map_err(|_| refused())?;
    let file = Path::new(path).canonicalize().map_err(|_| refused())?;
    if file.parent() != Some(dir.as_path()) || !file.is_file() {
        return Err(refused());
    }
    // WinRT rejects the `\\?\` prefix that canonicalize adds.
    let text = file.to_string_lossy();
    Ok(text.strip_prefix(r"\\?\").map(PathBuf::from).unwrap_or_else(|| file.clone()))
}

/// Height to keep of a rendered last page (BGRA rows): down to the last non-white row plus 4 mm.
/// The bottom 8 mm margin band (page number) is ignored and never kept.
pub fn crop_height(pixels: &[u8], width: usize, height: usize) -> usize {
    // A4 is 297 mm high.
    let band_start = height - (height * 8).div_ceil(297).min(height);
    let padding = height * 4 / 297;
    let last = (0..band_start).rev().find(|&y| {
        pixels[y * width * 4..(y + 1) * width * 4]
            .as_chunks::<4>()
            .0
            .iter()
            .any(|p| p[0] < 250 || p[1] < 250 || p[2] < 250)
    });
    let content = last.map_or(0, |y| y + 1);
    (content + padding).min(band_start).max(1)
}
