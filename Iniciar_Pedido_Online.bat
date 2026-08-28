@echo off
setlocal
title Pedido Online
cd /d "%~dp0"
call npm.cmd run dev
if errorlevel 1 pause
