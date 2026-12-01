'use strict';
// Aplica as decisões da revisão de CEP (01/12/2026):
//  - correspondências prováveis (grafia/tipo diferente): grava o CEP e anota o nome nos Correios;
//  - vias com vários CEPs: campo CEP vazio e lista de CEPs por trecho nas observações;
//  - logradouros ausentes da base dos Correios: CEP geral 88210-000, com anotação.
// Só altera registros sem CEP.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const OUT = path.join(__dirname, '..', 'pesquisa-cep');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const sug = JSON.parse(fs.readFileSync(path.join(OUT, 'sugestoes.json'), 'utf8'));
const grupos = JSON.parse(fs.readFileSync(path.join(OUT, 'grupos.json'), 'utf8'));
const porId = new Map(sug.map((s) => [s.id, s]));
const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const DATA = '01/12/2026';
const fonte = 'base de CEPs dos Correios (OpenCEP)';

const semCep = db.prepare("SELECT id, nome, observacoes FROM logradouros WHERE cep IS NULL OR cep = ''").all();
const upd = db.prepare("UPDATE logradouros SET cep = ?, observacoes = ?, updated_at = datetime('now','localtime') WHERE id = ?");
const junta = (obs, nota) => (obs ? obs + '\n' + nota : nota);
const cont = { provaveis: 0, varios: 0, geral: 0 };

db.exec('BEGIN');
for (const l of semCep) {
  const s = porId.get(l.id);
  if (grupos.alta.includes(l.id)) {
    const o = s.opcoes[0];
    upd.run(o.cep, junta(l.observacoes, `CEP ${o.cep} conforme ${fonte}, onde consta como "${o.logradouro}" (bairro ${o.bairro}). Pesquisa em ${DATA}.`), l.id);
    cont.provaveis++;
  } else if (grupos.varios.includes(l.id)) {
    const lista = s.opcoes.map((o) => `${o.cep}${o.complemento ? ' (' + o.complemento + ')' : ''} – ${o.bairro}`).join('; ');
    upd.run(null, junta(l.observacoes, `Via com mais de um CEP nos Correios, por trecho: ${lista}. Pesquisa em ${DATA}.`), l.id);
    cont.varios++;
  } else {
    let nota = `CEP geral de Porto Belo: o logradouro não consta na ${fonte}. Pesquisa em ${DATA}.`;
    if (grupos.media.includes(l.id)) {
      const o = s.opcoes[0];
      nota += ` Possível correspondência a conferir: "${o.logradouro}" (CEP ${o.cep}, bairro ${o.bairro}).`;
    }
    upd.run('88210-000', junta(l.observacoes, nota), l.id);
    cont.geral++;
  }
}
db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)').run(
  'Revisão de CEP — prováveis, vias com vários CEPs e CEP geral', 'sistema', 0, cont.provaveis + cont.varios + cont.geral, 0, 0);
db.exec('COMMIT');
console.log(cont);
