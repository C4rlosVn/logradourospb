'use strict';
// Preenche endereço, bairro, CEP, telefone e horário dos estabelecimentos do Mapa Municipal com dados publicados.
// Só preenche campos vazios: nunca sobrescreve o que já foi cadastrado. Não altera nome nem posição.
// Uso: node scripts/atualizar-equipamentos.js            -> prévia
//      node scripts/atualizar-equipamentos.js --gravar   -> grava (faça um backup antes)
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const GRAVAR = process.argv.includes('--gravar');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const CEP = '88210-000';
const PMPB = 'portobelo.sc.gov.br/locais-e-enderecos, consulta em 02/12/2026';
const CBM = 'enderecos.cbm.sc.gov.br, consulta em 02/12/2026';
const MEC = 'lista escolar do MEC reproduzida em cidadesdomeubrasil.com.br, consulta em 02/12/2026';
const PEREQUE = 'Balneário Perequê'; // "Perequê" na página; nome usado no cadastro de logradouros

// Chave: trecho exato do nome no cadastro, para conferir o id.
const D = [
  [7, 'Prefeitura Municipal', { endereco: 'Avenida Governador Celso Ramos, 2500', bairro: 'Centro', cep: CEP, telefone: '(47) 3369-4111' }],
  [12, 'Secretaria de S', { endereco: 'Rua Félix Walendowski, 321', bairro: PEREQUE, cep: CEP, telefone: '(47) 3369-6020', obs: 'O pino está a cerca de 110 m da Rua Félix Walendowsky: conferir a posição.' }],
  [15, 'Biblioteca Municipal', { endereco: 'Avenida Francisco Severiano dos Santos', cep: CEP, telefone: '(47) 3369-8576' }],
  [14, 'Palco das Artes', { endereco: 'Avenida Francisco Severiano dos Santos, 137', bairro: 'Vila Nova', cep: CEP, telefone: '(47) 3369-8969' }],
  [16, 'Nair Rebelo', { endereco: 'Avenida Francisco Severiano dos Santos, 192', bairro: 'Vila Nova', cep: CEP, telefone: '(47) 3369-5675', horario: '07:45 às 11:45 e 13:00 às 17:00', obs: 'E-mail: nairrebelo@portobelo.sc.gov.br' }],
  [11, 'Catarina Benedita', { endereco: 'Rua Ênio José Guerreiro, 435', bairro: 'Alto Perequê', cep: CEP, telefone: '(47) 3369-9388', horario: 'Escola: 07:45 às 11:45 e 13:00 às 17:00. Secretaria: 8:00 às 11:30 e 13:00 às 16:45', obs: 'E-mail: escolaguerreiro@portobelo.sc.gov.br\nConferir: o pino está a cerca de 515 m dessa rua, e a página da Prefeitura dá o mesmo endereço e telefone para a E.B.M. Maria Benta da Silva Cabral.' }],
  [25, 'Fidélis Antônio', { endereco: 'Rua Bento João Silvino, 108', bairro: 'Sertão de Santa Luzia', cep: CEP, telefone: '(47) 3165-0007' }],
  [29, 'Olinda Peixoto', { endereco: 'Rua São José, 157', bairro: 'Jardim Dourado', cep: CEP, telefone: '(47) 3369-9097' }],
  [27, 'Pedro Alemão', { endereco: 'Avenida José Neoli Cruz, 3572', bairro: 'Alto Perequê', cep: CEP, telefone: '(47) 3369-4991' }],
  [8, 'Tiradentes', { endereco: 'Rua Vereador José Manoel Serpa, 262', bairro: 'Centro', cep: CEP, telefone: '(47) 3369-5995', obs: 'Endereço e telefone de fonte não oficial: conferir.', fonte: MEC }],
  [31, 'Famap', { endereco: 'Rua Aderbal de Souza, 150', cep: CEP, telefone: '(47) 3098-7737' }],
  [21, 'Alda Furtado', { endereco: 'Rua Manoel Irineu da Silva, 152', bairro: 'Santa Luzia', cep: CEP, telefone: '(48) 3263-6467', obs: 'E-mail: escolaalda@portobelo.sc.gov.br' }],
  [22, 'Antônio Manoel', { endereco: 'Rua Antônio José de Aquino, s/n', bairro: 'Araçá', cep: CEP, telefone: '(47) 3369-8379', horario: '7h às 18h', obs: 'E-mail: ndiantonio@portobelo.sc.gov.br' }],
  [2, 'Augusto Bayer', { endereco: 'Avenida José Neoli Cruz, 1557', bairro: 'Alto Perequê', cep: CEP, telefone: '(47) 3369-9560', horario: '7:30 às 17:30', obs: 'E-mail: ndiaugusto@portobelo.sc.gov.br' }],
  [28, 'Estela Machado', { endereco: 'Rua Medianeira, s/n', bairro: PEREQUE, cep: CEP, telefone: '(47) 3369-8076', horario: '07:30 às 17:30', obs: 'E-mail: ndiestela@portobelo.sc.gov.br' }],
  [26, 'Isa Henning', { endereco: 'Rua Bento João Silvino, s/n', bairro: 'Sertão de Santa Luzia', cep: CEP, telefone: '(47) 3369-5535', horario: '7:30 às 17:30', obs: 'E-mail: ndiisahenning@portobelo.sc.gov.br' }],
  [1, 'Primeiros Passos', { endereco: 'Rua Mário Padilha, 667', bairro: 'Jardim Dourado', cep: CEP, telefone: '(47) 3369-5426', horario: '07:30 às 17:30', obs: 'E-mail: ndiprimeiros@portobelo.sc.gov.br' }],
  [17, 'Eliete Sebastiana', { endereco: 'Rua Manoel Machado, 196', bairro: 'Vila Nova', cep: CEP, telefone: '(47) 3369-4930', horario: '7:30 às 17:30', obs: 'E-mail: ndieliete@portobelo.sc.gov.br' }],
  [6, 'UPA 24', { endereco: 'Avenida Governador Celso Ramos, 1927', cep: CEP, telefone: '(47) 3369-5378', horario: '24 horas' }],
  [20, 'Central Maurílio', { endereco: 'Avenida Governador Celso Ramos, 2400', bairro: 'Centro', cep: CEP, horario: '07h às 19h', obs: 'Telefone a confirmar: a página da Prefeitura traz um número com dígito a mais, (47) 3369-59216.' }],
  [24, 'João Tomaz', { endereco: 'Rua José Manoel Ferreira, s/n', bairro: 'Sertão de Santa Luzia', cep: CEP, telefone: '(48) 3263-2983', horario: '08h às 17h' }],
  [23, 'Manoel José Domingos', { endereco: 'Rua Antônio José de Aquino, s/n', bairro: 'Araçá', cep: CEP, telefone: '(47) 3369-5498', horario: '08h às 17h' }],
  [18, 'Mauro João Jaques', { endereco: 'Rua Manoel Machado, s/n', bairro: 'Vila Nova', cep: CEP, telefone: '(47) 3369-8355', horario: '07h às 20h' }],
  [30, 'Pedro Tomazoni', { endereco: 'Rua Ruth Maria da Silva Lucinda, s/n', bairro: 'Santa Luzia', cep: CEP, telefone: '(48) 3263-0774', horario: '08h às 17h' }],
  [3, 'Varlinda', { endereco: 'Rua Mário Padilha, s/n', bairro: 'Jardim Dourado', cep: CEP, telefone: '(47) 3369-4894', horario: '07h às 20h', obs: 'Conferir a posição: no CNES, estas coordenadas são do CAPS (Rua Mário Padilha, 295) e a UBS fica no nº 661.' }],
  [4, 'Virgínia Tomazoni', { endereco: 'Avenida José Neoli Cruz, 1063', bairro: 'Alto Perequê', cep: CEP, telefone: '(47) 3369-9201', horario: '08h às 17h' }],
  [19, 'Corpo de Bombeiros', { endereco: 'Avenida Senador Atílio Fontana, 216', bairro: PEREQUE, cep: CEP, telefone: '(47) 3398-6576', fonte: CBM }],
  [5, 'Moacir João Pedro', { endereco: 'Rua Iara de Araújo Miranda, 137', bairro: PEREQUE, telefone: '(47) 3369-8217', horario: '08h às 12h e 13h às 17h' }],
  [13, 'Clube dos Idosos', { endereco: 'Rua Emílio Georg, 193', bairro: PEREQUE, telefone: '(47) 3369-5816', horario: '08h às 12h e 13h às 16h', obs: 'Na página da Prefeitura: CCI – Centro de Convivência do Idoso (mesma rua do pino; o telefone é o mesmo do CREAS).' }],
];

