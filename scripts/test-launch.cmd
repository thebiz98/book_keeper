@echo off
rem Runs the checked-out branch on a COPY of the shop data. See test-launch.ps1.
title Book Keeper (TEST COPY)
cd /d "%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0test-launch.ps1" %*
