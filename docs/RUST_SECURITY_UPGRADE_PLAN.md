# Rust security upgrade plan (deferred)

Status: **not started**. Written 2026-12-02. The upgrades were postponed until they can be tested on both the x64 laptop and the ARM64 machine before reaching `main`.

## Why
An OSV check of `Cargo.lock` (2026-11-30) found advisories in crates that handle real input:

| Crate (locked) | Advisory | Where it matters | Fixed in |
|---|---|---|---|
| `libsqlite3-sys` 0.28 (via `rusqlite` 0.31) | RUSTSEC-2026-0459, a CVE in the bundled SQLite | The database engine | `libsqlite3-sys` ≥ 0.39 |
| `calamine` 0.24 | RUSTSEC-2026-0436, a panic or OOM on malformed spreadsheets | Item and record import | 0.38+ |
| `quick-xml` 0.31 (via calamine 0.24) | RUSTSEC-2026-0194 and RUSTSEC-2026-0195 (DoS) | Spreadsheet parsing | 0.41+, which comes with calamine 0.38+ |
| `zip` 0.6.6 (via calamine 0.24), `zip` 2.6.1 (direct) | Several, including the critical GHSA-m665-v7pm-7grj | Reading spreadsheets and `.vb` (VedBill) files | ≥ 9.0.5 |

Informational only, no action needed: chrono, chrono-tz, proc-macro-error, zbus_names and zvariant are unmaintained, and glib 0.18 is unsound (Linux-only). All of them come in through Tauri.

None of these can be fixed with `cargo update`. Each fix needs a major version change in `src-tauri/Cargo.toml`.

## Target versions

| Change | Notes |
|---|---|
| `rusqlite` 0.31 → **0.42**, `r2d2_sqlite` 0.24 → **0.37** | rusqlite 0.41 is the first version with the fix (`libsqlite3-sys` 0.39). 0.42/0.37 was the newest pair that worked together on 2026-12-02, because rusqlite 0.43 had no matching r2d2_sqlite yet. Re-check before starting. |
| `calamine` 0.24 → **0.39** | This also removes quick-xml 0.31 and zip 0.6.6. |
| `zip` 2 → **9** (`default-features = false, features = ["deflate"]`) | `rust_xlsxwriter` and calamine 0.39 already use zip 9, so the tree ends up with one zip version. |
| Skip: `thiserror` 2, `rust_xlsxwriter` 0.105 | Neither has an advisory. See the "majors only with a reason" policy in `DEPENDENCY_VULNERABILITIES.md`. |

## Code expected to change
- **rusqlite/r2d2_sqlite:** about 20 files use the API. Most calls stay the same: `execute_batch`, `params_from_iter`, `open_with_flags`, `backup::Backup`, `SqliteConnectionManager::file(..).with_init(..)`. Watch for these:
  - `u64`/`usize` as SQL params now need the `fallible_uint` feature (or a change to `i64`).
  - The contents of the `bundled-full` and `hooks` features changed. No `*_hook` calls exist in `src/`, so `hooks` can probably be dropped.
  - `execute`/`prepare` now reject SQL that holds more than one statement. Grep for such calls and switch them to `execute_batch`.
  - Main sites: `data/sqlite/{connection,fts,fts_indexer,migrations,sqlite_uow}.rs`, `data/sqlite/repositories/*`, `services/impl/{backup_service_impl,restore}.rs`, `data/vedbill/mod.rs`.
- **calamine:** `services/impl/import_core.rs` (`open_workbook_auto`, `Data::*`, `worksheet_range(_at)`, `sheet_names`), plus `tests/item_import_service_test.rs` and `tests/record_import_test.rs`.
- **zip:** `data/vedbill/mod.rs` (`ZipArchive::new`, `by_name`), plus `tests/common/vedbill_fixture.rs` (`ZipWriter`, `write::SimpleFileOptions`).

## Impact on stored data: none expected
- The SQLite file format is stable, so the newer engine opens the existing `shop.db` unchanged. There's no schema change and no migration, so nothing rewrites the file.
- Rolling back is safe because an older build can still read the file. Backups are plain SQLite copies (`VACUUM INTO` / `backup::Backup`), not zips. The FTS5 indexes don't need a rebuild.
- The remaining risk is in behaviour: result order where a query has no `ORDER BY`, or new runtime errors from API misuse. The test suite covers most paths.
- Precaution: copy `shop.db` (and `-wal`/`-shm`) aside before the first real launch on the new build.

## ARM64 compatibility
None of these crates depends on the CPU type. calamine and zip are pure Rust, and rusqlite builds SQLite from C with MSVC, as it already does on ARM64. Before starting, check the `rust-version` of the new crate versions against the ARM64 toolchain (Rust 1.100). If any needs newer, run `rustup update` there first.

## Procedure
1. Branch off `main` (for example `chore/rust-security-upgrades`). Don't upgrade on `main`, because `scripts/launch.cmd` rebuilds the shop machine from it.
2. Edit `src-tauri/Cargo.toml` with the versions above. Then, from PowerShell (not Git Bash), run `cargo update -p rusqlite -p r2d2_sqlite -p calamine -p zip`.
3. Fix the compile errors and do the multi-statement grep.
4. Check that `Cargo.lock` holds only `zip` 9 and `quick-xml` ≥ 0.41, with `libsqlite3-sys` ≥ 0.39 (`cargo tree -i <crate>`). Re-run the OSV check.
5. Run the full test gate on x64: `cargo test`, `cargo clippy --all-targets -- -D warnings`, `npx tsc --noEmit`, `npx vitest run`, `npx vite build`.
6. Run the app against a scratch copy of a real DB (`BOOK_KEEPER_DB_PATH`). Try search, a backup, and an xlsx and a `.vb` import. Run `PRAGMA integrity_check` and compare row counts before and after.
7. Pull the branch on the ARM64 machine and repeat steps 5 and 6.
8. Merge to `main` only after both machines pass. Then update `DEPENDENCY_VULNERABILITIES.md` and mark this plan done.
