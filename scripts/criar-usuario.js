'use strict';
// Cria um usuário com acesso ao sistema.
// Uso: npm.cmd run criar-usuario -- <usuario> "<Nome completo>"
// A senha é digitada no terminal, duas vezes, sem aparecer na tela.
const { criarUsuario } = require('../server/auth');
const { lerSenha, encerrarEntrada } = require('./ler-senha');

const [usuario, nome] = process.argv.slice(2);
if (!usuario || !nome) {
  console.error('Uso: npm.cmd run criar-usuario -- <usuario> "<Nome completo>"');
  process.exit(1);
}

(async () => {
  const s1 = await lerSenha('Senha (mín. 8 caracteres): ');
  const s2 = await lerSenha('Confirme a senha: ');
  encerrarEntrada();
  if (s1 == null || s1 !== s2) {
    console.error('Erro: as senhas não conferem.');
    process.exit(1);
  }
  try {
    criarUsuario(usuario, nome, s1);
    console.log(`Usuário "${usuario}" criado.`);
  } catch (e) {
    console.error('Erro: ' + (/UNIQUE/i.test(e.message) ? 'já existe um usuário com esse nome.' : e.message));
    process.exit(1);
  }
})();
