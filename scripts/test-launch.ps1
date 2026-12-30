# Runs the checked-out branch from source on a copy of the shop data.
# The app gets its own identifier, so its database, backups and restore files live in
# %APPDATA%\com.bookkeeper.app.test and the real folder is only read (one backup file is copied).
# The copy is made once and kept between runs. `test-launch.cmd -Fresh` starts again from the
# newest shop backup; the previous copy is kept as shop-<time>.db.
param([switch]$Fresh)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$testDir = Join-Path $env:APPDATA 'com.bookkeeper.app.test'
$db = Join-Path $testDir 'shop.db'
New-Item -ItemType Directory -Force $testDir | Out-Null

if ($Fresh -and (Test-Path $db)) {
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    foreach ($ext in '', '-wal', '-shm') {
        if (Test-Path "$db$ext") { Move-Item "$db$ext" (Join-Path $testDir "shop-$stamp.db$ext") }
    }
}
if (-not (Test-Path $db)) {
    $backup = Get-ChildItem (Join-Path $env:APPDATA 'com.bookkeeper.app\backups') -Filter 'book_keeper_auto_*.db' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime | Select-Object -Last 1
    if ($backup) {
        Copy-Item $backup.FullName $db
        Write-Host "Test copy made from $($backup.Name)"
    } else {
        Write-Host 'No shop backup found: starting with an empty test database.'
    }
}

Remove-Item Env:BOOK_KEEPER_DB_PATH -ErrorAction SilentlyContinue
$conf = Get-Content (Join-Path $root 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json
$window = $conf.app.windows[0]
$window.title = 'Book Keeper - TEST COPY'
$override = @{ identifier = 'com.bookkeeper.app.test'; app = @{ windows = @($window) } } | ConvertTo-Json -Depth 6
$file = Join-Path $testDir 'tauri.test.json'
[IO.File]::WriteAllText($file, $override)

Write-Host "Test data: $testDir"
Write-Host 'If you chose a backup folder in Settings, change it in the test copy before anything else.'
& cmd.exe /c "npx tauri dev --config `"$file`""
