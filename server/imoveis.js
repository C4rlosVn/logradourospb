'use strict';
// Imóveis da Prefeitura: matrículas do patrimônio municipal no mapa.
const fs = require('node:fs');
const path = require('node:path');
const { db, tx } = require('./db');
const auditoria = require('./auditoria');
const { clean } = require('./normalize');
const { lerVertices, dentroDePortoBelo } = require('./utm');

const ARQUIVO_INICIAL = path.join(__dirname, '..', 'planilha-inicial', 'imoveis-matriculas.json');

/** Carga inicial: acrescenta só matrículas novas (matrícula é única; nada já cadastrado é alterado). */
function cargaInicial(arquivo = ARQUIVO_INICIAL) {
  if (!fs.existsSync(arquivo)) return 0;
  const { imoveis } = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const ins = db.prepare(`INSERT OR IGNORE INTO imoveis (matricula, referencia, documento, metodo, lat, lng, coordenada_registrada, via_osm, obs_relatorio)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  // Quem ainda está sem localização (nunca posicionado à mão) recebe a posição nova do arquivo, se houver.
  const loc = db.prepare(`UPDATE imoveis SET metodo=?, lat=?, lng=?, via_osm=?, updated_at=datetime('now','localtime')
    WHERE matricula=? AND metodo='sem_localizacao' AND lat IS NULL`);
  let n = 0;
  db.exec('BEGIN');
  for (const i of imoveis) {
    n += Number(ins.run(i.matricula, i.referencia, i.documento, i.metodo, i.lat, i.lng, i.coordenada_registrada || null, i.via_osm || null, i.obs_relatorio || null).changes);
    if (i.lat != null) n += Number(loc.run(i.metodo, i.lat, i.lng, i.via_osm || null, i.matricula).changes);
  }
  db.exec('COMMIT');
  return n;
}

const publico = (r) => ({ ...r, perimetro: r.perimetro ? JSON.parse(r.perimetro) : null });

function registrar(app, { exigir, wrap, falha }) {
  app.get('/api/imoveis', (_req, res) => res.json(db.prepare('SELECT * FROM imoveis ORDER BY matricula').all().map(publico)));

  app.put('/api/imoveis/:id', exigir('imoveis'), wrap((req, res) => {
    const id = Number(req.params.id);
    const atual = db.prepare('SELECT * FROM imoveis WHERE id = ?').get(id);
    if (!atual) falha('Imóvel não encontrado.', 404);
    const b = req.body || {};
    const inscricao = clean(b.inscricao);
    if (inscricao && inscricao.length > 60) falha('Inscrição imobiliária muito longa.');
    const observacoes = clean(b.observacoes) ? String(b.observacoes).trim().slice(0, 2000) : null;

    let { lat, lng, posicao_ajustada: ajustada, perimetro, metodo } = atual;
    if (b.lat !== undefined && b.lng !== undefined) {
      const p = { lat: Number(b.lat), lng: Number(b.lng) };
      if (!dentroDePortoBelo(p)) falha('A posição está fora de Porto Belo.');
      if (p.lat !== lat || p.lng !== lng) ajustada = 1;
      if (metodo === 'sem_localizacao' || metodo === 'bairro') metodo = 'manual'; // posicionado à mão no mapa
      ({ lat, lng } = p);
    }
    // Perímetro informado como vértices UTM (SIRGAS 2000, fuso 22S), um par por linha.
    if (b.vertices !== undefined) {
      if (!clean(b.vertices)) perimetro = null;
      else {
        const r = lerVertices(b.vertices);
        if (r.erro) falha(r.erro);
        if (r.pontos.length < 3) falha('Informe pelo menos 3 vértices para formar o perímetro.');
        perimetro = JSON.stringify(r.pontos);
      }
    }
    tx(() => {
      db.prepare(`UPDATE imoveis SET inscricao=?, observacoes=?, lat=?, lng=?, posicao_ajustada=?, perimetro=?, metodo=?, updated_at=datetime('now','localtime') WHERE id=?`)
        .run(inscricao, observacoes, lat, lng, ajustada, perimetro, metodo, id);
      auditoria.alterou(req.usuario, 'imovel', atual);
    });
    res.json(publico(db.prepare('SELECT * FROM imoveis WHERE id = ?').get(id)));
  }));
}

module.exports = { registrar, cargaInicial };
