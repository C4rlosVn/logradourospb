'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./server/db');
const importer = require('./server/importer');
const app = require('./server/app');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// Carga inicial: importa a planilha oficial somente se a base estiver vazia.
const PLANILHA = process.env.PLANILHA_INICIAL || path.join(__dirname, 'planilha-inicial', 'logradouros.xlsx');
if (db.prepare('SELECT COUNT(*) n FROM logradouros').get().n === 0 && fs.existsSync(PLANILHA)) {
  const lida = importer.lerPlanilha(fs.readFileSync(PLANILHA), PLANILHA);
  const previa = importer.gerarPrevia(lida.linhas);
  const incluir = previa.duplicidades.filter((d) => d.padraoIncluir).map((d) => d.chave);
  const r = importer.aplicarPrevia(previa, incluir, { arquivo: path.basename(PLANILHA) + ' (carga inicial)', usuario: 'sistema' });
  console.log(`Carga inicial: ${lida.linhas.length} linhas lidas, ${r.novos} logradouros importados, ${r.ignorados} linha(s) repetida(s) ignorada(s).`);
  previa.repetidasNoArquivo.forEach((d) => console.log(`  - Linha ${d.linha} ("${d.nome}") idêntica à linha ${d.igualA}.`));
}

// Carga inicial do Mapa Municipal (equipamentos identificados no OpenStreetMap), só com a tabela vazia.
const equip = require('./server/equipamentos');
const nEquip = equip.cargaInicial(equip.ARQUIVO_INICIAL);
if (nEquip) console.log(`Mapa Municipal: ${nEquip} equipamentos carregados do OpenStreetMap.`);

// Carga inicial dos Imóveis da Prefeitura (relatório de matrículas), só com a tabela vazia.
const nImoveis = require('./server/imoveis').cargaInicial();
if (nImoveis) console.log(`Imóveis da Prefeitura: ${nImoveis} matrículas carregadas.`);

app.listen(PORT, HOST, () => {
  console.log(`Sistema de Logradouros em http://localhost:${PORT}`);
});
