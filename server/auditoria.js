'use strict';
// Registro de auditoria: quem criou, alterou ou excluiu o quê, e quando, com os valores de antes e depois.
// Chame dentro da mesma transação da mudança: ou grava os dois, ou nenhum. A tabela não aceita alteração nem exclusão.
const { db } = require('./db');
const { fold } = require('./normalize');

const TABELAS = { logradouro: 'logradouros', lei: 'leis', equipamento: 'equipamentos', imovel: 'imoveis' };
const ACOES = ['criou', 'alterou', 'excluiu'];
const IGNORADOS = new Set(['id', 'created_at', 'updated_at']);

const linha = (entidade, id) => db.prepare(`SELECT * FROM ${TABELAS[entidade]} WHERE id = ?`).get(id);

function rotulo(entidade, r) {
  if (entidade === 'lei') return `Lei ${r.numero}/${r.ano} — ${db.prepare('SELECT nome FROM logradouros WHERE id = ?').get(r.logradouro_id)?.nome || 'logradouro excluído'}`;
  if (entidade === 'imovel') return `Matrícula ${r.matricula}`;
  return r.nome;
}

/** Só os campos que mudaram (criação: de vazio; exclusão: para vazio). */
function mudancas(antes, depois) {
  const out = {};
  for (const c of Object.keys(depois || antes)) {
    const de = antes?.[c] ?? null;
    const para = depois?.[c] ?? null;
    if (!IGNORADOS.has(c) && de !== para) out[c] = { de, para };
  }
  return out;
}

function gravar(quem, acao, entidade, id, { nome, ref = null, campos, origem = null }) {
  const u = quem || { usuario: 'sistema', nome: 'Sistema' };
  db.prepare(`INSERT INTO auditoria (usuario, usuario_nome, acao, entidade, entidade_id, ref_id, rotulo, campos, origem, busca) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(u.usuario, u.nome || u.usuario, acao, entidade, id, ref, nome, JSON.stringify(campos), origem, fold([nome, u.usuario, u.nome, origem].filter(Boolean).join(' ')));
}

const dados = (entidade, r, campos, origem) => ({ nome: rotulo(entidade, r), ref: entidade === 'lei' ? r.logradouro_id : null, campos, origem });

function criou(quem, entidade, id, origem) {
  const r = linha(entidade, id);
  gravar(quem, 'criou', entidade, id, dados(entidade, r, mudancas(null, r), origem));
}
/** `antes` é a linha lida antes da mudança. Sem diferença, não registra. */
function alterou(quem, entidade, antes, origem) {
  const r = linha(entidade, antes.id);
  const campos = mudancas(antes, r);
  if (Object.keys(campos).length) gravar(quem, 'alterou', entidade, antes.id, dados(entidade, r, campos, origem));
}
/** Chame antes de excluir. */
function excluiu(quem, entidade, antes, origem) {
  gravar(quem, 'excluiu', entidade, antes.id, dados(entidade, antes, mudancas(antes, null), origem));
}
/** Usuários: registra o fato, nunca a senha. */
function usuario(quem, acao, u, campos, origem) {
  gravar(quem, acao, 'usuario', u.id, { nome: `${u.nome} (${u.usuario})`, campos, origem });
}

function registrar(app, { exigir, wrap, falha }) {
  app.get('/api/auditoria', exigir('historico'), wrap((req, res) => {
    const q = req.query;
    const texto = (v) => (typeof v === 'string' ? v.trim() : '');
    const cond = [];
    const par = [];
    const onde = (sql, ...v) => (cond.push(sql), par.push(...v));
    const entidade = texto(q.entidade);
    if (!req.usuario.admin) onde("entidade <> 'usuario'"); // mudanças de usuários e permissões: só o administrador vê
    if (entidade) {
      if (!TABELAS[entidade] && entidade !== 'usuario') falha('Tipo de registro inválido.');
      const id = Number(q.id);
      // Histórico de um logradouro inclui o das leis dele.
      if (id && entidade === 'logradouro') onde("((entidade = 'logradouro' AND entidade_id = ?) OR (entidade = 'lei' AND ref_id = ?))", id, id);
      else {
        onde('entidade = ?', entidade);
        if (id) onde('entidade_id = ?', id);
      }
    }
    if (texto(q.acao)) {
      if (!ACOES.includes(q.acao)) falha('Ação inválida.');
      onde('acao = ?', q.acao);
    }
    if (texto(q.usuario)) onde('usuario = ?', texto(q.usuario));
    for (const t of fold(texto(q.q)).split(' ').filter(Boolean)) onde('instr(busca, ?) > 0', t);
    const data = /^\d{4}-\d{2}-\d{2}$/;
    if (data.test(texto(q.de))) onde('quando >= ?', q.de);
    if (data.test(texto(q.ate))) onde("quando < date(?, '+1 day')", q.ate);
    const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
    const tam = Math.min(100, Math.max(1, Number(q.tam) || 50));
    const pag = Math.max(1, Math.trunc(Number(q.pag)) || 1);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      total: db.prepare(`SELECT COUNT(*) n FROM auditoria ${where}`).get(...par).n,
      pag,
      tam,
      itens: db.prepare(`SELECT id, quando, usuario, usuario_nome, acao, entidade, entidade_id, ref_id, rotulo, campos, origem FROM auditoria ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .all(...par, tam, (pag - 1) * tam).map((r) => ({ ...r, campos: JSON.parse(r.campos) })),
      usuarios: db.prepare('SELECT usuario, MAX(usuario_nome) nome FROM auditoria GROUP BY usuario ORDER BY nome').all(),
      inicio: db.prepare('SELECT MIN(quando) d FROM auditoria').get().d,
    });
  }));
}

module.exports = { registrar, criou, alterou, excluiu, usuario, linha };
