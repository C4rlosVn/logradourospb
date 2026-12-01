'use strict';
// Uso: npm run criar-usuario -- <usuario> "<Nome completo>"
// A senha é solicitada no terminal (não aparece na tela nem no histórico).
const readline = require('node:readline');
const { criarUsuario } = require('../server/auth');

const [usuario, nome] = process.argv.slice(2);
if (!usuario || !nome) {
  console.error('Uso: npm run criar-usuario -- <usuario> "<Nome completo>"');
  process.exit(1);
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl._writeToOutput = function (s) { if (!rl.mudo) rl.output.write(s); };
rl.question('Senha (mín. 8 caracteres): ', (senha) => {
  rl.mudo = false;
  rl.output.write('\n');
  rl.close();
  try {
    criarUsuario(usuario, nome, senha);
    console.log(`Usuário "${usuario}" criado.`);
  } catch (e) {
    console.error('Erro: ' + e.message);
    process.exit(1);
  }
});
rl.mudo = true;
