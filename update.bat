@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
echo ROBBIT ENTERPRISE V2.0.0 - GitHub update
echo Press Enter for your usual repository, then type Y once.
set "PYTHONDONTWRITEBYTECODE=1"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -X utf8 scripts\update.py %*
  goto done
)
where python >nul 2>nul
if not errorlevel 1 (
  python -X utf8 scripts\update.py %*
  goto done
)
echo Python 3.10 or later is required.
pause
exit /b 1
:done
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
