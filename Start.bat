@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
    py -3 -B studio.py --open
) else (
    python -B studio.py --open
)
if errorlevel 1 pause
