'use strict';
// Redefine a senha de um usuário (ex.: senha esquecida). Pode ser usado com o sistema ligado.
// Uso: npm.cmd run redefinir-senha -- <usuario>
// A nova senha é digitada no terminal, duas vezes, sem aparecer na tela.
// As sessões abertas desse usuário são encerradas.
const { db, tx } = require('../server/db');
const auditoria = require('../server/auditoria');
const { hashSenha, validaSenha } = require('../server/auth');
const { lerSenha, encerrarEntrada } = require('./ler-senha');

const usuario = process.argv[2];
if (!usuario) {
  const lista = db.prepare('SELECT usuario, nome FROM usuarios ORDER BY usuario').all();
  console.error('Uso: npm.cmd run redefinir-senha -- <usuario>');
  console.error('Usuários cadastrados: ' + (lista.map((u) => `${u.usuario} (${u.nome})`).join(', ') || 'nenhum'));
  process.exit(1);
}
const u = db.prepare('SELECT id, usuario, nome FROM usuarios WHERE usuario = ?').get(usuario);
if (!u) {
  console.error(`Usuário "${usuario}" não encontrado.`);
  process.exit(1);
}

(async () => {
  console.log(`Redefinir a senha de ${u.nome} (${u.usuario}).`);
  const s1 = await lerSenha('Nova senha (mín. 8 caracteres): ');
  const s2 = await lerSenha('Confirme a nova senha: ');
  encerrarEntrada();
  const erro = s1 == null ? 'Nenhuma senha informada.' : validaSenha(s1);
  if (erro) {
    console.error('Erro: ' + erro);
    process.exit(1);
  }
  if (s1 !== s2) {
    console.error('Erro: as senhas não conferem.');
    process.exit(1);
  }
  const hash = hashSenha(s1);
  tx(() => {
    db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(hash, u.id);
    db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(u.id);
    auditoria.usuario(null, 'alterou', u, { senha: { de: null, para: null } }, 'Redefinição pelo terminal');
  });
  console.log(`Senha de "${u.usuario}" redefinida. Entre no sistema com a nova senha.`);
})();
