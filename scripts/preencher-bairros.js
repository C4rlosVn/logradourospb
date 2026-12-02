'use strict';
// Preenche o bairro de logradouros e estabelecimentos que estavam sem bairro (pesquisa de 02/12/2026).
// Só preenche bairro vazio e anota nas observações em que se baseou. Casos com fontes em conflito ficam de fora.
// Uso: node scripts/preencher-bairros.js            -> prévia
//      node scripts/preencher-bairros.js --gravar   -> grava (faça um backup antes)
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const GRAVAR = process.argv.includes('--gravar');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const LEI = (n) => `a Lei ${n}, que denomina o logradouro, cita o bairro`;
const POS = 'deduzido: todas as ruas vizinhas no OpenStreetMap com bairro no cadastro são desse bairro';
const PEREQUE = (n) => `deduzido: a Lei ${n} diz apenas "Perequê", e as ruas vizinhas ou citadas são desse bairro`;
const RUA = (n, r) => `deduzido: pela Lei ${n}, começa em ${r}, que é desse bairro no cadastro`;

const BP = 'Balneário Perequê', JD = 'Jardim Dourado', AP = 'Alto Perequê', SSL = 'Sertão de Santa Luzia', EE = 'Enseada Encantada';
const L = [
  [12, 'Centro', LEI('2165/2014')], [71, EE, LEI('2493/2017')], [72, EE, LEI('1253/2002')], [73, EE, LEI('2445/2016')],
  [82, 'Araçá', LEI('3012/2021')], [111, AP, LEI('2930/2020')], [124, 'Vila Nova', LEI('2421/2016')], [141, 'Vila Nova', LEI('1958/2011')],
  [267, BP, LEI('2874/2020')], [300, BP, LEI('2939/2020')], [373, AP, LEI('2938/2020')], [402, AP, LEI('2956/2021')],
  [405, AP, LEI('3615/2025')], [406, AP, LEI('3635/2025')], [407, AP, LEI('3621/2025')], [416, AP, LEI('3235/2023')],
  [422, 'Santa Luzia', LEI('2512/2017')], [423, 'Santa Luzia', LEI('2754/2019')], [424, 'Santa Luzia', LEI('2422/2016')],
  [444, SSL, LEI('3747/2026')], [448, SSL, LEI('3236/2023')], [452, SSL, LEI('2954/2021')], [454, 'Valongo', 'a Lei 3045/2021 cita o bairro Sertão do Valongo'],
  ...[384, 386, 387, 388, 390, 391, 394, 396, 398, 400].map((i) => [i, AP, LEI('3333/2023')]),
  [441, SSL, 'a Lei 1562/2007 diz que começa na Estrada Geral do Bairro Sertão de Santa Luzia'],
  [17, 'Centro', POS], [65, 'Centro', POS], [68, 'Centro', POS], [196, BP, POS], [197, BP, POS], [417, AP, RUA('3518/2024', 'Avenida José Neoli Cruz')],
  [200, BP, RUA('1070/1998', 'Rua José Alexandre Rocha')], [434, SSL, RUA('1609/2008', 'Rua das Rosas')],
  [409, AP, 'a Lei 943/1997 diz que começa na Estrada Geral de Santa Luzia (Alto Perequê)'],
  [164, BP, 'deduzido: a Lei 756/1993 diz apenas "Perequê", e 7 das 8 ruas vizinhas com bairro no cadastro são desse bairro (1 é de Vila Nova)'], [207, BP, PEREQUE('1328/2004')], [242, BP, PEREQUE('2567/2017')], [269, BP, PEREQUE('2398/2016')],
  [324, JD, PEREQUE('2789/2019')], [326, JD, PEREQUE('2423/2016')], [336, JD, PEREQUE('2225/2014')], [339, JD, PEREQUE('2402/2016')], [344, JD, PEREQUE('2988/2021')],
  [345, JD, PEREQUE('2281/2015')], [358, JD, PEREQUE('2409/2016')], [360, JD, PEREQUE('1133/2000')], [365, JD, PEREQUE('2397/2016')],
  [403, AP, PEREQUE('1893/2011')],
  [372, AP, 'deduzido: Lei 2305/2015, Loteamento Porto Fino, que as Leis 2930 e 2938/2020 situam no Alto Perequê'],
  [374, AP, 'deduzido: Lei 2602/2018, começa na Av. Tabelião Nomi Jacob, do Loteamento Porto Fino (Alto Perequê nas Leis 2930 e 2938/2020)'],
  [375, AP, 'deduzido: Lei 2701/2018, Loteamento Porto Fino (Alto Perequê nas Leis 2930 e 2938/2020)'],
];
const E = [
  [6, 'UPA 24', JD, 'CNES (Ministério da Saúde)'],
  [9, 'Acervo Municipal', 'Centro', POS],
  [10, 'Casa do Turista', 'Centro', POS],
  [15, 'Biblioteca Municipal', 'Vila Nova', POS],
];
// De fora, por conflito ou falta de fonte: 125, 142, 153, 159, 194, 217, 263, 264, 271, 307, 314, 356 e 446.

const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const nota = (o, base) => [o, `Bairro preenchido em 02/12/2026: ${base}.`].filter(Boolean).join('\n');
const plano = [];
for (const [id, bairro, base] of L) {
  const l = db.prepare('SELECT * FROM logradouros WHERE id = ?').get(id);
  if (!l) throw new Error(`logradouro ${id} não existe`);
  if (!l.bairro) plano.push(['logradouros', id, l.nome, bairro, base, nota(l.observacoes, base)]);
}
for (const [id, trecho, bairro, base] of E) {
  const e = db.prepare('SELECT * FROM equipamentos WHERE id = ?').get(id);
  if (!e || !e.nome.includes(trecho)) throw new Error(`equipamento ${id} inesperado`);
  if (!e.bairro) plano.push(['equipamentos', id, e.nome, bairro, base, nota(e.observacoes, base)]);
}
for (const [t, id, nome, b, base] of plano) console.log(`${t === 'logradouros' ? 'L' : 'E'}${id} ${nome} -> ${b}  (${base})`);
console.log(`\n${plano.filter((p) => p[0] === 'logradouros').length} logradouros e ${plano.filter((p) => p[0] === 'equipamentos').length} estabelecimentos.`);
if (!GRAVAR) {
  console.log('Prévia apenas: nada foi gravado.');
  process.exit(0);
}
db.exec('BEGIN IMMEDIATE');
try {
  for (const [t, id, , b, , obs] of plano) db.prepare(`UPDATE ${t} SET bairro=?, observacoes=?, updated_at=datetime('now','localtime') WHERE id=? AND bairro IS NULL`).run(b, obs, id);
  db.exec('COMMIT');
} catch (e) {
  db.exec('ROLLBACK');
  throw e;
}
console.log('Gravado.');
