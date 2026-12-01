'use strict';
// Sugere correspondências prováveis (grafia diferente) para logradouros ainda sem CEP.
// Não grava nada: gera pesquisa-cep/sugestoes.json para conferência.
const fs = require('node:fs');
const path = require('node:path');
const { fold } = require('../server/normalize');
const OUT = path.join(__dirname, '..', 'pesquisa-cep');
const rel = JSON.parse(fs.readFileSync(path.join(OUT, 'relatorio.json'), 'utf8'));
const { ceps } = JSON.parse(fs.readFileSync(path.join(OUT, 'opencep.json'), 'utf8'));
const usados = new Set(rel.filter((r) => r.situacao === 'encontrado').map((r) => r.cep_novo));
const cands = Object.values(ceps).filter((c) => c.logradouro && !usados.has(c.cep));

const ABREV = { dr: 'doutor', cap: 'capitao', ver: 'vereador', gov: 'governador', sen: 'senador', pe: 'padre', prof: 'professor', profa: 'professora', d: 'dona' };
const PART = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'as']);
const TIPO = /^(rua|avenida|servidao|travessa|rodovia|estrada|calcadao|alameda|praca)\s+/;
const fon = (w) => w.replace(/th/g, 't').replace(/ph/g, 'f').replace(/y/g, 'i').replace(/z/g, 's').replace(/w/g, 'v').replace(/(.)\1/g, '$1');
const toks = (s) =>
  fold(String(s).replace(/[^\p{L}\p{N}\s]/gu, ' ')).replace(TIPO, '')
    .split(' ').map((p) => ABREV[p] || p).filter((p) => p && !PART.has(p)).map(fon);
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
// Similaridade: tokens que casam (iguais ou com 1 letra de diferença) / total de tokens do maior nome.
function sim(a, b) {
  const A = toks(a), B = toks(b);
  let m = 0;
  const usadosB = new Set();
  for (const x of A) {
    const j = B.findIndex((y, k) => !usadosB.has(k) && (x === y || (x.length > 3 && lev(x, y) <= 1)));
    if (j >= 0) { m++; usadosB.add(j); }
  }
  return m / Math.max(A.length, B.length);
}
const sug = [];
for (const r of rel.filter((x) => x.situacao !== 'encontrado' && !x.cep)) {
  const ranking = cands.map((c) => ({ c, s: sim(r.nome, c.logradouro) })).filter((x) => x.s >= 0.6).sort((a, b) => b.s - a.s);
  if (!ranking.length) continue;
  const top = ranking[0].s;
  const melhores = ranking.filter((x) => x.s === top);
  sug.push({ id: r.id, nome: r.nome, situacao: r.situacao, score: Math.round(top * 100),
    opcoes: melhores.map(({ c }) => ({ cep: c.cep, logradouro: c.logradouro, complemento: c.complemento || '', bairro: c.bairro })) });
}
sug.sort((a, b) => b.score - a.score);
fs.writeFileSync(path.join(OUT, 'sugestoes.json'), JSON.stringify(sug, null, 1));
console.log('sugestões:', sug.length);
for (const s of sug) console.log(`${s.score}% [${s.id}] ${s.nome} (${s.situacao})  =>  ` + s.opcoes.map((o) => `${o.logradouro} ${o.cep}${o.complemento ? ' (' + o.complemento + ')' : ''} - ${o.bairro}`).join(' | '));
