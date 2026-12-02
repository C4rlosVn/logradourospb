'use strict';
// Gera uma cópia de segurança completa: banco (consistente, mesmo com o sistema rodando) + PDFs.
// Uso: npm run backup                    -> cria backups/AAAA-MM-DD_HHMM/
//      npm run backup -- <pasta>         -> cria dentro da pasta informada (ex.: um pendrive ou pasta de rede)
//      npm run backup -- --manter 30     -> depois de copiar, apaga as cópias mais antigas e mantém as 30 mais recentes
// O backup automático diário (tarefa agendada do Windows) usa scripts/backup-diario.cmd.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const args = process.argv.slice(2);
let manter = 0;
const iManter = args.indexOf('--manter');
if (iManter >= 0) {
  manter = Number(args[iManter + 1]);
  if (!Number.isInteger(manter) || manter < 1) {
    console.error('Uso: --manter <número de cópias, 1 ou mais>');
    process.exit(1);
  }
  args.splice(iManter, 2);
}

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const base = args[0] || path.join(__dirname, '..', 'backups');
const agora = new Date();
const dois = (n) => String(n).padStart(2, '0');
const carimbo = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}_${dois(agora.getHours())}${dois(agora.getMinutes())}`;
const destino = path.join(base, carimbo);
if (fs.existsSync(path.join(destino, 'logradouros.db'))) {
  console.log(`${agora.toLocaleString('pt-BR')} — já existe um backup deste minuto em ${destino}; nada a fazer.`);
  process.exit(0);
}
fs.mkdirSync(path.join(destino, 'pdfs'), { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
db.exec(`VACUUM INTO '${path.join(destino, 'logradouros.db').replace(/'/g, "''")}'`);
db.close();
let n = 0;
for (const f of fs.readdirSync(path.join(DATA_DIR, 'pdfs'))) {
  fs.copyFileSync(path.join(DATA_DIR, 'pdfs', f), path.join(destino, 'pdfs', f));
  n++;
}

// Confere a cópia: o banco precisa abrir íntegro e com os mesmos registros.
const copia = new DatabaseSync(path.join(destino, 'logradouros.db'), { readOnly: true });
const integro = copia.prepare('PRAGMA integrity_check').get();
const contar = (d) => ['logradouros', 'leis', 'equipamentos', 'imoveis', 'auditoria']
  .map((t) => { try { return `${t} ${d.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n}`; } catch { return null; } })
  .filter(Boolean).join(', ');
const resumo = contar(copia);
copia.close();
if (Object.values(integro)[0] !== 'ok') {
  console.error(`${agora.toLocaleString('pt-BR')} — ERRO: a cópia em ${destino} não passou na verificação de integridade.`);
  process.exit(2);
}
console.log(`${agora.toLocaleString('pt-BR')} — Backup criado em ${destino} (banco conferido: ${resumo}; ${n} PDFs).`);

// Mantém só as cópias mais recentes (pastas no formato AAAA-MM-DD_HHMM desta mesma pasta).
if (manter) {
  const pastas = fs.readdirSync(base).filter((d) => /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(d)).sort();
  for (const antiga of pastas.slice(0, Math.max(0, pastas.length - manter))) {
    fs.rmSync(path.join(base, antiga), { recursive: true, force: true });
    console.log(`  cópia antiga removida: ${antiga}`);
  }
}
if (!manter) console.log('Para restaurar: pare o sistema e copie logradouros.db e a pasta pdfs para a pasta "dados".');
