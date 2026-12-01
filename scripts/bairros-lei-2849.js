'use strict';
// Preenche o bairro dos logradouros sem bairro a partir da Lei 2.849/2019, que institui os bairros
// de Porto Belo e relaciona os logradouros de cada um (vínculos do levantamento anterior).
// Uso: node scripts/bairros-lei-2849.js <pasta sistema_logradouros do levantamento> [--gravar]
// Só grava bairro quando a lei põe o logradouro em UM único bairro e o nome bate com segurança.
// Logradouros que a lei põe em mais de um bairro recebem só uma anotação nas observações.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { fold } = require('../server/normalize');

const ORIGEM = process.argv[2];
const GRAVAR = process.argv.includes('--gravar');
if (!ORIGEM) {
  console.error('Uso: node scripts/bairros-lei-2849.js <pasta sistema_logradouros> [--gravar]');
  process.exit(1);
}
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');

// ---- comparação de nomes tolerante a abreviações e grafia ----
const PART = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
const TIPO = /^(rua|r|avenida|av|servidao|serv|travessa|tv|rodovia|rod|estrada|alameda|praca|calcadao|via|beco)\s+/;
const ABREV = { dr: 'doutor', cap: 'capitao', ver: 'vereador', gov: 'governador', sen: 'senador', pe: 'padre', prof: 'professor', profa: 'professora', d: 'dona', sto: 'santo', sta: 'santa', cel: 'coronel' };
const fon = (w) => w.replace(/th/g, 't').replace(/ph/g, 'f').replace(/y/g, 'i').replace(/z/g, 's').replace(/w/g, 'v').replace(/(.)\1/g, '$1');
const toks = (s) =>
  fold(String(s).replace(/[^\p{L}\p{N}\s]/gu, ' ')).replace(TIPO, '').split(' ')
    .map((p) => ABREV[p] || p).filter((p) => p && !PART.has(p)).map(fon);
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
// Tolerância de 1 letra só em palavras longas (evita "Irine" = "Irineu").
const igual = (x, y) => x === y || (Math.min(x.length, y.length) >= 6 && lev(x, y) <= 1);
/** Os dois nomes têm as mesmas palavras (com tolerância de 1 letra por palavra). */
function mesmoNome(a, b) {
  const A = toks(a);
  const B = toks(b);
  if (!A.length || A.length !== B.length) return false;
  const usados = new Set();
  return A.every((x) => {
    const j = B.findIndex((y, k) => !usados.has(k) && igual(x, y));
    if (j < 0) return false;
    usados.add(j);
    return true;
  });
}

// ---- vínculos da Lei 2.849/2019 no levantamento ----
const acervo = new DatabaseSync(path.join(ORIGEM, 'dados', 'logradouros.db'), { readOnly: true });
const lei = acervo.prepare("SELECT id FROM lei WHERE numero = '2849' AND ano = 2019").get();
if (!lei) throw new Error('Lei 2.849/2019 não encontrada no acervo.');
const vinculos = acervo
  .prepare('SELECT nome_na_lei, observacao FROM lei_logradouro WHERE lei_id = ?')
  .all(lei.id)
  .map((v) => {
    const m = /bairro\(s\)\s+(.+)$/i.exec(v.observacao || '');
    return { nome: v.nome_na_lei, bairros: m ? m[1].split(/\s*,\s*/).map((b) => b.trim()).filter(Boolean) : [] };
  })
  .filter((v) => v.nome && v.bairros.length);

const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const bairrosExistentes = new Map(db.prepare("SELECT DISTINCT bairro FROM logradouros WHERE bairro IS NOT NULL").all().map((r) => [fold(r.bairro), r.bairro]));
const semBairro = db.prepare("SELECT id, nome, observacoes, lei_planilha FROM logradouros WHERE bairro IS NULL OR bairro = '' ORDER BY nome").all();
const nomesBase = new Set(db.prepare('SELECT nome FROM logradouros').all().map((r) => fold(r.nome)));
const anosLeis = new Map();
for (const r of db.prepare('SELECT logradouro_id, ano FROM leis').all()) anosLeis.set(r.logradouro_id, Math.max(anosLeis.get(r.logradouro_id) || 0, r.ano));
/** Ano da lei de denominação mais recente conhecida (planilha ou lei anexada). */
const anoDenominacao = (l) => Math.max(Number((/\/(\d{4})\s*$/.exec(l.lei_planilha || '') || [])[1]) || 0, anosLeis.get(l.id) || 0);
const posteriores = [];

