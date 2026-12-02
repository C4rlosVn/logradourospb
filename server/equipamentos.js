'use strict';
// Mapa Municipal: cadastro dos equipamentos públicos (nome, categoria, posição e dados manuais).
const fs = require('node:fs');
const path = require('node:path');
const { db, tx } = require('./db');
const auditoria = require('./auditoria');
const { clean, formatCep } = require('./normalize');

const CATEGORIAS = ['administracao', 'educacao', 'infantil', 'saude', 'social', 'cultura', 'turismo', 'seguranca', 'fundacoes', 'outros'];
const CAMPOS_TEXTO = { endereco: 200, bairro: 100, telefone: 60, horario: 200, observacoes: 2000 };

/** Carga inicial: equipamentos identificados no OpenStreetMap (só nome, categoria e posição). */
function cargaInicial(arquivo) {
  if (db.prepare('SELECT COUNT(*) n FROM equipamentos').get().n > 0 || !fs.existsSync(arquivo)) return 0;
  const { fonte, equipamentos } = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const ins = db.prepare('INSERT INTO equipamentos (nome, categoria, lat, lng, fonte, osm_id) VALUES (?,?,?,?,?,?)');
  db.exec('BEGIN');
  for (const e of equipamentos) ins.run(e.nome, e.categoria, e.lat, e.lng, fonte, e.osm);
  db.exec('COMMIT');
  return equipamentos.length;
}

function validar(b, falha) {
  const nome = clean(b.nome);
  if (!nome) falha('Informe o nome do estabelecimento.');
  if (nome.length > 200) falha('Nome muito longo.');
  if (!CATEGORIAS.includes(b.categoria)) falha('Categoria inválida.');
  const d = { nome, categoria: b.categoria };
  for (const [k, max] of Object.entries(CAMPOS_TEXTO)) {
    const v = clean(b[k]);
    if (v && v.length > max) falha(`Campo "${k}" muito longo.`);
    d[k] = k === 'observacoes' && v ? String(b[k]).trim() : v;
  }
  const cep = formatCep(b.cep);
  if (cep === undefined) falha('CEP inválido. Informe 8 dígitos.');
  d.cep = cep;
  // Posição: as duas coordenadas juntas, dentro da região de Porto Belo (com folga), ou nenhuma.
  const lat = b.lat === null || b.lat === '' || b.lat === undefined ? null : Number(b.lat);
  const lng = b.lng === null || b.lng === '' || b.lng === undefined ? null : Number(b.lng);
  if ((lat === null) !== (lng === null)) falha('Informe latitude e longitude juntas.');
  if (lat !== null && !(lat > -27.4 && lat < -27.0 && lng > -48.8 && lng < -48.4)) falha('A posição está fora da região de Porto Belo.');
  d.lat = lat;
  d.lng = lng;
  d.posicao_conferida = b.posicao_conferida ? 1 : 0;
  return d;
}

function registrar(app, { exigir, wrap, falha }) {
  const um = (id) => db.prepare('SELECT * FROM equipamentos WHERE id = ?').get(id);

  app.get('/api/equipamentos', (_req, res) => res.json(db.prepare('SELECT * FROM equipamentos ORDER BY nome').all()));

  app.post('/api/equipamentos', exigir('mapa'), wrap((req, res) => {
    const d = validar(req.body || {}, falha);
    const id = tx(() => {
      const r = db.prepare(`INSERT INTO equipamentos (nome, categoria, lat, lng, endereco, bairro, cep, telefone, horario, observacoes, posicao_conferida, fonte)
        VALUES (?,?,?,?,?,?,?,?,?,?,?, 'Cadastro manual')`)
        .run(d.nome, d.categoria, d.lat, d.lng, d.endereco, d.bairro, d.cep, d.telefone, d.horario, d.observacoes, d.posicao_conferida);
      auditoria.criou(req.usuario, 'equipamento', Number(r.lastInsertRowid));
      return Number(r.lastInsertRowid);
    });
    res.status(201).json(um(id));
  }));

  app.put('/api/equipamentos/:id', exigir('mapa'), wrap((req, res) => {
    const id = Number(req.params.id);
    const antes = um(id);
    if (!antes) falha('Estabelecimento não encontrado.', 404);
    const d = validar(req.body || {}, falha);
    tx(() => {
      db.prepare(`UPDATE equipamentos SET nome=?, categoria=?, lat=?, lng=?, endereco=?, bairro=?, cep=?, telefone=?, horario=?, observacoes=?,
        posicao_conferida=?, updated_at=datetime('now','localtime') WHERE id=?`)
        .run(d.nome, d.categoria, d.lat, d.lng, d.endereco, d.bairro, d.cep, d.telefone, d.horario, d.observacoes, d.posicao_conferida, id);
      auditoria.alterou(req.usuario, 'equipamento', antes);
    });
    res.json(um(id));
  }));

  app.delete('/api/equipamentos/:id', exigir('excluir'), wrap((req, res) => {
    const antes = um(Number(req.params.id));
    if (!antes) falha('Estabelecimento não encontrado.', 404);
    tx(() => {
      auditoria.excluiu(req.usuario, 'equipamento', antes);
      db.prepare('DELETE FROM equipamentos WHERE id = ?').run(antes.id);
    });
    res.json({ ok: true });
  }));
}

module.exports = { registrar, cargaInicial, CATEGORIAS, ARQUIVO_INICIAL: path.join(__dirname, '..', 'planilha-inicial', 'equipamentos-osm.json') };
