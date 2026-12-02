'use strict';
const crypto = require('node:crypto');
const { db, tx } = require('./db');
const auditoria = require('./auditoria');

const COOKIE = 'plg_sessao';
const DURACAO_MS = 12 * 60 * 60 * 1000; // 12 horas

function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(senha, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function confereSenha(senha, armazenado) {
  const [alg, salt, hash] = String(armazenado).split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const calc = crypto.scryptSync(senha, salt, 64);
  const esperado = Buffer.from(hash, 'hex');
  return esperado.length === calc.length && crypto.timingSafeEqual(calc, esperado);
}

function validaSenha(senha) {
  if (typeof senha !== 'string' || senha.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  return null;
}

function criarUsuario(usuario, nome, senha) {
  const erro = validaSenha(senha);
  if (erro) throw new Error(erro);
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(usuario || '')) throw new Error('Usuário deve ter de 3 a 40 caracteres (letras, números, ponto, hífen ou sublinhado).');
  if (!nome || !String(nome).trim()) throw new Error('Informe o nome.');
  const hash = hashSenha(senha);
  return tx(() => {
    const u = { usuario, nome: String(nome).trim() };
    const r = db.prepare('INSERT INTO usuarios (usuario, nome, senha_hash) VALUES (?,?,?)').run(u.usuario, u.nome, hash);
    auditoria.usuario(null, 'criou', { ...u, id: Number(r.lastInsertRowid) }, { usuario: { de: null, para: u.usuario }, nome: { de: null, para: u.nome } });
    return r;
  });
}

function totalUsuarios() {
  return db.prepare('SELECT COUNT(*) n FROM usuarios').get().n;
}

function lerCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const valor = part.slice(i + 1).trim();
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(valor);
    } catch {
      // Cookie malformado (de outro sistema no mesmo endereço, por exemplo): ignora em vez de falhar.
    }
  }
  return out;
}

function abrirSessao(res, usuarioId, req) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessoes WHERE expira_em < ?').run(Date.now());
  db.prepare('INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?,?,?)').run(token, usuarioId, Date.now() + DURACAO_MS);
  const seguro = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DURACAO_MS / 1000}${seguro}`);
}

function encerrarSessao(req, res) {
  const token = lerCookies(req)[COOKIE];
  if (token) db.prepare('DELETE FROM sessoes WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

/** Encerra as outras sessões do usuário, mantendo a desta requisição (usado ao trocar a senha). */
function encerrarOutrasSessoes(req) {
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?').run(req.usuario.id, lerCookies(req)[COOKIE] || '');
}

/** Middleware: anexa req.usuario quando houver sessão válida. */
function carregarUsuario(req, _res, next) {
  const token = lerCookies(req)[COOKIE];
  if (token) {
    const u = db
      .prepare(
        `SELECT u.id, u.usuario, u.nome FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
         WHERE s.token = ? AND s.expira_em > ?`
      )
      .get(token, Date.now());
    if (u) req.usuario = u;
  }
  next();
}

function exigirLogin(req, res, next) {
  if (!req.usuario) return res.status(401).json({ erro: 'Faça login para realizar esta operação.' });
  next();
}

// Limite simples de tentativas: login por IP e troca de senha por usuário.
const tentativas = new Map();
setInterval(() => {
  const limite = Date.now() - 15 * 60 * 1000;
  for (const [ip, t] of tentativas) if (t.desde < limite) tentativas.delete(ip);
}, 10 * 60 * 1000).unref();
function limitar(chave, req, res, next) {
  const agora = Date.now();
  const t = tentativas.get(chave) || { n: 0, desde: agora };
  if (agora - t.desde > 15 * 60 * 1000) {
    t.n = 0;
    t.desde = agora;
  }
  if (t.n >= 10) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
  t.n++;
  tentativas.set(chave, t);
  req.limparTentativas = () => tentativas.delete(chave);
  next();
}
const limiteLogin = (req, res, next) => limitar(req.ip, req, res, next);
const limiteSenha = (req, res, next) => limitar('senha:' + req.usuario.id, req, res, next);

module.exports = {
  hashSenha,
  confereSenha,
  validaSenha,
  criarUsuario,
  totalUsuarios,
  abrirSessao,
  encerrarSessao,
  encerrarOutrasSessoes,
  carregarUsuario,
  exigirLogin,
  limiteLogin,
  limiteSenha,
};
