'use strict';
// Pesquisa o CEP de cada logradouro na base pública ViaCEP (dados dos Correios).
// Não grava nada no banco: gera pesquisa-cep/resultado.json e resultado.csv para conferência.
// Uso: node scripts/pesquisar-cep.js
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { fold } = require('../server/normalize');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const OUT = path.join(__dirname, '..', 'pesquisa-cep');
fs.mkdirSync(OUT, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'), { readOnly: true });
const lista = db.prepare('SELECT id, nome, tipo, bairro, cep FROM logradouros ORDER BY id').all();

const TIPOS = /^(rua|avenida|av|servidao|travessa|rodovia|estrada|alameda|praca|beco|ladeira|largo|via)\s+/;
const semTipo = (s) => fold(s).replace(TIPOS, '');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Cada resposta é salva assim que chega; uma nova execução continua de onde parou.
const CACHE = path.join(OUT, 'cache.json');
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
let bloqueado = false;

async function consultar(termo) {
  if (cache[termo]) return cache[termo];
  if (bloqueado) throw new Error('bloqueado');
  const url = `https://viacep.com.br/ws/SC/${encodeURIComponent('Porto Belo')}/${encodeURIComponent(termo)}/json/`;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (r.ok) {
        const j = await r.json();
        cache[termo] = Array.isArray(j) ? j : [];
        fs.writeFileSync(CACHE, JSON.stringify(cache));
        await espera(1200); // ritmo lento para não ser bloqueado
        return cache[termo];
      }
    } catch {}
    await espera(3000);
  }
  bloqueado = true; // serviço indisponível: não insiste, marca o restante como não consultado
  throw new Error('bloqueado');
}

(async () => {
  const resultados = [];
  let i = 0;
  for (const l of lista) {
    i++;
    // Termo de busca: nome sem o tipo e sem aspas/pontuação (a ViaCEP busca por "contém").
    let termo = String(l.nome).replace(/^\S+\s+/, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (termo.length < 3) termo = l.nome;
    let achados;
    try {
      achados = await consultar(termo);
      // Nomes longos podem não casar por abreviação; tenta as duas últimas palavras.
      const partes = termo.split(' ');
      if (!achados.length && partes.length > 2) achados = await consultar(partes.slice(-2).join(' '));
    } catch {
      resultados.push({ id: l.id, nome: l.nome, cep_atual: l.cep, situacao: 'nao_consultado', cep: null, bairro_correios: null, exatos: [], semelhantes: [] });
      continue;
    }
    const exatos = achados.filter((a) => fold(a.logradouro) === fold(l.nome));
    const semTipoIguais = achados.filter((a) => fold(a.logradouro) !== fold(l.nome) && semTipo(a.logradouro) === semTipo(l.nome));
    const ceps = [...new Set(exatos.map((a) => a.cep))];
    let situacao;
    if (ceps.length === 1) situacao = 'encontrado';
    else if (ceps.length > 1) situacao = 'varios_ceps';
    else if (semTipoIguais.length) situacao = 'tipo_diferente';
    else situacao = 'nao_encontrado';
    resultados.push({
      id: l.id,
      nome: l.nome,
      cep_atual: l.cep,
      situacao,
      cep: ceps.length === 1 ? ceps[0] : null,
      bairro_correios: ceps.length === 1 ? exatos[0].bairro : null,
      exatos: exatos.map((a) => ({ cep: a.cep, logradouro: a.logradouro, complemento: a.complemento, bairro: a.bairro })),
      semelhantes: (semTipoIguais.length ? semTipoIguais : achados)
        .slice(0, 8)
        .map((a) => ({ cep: a.cep, logradouro: a.logradouro, complemento: a.complemento, bairro: a.bairro })),
    });
    if (i % 25 === 0) console.log(`${i}/${lista.length}`);
    if (bloqueado) console.log("ViaCEP indisponível; restante marcado como não consultado.");
  }
  fs.writeFileSync(path.join(OUT, 'resultado.json'), JSON.stringify(resultados, null, 1));
  const csv = ['id;logradouro;situacao;cep;bairro_correios;ceps_encontrados;semelhantes']
    .concat(
      resultados.map((r) =>
        [
          r.id,
          r.nome,
          r.situacao,
          r.cep || '',
          r.bairro_correios || '',
          r.exatos.map((e) => `${e.cep}${e.complemento ? ' (' + e.complemento + ')' : ''}`).join(' | '),
          r.situacao === 'encontrado' ? '' : r.semelhantes.map((e) => `${e.logradouro} ${e.cep}`).join(' | '),
        ]
          .map((v) => String(v).replace(/;/g, ','))
          .join(';')
      )
    )
    .join('\r\n');
  fs.writeFileSync(path.join(OUT, 'resultado.csv'), '﻿' + csv);
  const cont = {};
  resultados.forEach((r) => (cont[r.situacao] = (cont[r.situacao] || 0) + 1));
  console.log(cont);
})();
