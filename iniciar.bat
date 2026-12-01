@echo off
REM Inicia o Portal de Logradouros (deixe esta janela aberta enquanto usar o sistema)
cd /d "%~dp0"
if not exist node_modules call npm install
start "" http://localhost:3000
npm start