const CAMPOS = ['endereco', 'bairro', 'cep', 'telefone', 'horario'];
const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const plano = [];
for (const [id, trecho, d] of D) {
  const e = db.prepare('SELECT * FROM equipamentos WHERE id = ?').get(id);
  if (!e || !e.nome.includes(trecho)) throw new Error(`id ${id}: esperado "${trecho}", encontrado "${e && e.nome}"`);
  const novo = { ...e };
  const mudou = [];
  for (const c of CAMPOS) if (d[c] && !e[c]) { novo[c] = d[c]; mudou.push(c); }
  if (!mudou.length) continue;
  const fonte = d.fonte || PMPB;
  if (d.obs) novo.observacoes = [e.observacoes, d.obs].filter(Boolean).join('\n');
  novo.fonte = [e.fonte, `Endereço e contato: ${fonte}`].filter(Boolean).join('. ');
  plano.push({ novo, mudou });
}
for (const { novo: n, mudou } of plano) console.log(`#${n.id} ${n.nome}\n   ${n.endereco || '-'} | ${n.bairro || '-'} | ${n.telefone || '-'} | ${n.horario || '-'}   [${mudou.join(', ')}]`);
console.log(`\n${plano.length} estabelecimentos a atualizar.`);
if (!GRAVAR) {
  console.log('Prévia apenas: nada foi gravado.');
  process.exit(0);
}
db.exec('BEGIN IMMEDIATE');
try {
  const up = db.prepare("UPDATE equipamentos SET endereco=?, bairro=?, cep=?, telefone=?, horario=?, observacoes=?, fonte=?, updated_at=datetime('now','localtime') WHERE id=?");
  for (const { novo: n } of plano) up.run(n.endereco, n.bairro, n.cep, n.telefone, n.horario, n.observacoes, n.fonte, n.id);
  db.exec('COMMIT');
} catch (e) {
  db.exec('ROLLBACK');
  throw e;
}
console.log('Gravado.');
