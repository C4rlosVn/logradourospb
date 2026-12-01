'use strict';
// Gera uma cópia de segurança completa: banco (consistente, mesmo com o sistema rodando) + PDFs.
// Uso: npm run backup            -> cria backups/AAAA-MM-DD_HHMM/
//      npm run backup -- <pasta> -> cria dentro da pasta informada (ex.: um pendrive ou pasta de rede)
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const base = process.argv[2] || path.join(__dirname, '..', 'backups');
const agora = new Date();
const carimbo = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}_${String(agora.getHours()).padStart(2, '0')}${String(agora.getMinutes()).padStart(2, '0')}`;
const destino = path.join(base, carimbo);
fs.mkdirSync(path.join(destino, 'pdfs'), { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
db.exec(`VACUUM INTO '${path.join(destino, 'logradouros.db').replace(/'/g, "''")}'`);
let n = 0;
for (const f of fs.readdirSync(path.join(DATA_DIR, 'pdfs'))) {
  fs.copyFileSync(path.join(DATA_DIR, 'pdfs', f), path.join(destino, 'pdfs', f));
  n++;
}
console.log(`Backup criado em ${destino} (banco + ${n} PDFs).`);
console.log('Para restaurar: pare o sistema e copie logradouros.db e a pasta pdfs para a pasta "dados".');
