'use strict';
// Cruza a "lei indicada na planilha" de cada logradouro com o acervo de leis do levantamento
// anterior (banco + PDFs) e verifica se o texto da lei cita o nome do logradouro.
// Não grava nada: gera analise-leis/analise.json e analise.csv.
// Uso: node scripts/analisar-leis.js <pasta sistema_logradouros do levantamento>
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { fold } = require('../server/normalize');

const ORIGEM = process.argv[2];
if (!ORIGEM) {
  console.error('Uso: node scripts/analisar-leis.js <pasta sistema_logradouros>');
  process.exit(1);
}
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const OUT = path.join(__dirname, '..', 'analise-leis');
fs.mkdirSync(OUT, { recursive: true });

const acervo = new DatabaseSync(path.join(ORIGEM, 'dados', 'logradouros.db'), { readOnly: true });
const leis = acervo.prepare('SELECT * FROM lei').all();
const nomesNaLei = acervo
  .prepare('SELECT ll.lei_id, ll.nome_na_lei, ll.tipo_vinculo, l.nome FROM lei_logradouro ll JOIN logradouro l ON l.id = ll.logradouro_id')
  .all();
const porLei = new Map();
for (const n of nomesNaLei) {
  if (!porLei.has(n.lei_id)) porLei.set(n.lei_id, []);
  porLei.get(n.lei_id).push(n);
}
const chaveLei = (numero, ano) => `${String(numero).replace(/\D/g, '')}/${ano}`;
const leiPor = new Map(leis.map((l) => [chaveLei(l.numero, l.ano), l]));

// ---------- comparação de nomes (tolerante a grafia) ----------
const PART = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
const TIPO = /^(rua|avenida|av|servidao|travessa|rodovia|estrada|alameda|praca|calcadao|via|beco)\s+/;
const ABREV = { dr: 'doutor', cap: 'capitao', ver: 'vereador', gov: 'governador', sen: 'senador', pe: 'padre', prof: 'professor', profa: 'professora', d: 'dona' };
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
const igual = (x, y) => x === y || (x.length > 3 && lev(x, y) <= 1);

/** Fração dos tokens do nome que aparecem em sequência no texto (janela deslizante). */
function presenca(nome, texto) {
  const N = toks(nome);
  const T = toks(texto);
  if (!N.length || !T.length) return 0;
  let melhor = 0;
  for (let i = 0; i < T.length; i++) {
    if (!igual(N[0], T[i]) && !(N[1] && igual(N[1], T[i]))) continue;
    const janela = T.slice(Math.max(0, i - 2), i + N.length + 4);
    const usados = new Set();
    let m = 0;
    for (const n of N) {
      const j = janela.findIndex((t, k) => !usados.has(k) && igual(n, t));
      if (j >= 0) { usados.add(j); m++; }
    }
    melhor = Math.max(melhor, m / N.length);
    if (melhor === 1) break;
  }
  return melhor;
}

// ---------- análise ----------
const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'), { readOnly: true });
const logrs = db.prepare('SELECT id, nome, tipo, bairro, lei_planilha FROM logradouros ORDER BY nome').all();

const res = [];
for (const l of logrs) {
  const ref = l.lei_planilha;
  const m = ref && /^\s*(\d[\d.]*)\s*\/\s*(\d{4})\s*$/.exec(ref);
  const r = { id: l.id, nome: l.nome, bairro: l.bairro, lei_planilha: ref, situacao: '', lei: null, presenca: 0, nomes_na_lei: [], sugestoes: [] };
  // Leis do acervo que DENOMINAM um logradouro com este nome (vínculo "denominacao" do levantamento).
  // Citações soltas no texto não servem: uma lei costuma mencionar ruas vizinhas como referência.
  const denominam = [];
  for (const [leiId, vs] of porLei) {
    const x = leis.find((y) => y.id === leiId);
    if (!x || chaveLei(x.numero, x.ano) === '2849/2019') continue; // lei dos bairros
    if (vs.some((v) => v.tipo_vinculo !== 'bairro' && presenca(l.nome, v.nome_na_lei || v.nome) >= 0.99 && presenca(v.nome_na_lei || v.nome, l.nome) >= 0.99))
      denominam.push(`${x.numero}/${x.ano}`);
  }
  const citam = denominam;

  if (!ref) r.situacao = 'sem_referencia';
  else if (!m) r.situacao = 'referencia_nao_municipal'; // ex.: Lei Federal
  else {
    const lei = leiPor.get(chaveLei(m[1], m[2]));
    if (!lei) {
      // mesmo número com outro ano?
      const outroAno = leis.filter((x) => String(x.numero).replace(/\D/g, '') === m[1].replace(/\D/g, ''));
      r.situacao = outroAno.length ? 'ano_divergente' : 'nao_localizada';
      if (outroAno.length) r.sugestoes.push(...outroAno.map((x) => `${x.numero}/${x.ano} (mesmo número, outro ano)`));
    } else {
      r.lei = { id: lei.id, numero: lei.numero, ano: lei.ano, ementa: lei.ementa, tem_pdf: !!lei.pdf_arquivo, link: lei.link_original, pdf_origem: lei.pdf_origem };
      r.nomes_na_lei = (porLei.get(lei.id) || []).map((n) => n.nome_na_lei || n.nome);
      r.presenca = lei.texto ? Math.round(presenca(l.nome, lei.texto) * 100) / 100 : null;
      const denominaEste = r.nomes_na_lei.some((n) => presenca(l.nome, n) >= 0.99 && presenca(n, l.nome) >= 0.99);
      if (r.presenca === null) r.situacao = 'sem_texto';
      else if (denominaEste) r.situacao = 'confirmada';
      else if (r.presenca >= 0.99) r.situacao = 'citada_sem_denominar'; // nome aparece, mas a lei denomina outro(s)
      else if (r.presenca >= 0.6) r.situacao = 'provavel';
      else r.situacao = 'divergente';
    }
  }
  if (r.situacao !== 'confirmada') r.sugestoes.push(...citam.filter((c) => c !== (r.lei && `${r.lei.numero}/${r.lei.ano}`)).map((c) => `${c} (denomina este nome)`));
  res.push(r);
}

const cont = {};
res.forEach((r) => (cont[r.situacao] = (cont[r.situacao] || 0) + 1));
console.log(cont);
fs.writeFileSync(path.join(OUT, 'analise.json'), JSON.stringify(res, null, 1));
const csv = ['id;logradouro;bairro;lei_planilha;situacao;semelhanca_texto;ementa;nomes_que_a_lei_denomina;sugestoes']
  .concat(res.map((r) => [r.id, r.nome, r.bairro || '', r.lei_planilha || '', r.situacao, r.presenca ?? '', r.lei?.ementa || '', r.nomes_na_lei.join(' | '), r.sugestoes.join(' | ')]
    .map((v) => String(v).replace(/[;\r\n]+/g, ' ')).join(';')))
  .join('\r\n');
fs.writeFileSync(path.join(OUT, 'analise.csv'), '﻿' + csv);