const unico = [];
const varios = [];
const ambiguos = [];
let semCorrespondencia = 0;
for (const l of semBairro) {
  // Uma lei de 2019 não pode citar logradouro denominado depois dela.
  if (anoDenominacao(l) > 2019) { posteriores.push(l); continue; }
  // Correspondência aproximada não vale se o nome da lei é exatamente o de OUTRO logradouro da base.
  const achados = vinculos.filter((v) => mesmoNome(l.nome, v.nome) && (fold(v.nome) === fold(l.nome) || !nomesBase.has(fold(v.nome)) || fold(v.nome.replace(/^(Av\.|Rua|R\.)\s+/i, '')) === fold(l.nome.replace(/^\S+\s+/, ''))));
  const bairros = [...new Set(achados.flatMap((v) => v.bairros))];
  if (!achados.length) semCorrespondencia++;
  else if (new Set(achados.map((a) => fold(a.nome))).size > 1) ambiguos.push({ ...l, achados });
  else if (bairros.length === 1) unico.push({ ...l, bairro: bairrosExistentes.get(fold(bairros[0])) || bairros[0], nomeLei: achados[0].nome });
  else varios.push({ ...l, bairros, nomeLei: achados[0].nome });
}

console.log(`Sem bairro: ${semBairro.length} | um bairro na lei: ${unico.length} | vários bairros: ${varios.length} | nome ambíguo: ${ambiguos.length} | não citados na lei: ${semCorrespondencia} | denominados após 2019 (ignorados): ${posteriores.length}`);
const porBairro = {};
unico.forEach((u) => (porBairro[u.bairro] = (porBairro[u.bairro] || 0) + 1));
console.log('Por bairro:', porBairro);
if (process.argv.includes('--listar')) {
  unico.forEach((u) => console.log(`  ${u.nome}  →  ${u.bairro}${fold(u.nomeLei) !== fold(u.nome) ? `   (na lei: "${u.nomeLei}")` : ''}`));
  varios.forEach((v) => console.log(`  [vários] ${v.nome}  →  ${v.bairros.join(', ')}`));
  ambiguos.forEach((a) => console.log(`  [ambíguo] ${a.nome}  →  ${a.achados.map((x) => x.nome + ' (' + x.bairros.join(', ') + ')').join(' | ')}`));
}

if (GRAVAR) {
  const hoje = new Date().toLocaleDateString('pt-BR');
  const junta = (obs, nota) => (obs ? obs + '\n' + nota : nota);
  const setB = db.prepare("UPDATE logradouros SET bairro = ?, observacoes = ?, updated_at = datetime('now','localtime') WHERE id = ? AND (bairro IS NULL OR bairro = '')");
  const setO = db.prepare("UPDATE logradouros SET observacoes = ?, updated_at = datetime('now','localtime') WHERE id = ?");
  let n = 0;
  db.exec('BEGIN');
  for (const u of unico) {
    const nota = `Bairro conforme a Lei 2.849/2019 (institui os bairros)${fold(u.nomeLei) !== fold(u.nome) ? `, onde consta como "${u.nomeLei}"` : ''}. Preenchido em ${hoje}.`;
    n += Number(setB.run(u.bairro, junta(u.observacoes, nota), u.id).changes);
  }
  for (const v of varios) {
    if ((v.observacoes || '').includes('Lei 2.849/2019')) continue;
    setO.run(junta(v.observacoes, `Pela Lei 2.849/2019, o logradouro integra mais de um bairro: ${v.bairros.join(', ')}. Bairro não preenchido; defina o principal.`), v.id);
  }
  db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)')
    .run('Bairros — Lei 2.849/2019 (institui os bairros)', 'sistema', 0, n, 0, semBairro.length - n);
  db.exec('COMMIT');
  console.log(`Bairros gravados: ${n}. Anotados com vários bairros: ${varios.length}.`);
}
