@echo off
rem Backup automatico diario do Portal de Logradouros (chamado pela tarefa agendada do Windows).
rem Mantem as 30 copias mais recentes em backups\ e registra o resultado em backups\backup.log.
cd /d "%~dp0.."
if not exist backups mkdir backups
"C:\Program Files\nodejs\node.exe" scripts\backup.js --manter 30 >> backups\backup.log 2>&1
