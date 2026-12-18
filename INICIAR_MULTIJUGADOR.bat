@echo off
title Casino Royale - Servidor Multijugador
where node >nul 2>&1
if %errorlevel%==0 (
  echo Iniciando servidor Node.js en http://127.0.0.1:8765/ ...
  node "%~dp0server.js"
) else (
  echo Node.js no detectado; iniciando servidor local PowerShell en http://127.0.0.1:8765/ ...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
)
pause
