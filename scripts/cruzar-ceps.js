'use strict';
// Cruza os logradouros cadastrados com os CEPs levantados (pesquisa-cep/opencep.json).
// Uso: node scripts/cruzar-ceps.js            -> só gera o relatório pesquisa-cep/relatorio.csv
//      node scripts/cruzar-ceps.js --gravar   -> grava os CEPs com correspondência única e exata
// Só preenche CEP vazio; nunca sobrescreve CEP já informado.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { fold } = require('../server/normalize');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const OUT = path.join(__dirname, '..', 'pesquisa-cep');
const { ceps } = JSON.parse(fs.readFileSync(path.join(OUT, 'opencep.json'), 'utf8'));
const GRAVAR = process.argv.includes('--gravar');

// Abreviações comuns na base dos Correios.
const ABREV = { dr: 'doutor', dra: 'doutora', cap: 'capitao', ver: 'vereador', gov: 'governador', sen: 'senador', pe: 'padre', prof: 'professor', profa: 'professora', sto: 'santo', sta: 'santa', pres: 'presidente', cel: 'coronel', ten: 'tenente', sgt: 'sargento', des: 'desembargador', dep: 'deputado', eng: 'engenheiro', maj: 'major', frei: 'frei', d: 'dona' };
const TIPO = /^(rua|avenida|av|servidao|travessa|rodovia|estrada|alameda|praca|beco|ladeira|largo|via)\s+/;
const chave = (s) =>
  fold(String(s).replace(/[^\p{L}\p{N}\s]/gu, ' '))
    .split(' ')
    .map((p) => ABREV[p] || p)
    .join(' ');
const semTipo = (s) => chave(s).replace(TIPO, '');

const porNome = new Map();
const porNomeSemTipo = new Map();
for (const c of Object.values(ceps)) {
  if (!c.logradouro) continue; // CEP geral da cidade
  const e = { cep: c.cep, logradouro: c.logradouro, complemento: c.complemento || '', bairro: c.bairro || '' };
  for (const [mapa, k] of [[porNome, chave(c.logradouro)], [porNomeSemTipo, semTipo(c.logradouro)]]) {
    if (!mapa.has(k)) mapa.set(k, []);
    mapa.get(k).push(e);
  }
}

const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const lista = db.prepare('SELECT id, nome, bairro, cep FROM logradouros ORDER BY nome').all();
const res = lista.map((l) => {
  const exatos = porNome.get(chave(l.nome)) || [];
  const outrosTipos = exatos.length ? [] : porNomeSemTipo.get(semTipo(l.nome)) || [];
  const unicos = [...new Set(exatos.map((e) => e.cep))];
  let situacao = 'nao_encontrado';
  if (unicos.length === 1) situacao = 'encontrado';
  else if (unicos.length > 1) situacao = 'varios_ceps';
  else if (outrosTipos.length) situacao = 'tipo_diferente';
  return { ...l, situacao, cep_novo: unicos.length === 1 ? unicos[0] : null, exatos, outrosTipos };
});

const cont = {};
res.forEach((r) => (cont[r.situacao] = (cont[r.situacao] || 0) + 1));
console.log('CEPs de logradouro na base:', [...porNome.values()].flat().length, '| resultado:', cont);

const linha = (r) =>
  [
    r.id,
    r.nome,
    r.situacao,
    r.cep_novo || '',
    r.situacao === 'encontrado' ? r.exatos[0].bairro : '',
    (r.exatos.length ? r.exatos : r.outrosTipos).map((e) => `${e.logradouro} ${e.cep}${e.complemento ? ' (' + e.complemento + ')' : ''} - ${e.bairro}`).join(' | '),
  ]
    .map((v) => String(v).replace(/;/g, ','))
    .join(';');
fs.writeFileSync(
  path.join(OUT, 'relatorio.csv'),
  '﻿' + ['id;logradouro;situacao;cep;bairro_correios;correspondencias_correios'].concat(res.map(linha)).join('\r\n')
);
fs.writeFileSync(path.join(OUT, 'relatorio.json'), JSON.stringify(res, null, 1));

if (GRAVAR) {
  const upd = db.prepare("UPDATE logradouros SET cep = ?, updated_at = datetime('now','localtime') WHERE id = ? AND (cep IS NULL OR cep = '')");
  let n = 0;
  db.exec('BEGIN');
  for (const r of res) if (r.situacao === 'encontrado' && !r.cep) n += Number(upd.run(r.cep_novo, r.id).changes);
  db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)').run(
    'Pesquisa de CEP — base OpenCEP (dados dos Correios)',
    'sistema',
    0,
    n,
    lista.length - n,
    0
  );
  db.exec('COMMIT');
  console.log(`CEPs gravados: ${n}`);
}
