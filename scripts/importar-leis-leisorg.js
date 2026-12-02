'use strict';
// Cadastra no sistema as leis CONFIRMADAS na pesquisa do leis.org (pesquisa-leis/leis-leisorg.csv):
// só as linhas em que o nome do logradouro aparece no texto da lei e o número/ano do cabeçalho confere.
// As linhas "Conferir…" ficam de fora; com --conferir entram só elas, marcadas como "A conferir". Cada lei entra com o link do leis.org e uma observação de origem.
// Idempotente: não duplica lei já vinculada ao logradouro (mesmo número e ano).
// Uso: node scripts/importar-leis-leisorg.js            -> prévia, não grava nada
//      node scripts/importar-leis-leisorg.js --conferir -> o mesmo, para as linhas "Conferir…"
//      node scripts/importar-leis-leisorg.js --gravar   -> grava (faça um backup antes: npm run backup)
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const GRAVAR = process.argv.includes('--gravar');
const CONFERIR = process.argv.includes('--conferir');
const GRUPO = CONFERIR ? 'Conferir' : 'Confirmada';
const RAIZ = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(RAIZ, 'dados');
const CSV = path.join(RAIZ, 'pesquisa-leis', 'leis-leisorg.csv');

// Leitor de CSV com ";" e campos entre aspas (como o gerado pelo Python).
function lerCsv(texto) {
  const linhas = [];
  let campo = '', linha = [], aspas = false;
  texto = texto.replace(/^﻿/, '');
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ';') { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some((x) => x !== '')) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  const [cab, ...resto] = linhas;
  return resto.map((l) => Object.fromEntries(cab.map((k, i) => [k, l[i] ?? ''])));
}

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const dataBr = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

const linhas = lerCsv(fs.readFileSync(CSV, 'utf8'));
const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const logr = db.prepare('SELECT id, nome FROM logradouros WHERE id = ?');
const jaTem = db.prepare('SELECT 1 FROM leis WHERE logradouro_id = ? AND numero = ? AND ano = ?');

const plano = [];
const pulados = [];
for (const r of linhas) {
  if (!r.situacao.startsWith(GRUPO)) continue;
  const motivo = (m) => pulados.push(`${r.logradouro} (${r.lei}/${r.ano}): ${m}`);
  if (r.numero_ano_conferem !== 'sim') { motivo('número/ano do texto não conferido'); continue; }
  if (!/^https:\/\/leis\.org\//.test(r.link)) { motivo('sem link do leis.org'); continue; }
  const l = logr.get(Number(r.id_logradouro));
  if (!l) { motivo(`logradouro id ${r.id_logradouro} não existe no sistema`); continue; }
  if (fold(l.nome) !== fold(r.logradouro)) { motivo(`o id ${l.id} no sistema é "${l.nome}"`); continue; }
  if (jaTem.get(l.id, r.lei, Number(r.ano))) { motivo('lei já cadastrada neste logradouro'); continue; }
  const obs = [
    `Fonte: leis.org (texto consolidado), consulta em ${dataBr(r.consulta.slice(0, 10))}. Importada automaticamente da pesquisa pesquisa-leis/leis-leisorg.csv.`,
    CONFERIR ? `ATENÇÃO — conferir: ${r.situacao.replace(/^Conferir: /, '').replace(/ \(ver as leis de alteração\)/, '')}.${r.alteracoes_no_texto ? ` Alterações no texto: ${r.alteracoes_no_texto}.` : ''} O cabeçalho "Lei nº ${r.numero_no_texto}" confere com o número/ano da planilha.` : `Conferência: o nome do logradouro aparece no texto da lei e o cabeçalho "Lei nº ${r.numero_no_texto}" confere com o número/ano da planilha.`,
    r.ementa ? `Ementa: ${r.ementa}` : '',
    r.data ? `Data: ${dataBr(r.data)}.` : '',
    r.vigencia ? `Situação no leis.org: ${r.vigencia}.` : '',
    r.trecho_da_lei ? `Trecho: ${r.trecho_da_lei}` : '',
    'Sem PDF: o leis.org traz o texto, não o documento original.',
  ].filter(Boolean).join('\n');
  if (obs.length > 2000) { motivo('observação passa de 2000 caracteres'); continue; }
  plano.push({ logradouro_id: l.id, nome: l.nome, numero: r.lei, ano: Number(r.ano), link: r.link, obs });
}

console.log(`Linhas "${GRUPO}" no CSV: ${linhas.filter((r) => r.situacao.startsWith(GRUPO)).length}`);
console.log(`A cadastrar: ${plano.length} leis em ${new Set(plano.map((p) => p.logradouro_id)).size} logradouros`);
if (pulados.length) console.log(`Puladas (${pulados.length}):\n  ` + pulados.join('\n  '));
console.log('\nAmostra:');
for (const p of plano.slice(0, 5)) console.log(`  #${p.logradouro_id} ${p.nome} — Lei ${p.numero}/${p.ano}\n    ${p.link}`);

if (!GRAVAR) {
  console.log('\nPrévia apenas: nada foi gravado. Para gravar: node scripts/importar-leis-leisorg.js --gravar');
  process.exit(0);
}
const ins = db.prepare('INSERT INTO leis (logradouro_id, numero, ano, link, observacoes) VALUES (?,?,?,?,?)');
db.exec('BEGIN');
try {
  for (const p of plano) ins.run(p.logradouro_id, p.numero, p.ano, p.link, p.obs);
  db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)').run(
    `Leis do leis.org (${CONFERIR ? 'a conferir' : 'confirmadas'}) — pesquisa-leis/leis-leisorg.csv`, 'sistema', plano.length, 0, 0, pulados.length);
  db.exec('COMMIT');
} catch (e) {
  db.exec('ROLLBACK');
  throw e;
}
console.log(`\nGravadas: ${plano.length} leis.`);
