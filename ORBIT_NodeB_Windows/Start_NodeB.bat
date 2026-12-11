@echo off
title ORBIT Node B Forwarder
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0NodeB-Forwarder.ps1"
if errorlevel 1 pause
