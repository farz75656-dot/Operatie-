@echo off
title LockIn - restore normal internet
echo.
echo  Restoring your normal internet settings (removing the LockIn study filter)...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$k='HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'; $p=Get-ItemProperty $k; if ($p.ProxyServer -like '127.0.0.1:*') { Set-ItemProperty $k ProxyEnable 0; Remove-ItemProperty $k ProxyServer -ErrorAction SilentlyContinue; Write-Host '  Done! The LockIn filter is off.' } else { Write-Host '  Nothing to fix: LockIn is not filtering your internet.' }; Remove-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce' LockInRestoreInternet -ErrorAction SilentlyContinue"
echo.
echo  If a browser still cannot connect, close it completely and open it again.
echo.
pause
