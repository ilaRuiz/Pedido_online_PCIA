@echo off
title API Vendas + Ngrok

echo Iniciando API Vendas...

cd /d "%~dp0"

call npm.cmd start

echo API Iniciada
timeout /t 2

exit
