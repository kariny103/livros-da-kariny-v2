@echo off
cd /d "%~dp0"
title Livros da Kariny
python server.py
if errorlevel 1 pause
