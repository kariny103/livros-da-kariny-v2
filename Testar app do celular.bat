@echo off
cd /d "%~dp0app-celular"
title Livros da Kariny - versao celular (teste)
echo ========================================================
echo   Versao para celular rodando em http://localhost:8766/
echo   Dica: no navegador, aperte F12 e o icone de celular
echo   para ver como fica numa tela pequena.
echo   Para fechar, feche esta janela.
echo ========================================================
start "" http://localhost:8766/
python -m http.server 8766 --bind 127.0.0.1
if errorlevel 1 pause
