'use strict';
// Levanta todos os CEPs da faixa de Porto Belo (88210-000 a 88214-999) na base aberta OpenCEP
// (dados dos Correios). Salva o progresso em pesquisa-cep/opencep.json; pode ser interrompido e retomado.
// Uso: node scripts/levantar-ceps.js
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'pesquisa-cep');
fs.mkdirSync(OUT, { recursive: true });
const ARQ = path.join(OUT, 'opencep.json');
const dados = fs.existsSync(ARQ) ? JSON.parse(fs.readFileSync(ARQ, 'utf8')) : { consultados: {}, ceps: {} };
const salvar = () => fs.writeFileSync(ARQ, JSON.stringify(dados));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const INICIO = 88210000;
const FIM = 88214999;
const fila = [];
for (let n = INICIO; n <= FIM; n++) if (!dados.consultados[n]) fila.push(String(n));

async function consultar(cep) {
  for (let t = 1; t <= 3; t++) {
    try {
      const r = await fetch(`https://opencep.com/v1/${cep}`, { signal: AbortSignal.timeout(15000) });
      if (r.status === 404) return null;
      if (r.ok) return await r.json();
    } catch {}
    await espera(2000 * t);
  }
  throw new Error('falha');
}

let feitos = 0;
let falhas = 0;
async function trabalhador() {
  while (fila.length) {
    const cep = fila.shift();
    try {
      const j = await consultar(cep);
      if (j && j.localidade === 'Porto Belo') dados.ceps[cep] = j;
      dados.consultados[cep] = 1;
    } catch {
      falhas++;
    }
    if (++feitos % 250 === 0) {
      salvar();
      console.log(`${feitos} consultados, ${Object.keys(dados.ceps).length} CEPs de Porto Belo, ${falhas} falhas`);
    }
    await espera(100);
  }
}

(async () => {
  console.log(`${fila.length} CEPs a consultar`);
  await Promise.all([1, 2, 3, 4].map(trabalhador));
  salvar();
  console.log(`Concluído: ${Object.keys(dados.ceps).length} CEPs de Porto Belo; ${falhas} falhas (rode de novo para repetir).`);
})();
