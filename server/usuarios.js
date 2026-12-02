'use strict';
// Gerência de usuários: só o administrador. Cria, edita, libera permissões, desativa e redefine senha.
// Há um único administrador (o primeiro usuário do sistema); ele não é criado, rebaixado nem desativado por aqui.
const { db, tx } = require('./db');
const { clean } = require('./normalize');
const auth = require('./auth');
const auditoria = require('./auditoria');

const publico = (u) => ({ id: u.id, usuario: u.usuario, nome: u.nome, admin: !!u.admin, ativo: !!u.ativo, trocarSenha: !!u.trocar_senha, permissoes: auth.lerPermissoes(u), created_at: u.created_at });

function registrar(app, { wrap, falha }) {
  const um = (id) => db.prepare('SELECT * FROM usuarios WHERE id = ?').get(Number(id));
  const editavel = (id) => {
    const u = um(id);
    if (!u) falha('Usuário não encontrado.', 404);
    if (u.admin) falha('O administrador não pode ser alterado por aqui.', 403);
    return u;
  };
  const validarPermissoes = (p) => {
    if (!Array.isArray(p) || p.some((x) => !Object.hasOwn(auth.PERMISSOES, x))) falha('Permissões inválidas.');
    return [...new Set(p)];
  };
  const nomes = (p) => p.map((x) => auth.PERMISSOES[x]).join(', ') || 'Só consulta';
  const validarNome = (v) => {
    const nome = clean(v);
    if (!nome) falha('Informe o nome.');
    if (nome.length > 100) falha('Nome muito longo (máximo 100 caracteres).');
    return nome;
  };

  app.get('/api/usuarios', auth.exigirAdmin, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ permissoes: auth.PERMISSOES, usuarios: db.prepare('SELECT * FROM usuarios ORDER BY admin DESC, ativo DESC, nome').all().map(publico) });
  });

  app.post('/api/usuarios', auth.exigirAdmin, wrap((req, res) => {
    const b = req.body || {};
    const permissoes = validarPermissoes(b.permissoes || []);
    const nome = validarNome(b.nome);
    let r;
    try {
      r = auth.criarUsuario(String(b.usuario || '').trim(), nome, b.senha, { quem: req.usuario, permissoes, trocarSenha: true });
    } catch (e) {
      falha(/UNIQUE/i.test(e.message) ? 'Já existe um usuário com esse nome de acesso.' : e.message);
    }
    res.status(201).json(publico(um(r.lastInsertRowid)));
  }));

  app.put('/api/usuarios/:id', auth.exigirAdmin, wrap((req, res) => {
    const u = editavel(req.params.id);
    const b = req.body || {};
    const nome = validarNome(b.nome);
    const permissoes = validarPermissoes(b.permissoes);
    const ativo = b.ativo ? 1 : 0;
    const campos = {};
    if (nome !== u.nome) campos.nome = { de: u.nome, para: nome };
    if (nomes(permissoes) !== nomes(auth.lerPermissoes(u))) campos.permissoes = { de: nomes(auth.lerPermissoes(u)), para: nomes(permissoes) };
    if (ativo !== u.ativo) campos.ativo = { de: u.ativo, para: ativo };
    if (Object.keys(campos).length) tx(() => {
      db.prepare('UPDATE usuarios SET nome = ?, permissoes = ?, ativo = ? WHERE id = ?').run(nome, JSON.stringify(permissoes), ativo, u.id);
      if (!ativo) db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(u.id);
      auditoria.usuario(req.usuario, 'alterou', { ...u, nome }, campos);
    });
    res.json(publico(um(u.id)));
  }));

  // Senha provisória: encerra as sessões da pessoa, que precisa trocá-la no próximo acesso.
  app.post('/api/usuarios/:id/senha', auth.exigirAdmin, wrap((req, res) => {
    const u = editavel(req.params.id);
    const erro = auth.validaSenha(req.body?.senha);
    if (erro) falha(erro);
    const hash = auth.hashSenha(req.body.senha);
    tx(() => {
      db.prepare('UPDATE usuarios SET senha_hash = ?, trocar_senha = 1 WHERE id = ?').run(hash, u.id);
      db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(u.id);
      auditoria.usuario(req.usuario, 'alterou', u, { senha: { de: null, para: null } }, 'Redefinida pelo administrador');
    });
    res.json({ ok: true });
  }));
}

module.exports = { registrar };
