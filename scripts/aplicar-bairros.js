'use strict';
// Preenche o bairro (somente quando vazio) com o bairro dos Correios, para logradouros
// cujo CEP próprio foi identificado na pesquisa de CEP. Vias com vários CEPs só recebem
// bairro quando todos os trechos estão no mesmo bairro.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const OUT = path.join(__dirname, '..', 'pesquisa-cep');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const rel = JSON.parse(fs.readFileSync(path.join(OUT, 'relatorio.json'), 'utf8'));
const sug = JSON.parse(fs.readFileSync(path.join(OUT, 'sugestoes.json'), 'utf8'));
const grupos = JSON.parse(fs.readFileSync(path.join(OUT, 'grupos.json'), 'utf8'));

const bairro = new Map();
for (const r of rel) if (r.situacao === 'encontrado') bairro.set(r.id, r.exatos[0].bairro);
for (const s of sug) {
  if (grupos.alta.includes(s.id)) bairro.set(s.id, s.opcoes[0].bairro);
  if (grupos.varios.includes(s.id)) {
    const b = [...new Set(s.opcoes.map((o) => o.bairro))];
    if (b.length === 1) bairro.set(s.id, b[0]);
  }
}
const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const upd = db.prepare("UPDATE logradouros SET bairro = ?, updated_at = datetime('now','localtime') WHERE id = ? AND (bairro IS NULL OR bairro = '')");
let n = 0;
db.exec('BEGIN');
for (const [id, b] of bairro) if (b) n += Number(upd.run(b, id).changes);
db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)').run(
  'Bairros — base de CEPs dos Correios (OpenCEP)', 'sistema', 0, n, 0, 0);
db.exec('COMMIT');
console.log('bairros preenchidos:', n);
const c = db.prepare("SELECT COALESCE(bairro,'(não informado)') b, COUNT(*) n FROM logradouros GROUP BY b ORDER BY n DESC").all();
c.forEach((x) => console.log(`  ${x.b}: ${x.n}`));
