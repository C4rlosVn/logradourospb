'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { db, tx, UPLOAD_DIR } = require('./db');
const auth = require('./auth');
const { ehTranscricao, fold, clean, tipoCanonico, tipoDoNome, formatCep, TIPOS_LISTA } = require('./normalize');
const importer = require('./importer');
const auditoria = require('./auditoria');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  // Envia só a origem (sem o caminho) para outros sites: o OpenStreetMap exige Referer nas imagens do mapa.
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: https://*.tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-src 'self'; object-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );
  next();
});

// Bloqueia requisições de escrita vindas de outras origens.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return res.status(403).json({ erro: 'Origem não permitida.' });
    } catch {
      return res.status(403).json({ erro: 'Origem não permitida.' });
    }
  }
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(auth.carregarUsuario);

// Todo o sistema exige login. Só ficam abertas as rotas necessárias para entrar.
const ROTAS_PUBLICAS = new Set(['/api/sessao', '/api/login', '/api/logout', '/api/configuracao-inicial']);
app.use('/api', (req, res, next) => {
  if (ROTAS_PUBLICAS.has(req.baseUrl + req.path) || req.usuario) return next();
  res.status(401).json({ erro: 'Faça login para acessar o sistema.' });
});
// Senha provisória: antes de qualquer coisa, a pessoa precisa trocá-la.
app.use('/api', (req, res, next) => {
  const rota = req.baseUrl + req.path;
  if (!req.usuario?.trocarSenha || ROTAS_PUBLICAS.has(rota) || rota === '/api/senha') return next();
  res.status(403).json({ erro: 'Troque a senha provisória para continuar.', trocarSenha: true });
});

const wrap = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) {
    next(e);
  }
};
class ErroValidacao extends Error {
  constructor(msg, status = 400, extra) {
    super(msg);
    this.status = status;
    this.extra = extra;
  }
}
const falha = (msg, status, extra) => {
  throw new ErroValidacao(msg, status, extra);
};

/* ------------------------------------------------------------------ */
/* Autenticação                                                        */
/* ------------------------------------------------------------------ */

app.get('/api/sessao', (req, res) => {
  res.json({ usuario: req.usuario || null, precisaConfigurar: auth.totalUsuarios() === 0 });
});

// Primeiro acesso: cria o administrador apenas quando não há nenhum usuário.
app.post(
  '/api/configuracao-inicial',
  auth.limiteLogin,
  wrap((req, res) => {
    if (auth.totalUsuarios() > 0) falha('O sistema já possui usuário cadastrado.', 409);
    const { usuario, nome, senha } = req.body || {};
    let r;
    try {
      r = auth.criarUsuario(String(usuario || '').trim(), nome, senha);
    } catch (e) {
      falha(e.message);
    }
    auth.abrirSessao(res, Number(r.lastInsertRowid), req);
    res.json({ ok: true });
  })
);

app.post(
  '/api/login',
  auth.limiteLogin,
  wrap((req, res) => {
    const { usuario, senha } = req.body || {};
    const u = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(String(usuario || '').trim());
    if (!u || !auth.confereSenha(String(senha || ''), u.senha_hash)) falha('Usuário ou senha incorretos.', 401);
    if (!u.ativo) falha('Este usuário está desativado. Fale com o administrador.', 403);
    req.limparTentativas();
    auth.abrirSessao(res, u.id, req);
    res.json({ usuario: { id: u.id, usuario: u.usuario, nome: u.nome } });
  })
);

app.post('/api/logout', (req, res) => {
  auth.encerrarSessao(req, res);
  res.json({ ok: true });
});

app.post(
  '/api/senha',
  auth.exigirLogin,
  auth.limiteSenha,
  wrap((req, res) => {
    const { atual, nova } = req.body || {};
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.usuario.id);
    if (!auth.confereSenha(String(atual || ''), u.senha_hash)) falha('Senha atual incorreta.');
    const erro = auth.validaSenha(nova);
    if (erro) falha(erro);
    if (u.trocar_senha && auth.confereSenha(nova, u.senha_hash)) falha('Escolha uma senha diferente da provisória.');
    const hash = auth.hashSenha(nova);
    tx(() => {
      db.prepare('UPDATE usuarios SET senha_hash = ?, trocar_senha = 0 WHERE id = ?').run(hash, u.id);
      auditoria.usuario(req.usuario, 'alterou', u, { senha: { de: null, para: null } });
    });
    auth.encerrarOutrasSessoes(req);
    req.limparTentativas();
    res.json({ ok: true });
  })
);

/* ------------------------------------------------------------------ */
/* Logradouros                                                         */
/* ------------------------------------------------------------------ */

function leiPublica(l) {
  return {
    id: l.id,
    numero: l.numero,
    ano: l.ano,
    link: l.link,
    tem_pdf: !!l.pdf_arquivo,
    transcricao: ehTranscricao(l),
    pdf_nome: l.pdf_nome,
    pdf_tamanho: l.pdf_tamanho,
    observacoes: l.observacoes,
    updated_at: l.updated_at,
  };
}

function listarLogradouros(id) {
  const where = id ? 'WHERE id = ?' : '';
  const rows = db.prepare(`SELECT * FROM logradouros ${where}`).all(...(id ? [id] : []));
  const leis = db.prepare(`SELECT * FROM leis ${id ? 'WHERE logradouro_id = ?' : ''} ORDER BY ano, numero`).all(...(id ? [id] : []));
  const porLogr = new Map();
  for (const l of leis) {
    if (!porLogr.has(l.logradouro_id)) porLogr.set(l.logradouro_id, []);
    porLogr.get(l.logradouro_id).push(leiPublica(l));
  }
  return rows.map((r) => ({ ...r, leis: porLogr.get(r.id) || [] }));
}

app.get('/api/tipos', (_req, res) => res.json(TIPOS_LISTA));

app.get('/api/logradouros', (_req, res) => {
  res.json(listarLogradouros());
});

app.get(
  '/api/logradouros/:id',
  wrap((req, res) => {
    const [r] = listarLogradouros(Number(req.params.id));
    if (!r) falha('Logradouro não encontrado.', 404);
    res.json(r);
  })
);

function validarLogradouro(body) {
  const b = body || {};
  const nome = clean(b.nome);
  if (!nome) falha('Informe o nome do logradouro.');
  if (nome.length > 200) falha('Nome muito longo (máximo 200 caracteres).');
  let tipo = clean(b.tipo) ? tipoCanonico(b.tipo) : tipoDoNome(nome);
  if (!tipo) falha('Tipo de logradouro inválido.');
  const bairro = clean(b.bairro);
  if (bairro && bairro.length > 100) falha('Bairro muito longo (máximo 100 caracteres).');
  const cep = formatCep(b.cep);
  if (cep === undefined) falha('CEP inválido. Informe 8 dígitos (ex.: 88210-000).');
  const obs = clean(b.observacoes) ? String(b.observacoes).trim() : null;
  if (obs && obs.length > 2000) falha('Observações muito longas (máximo 2000 caracteres).');
  const curto = (v, n, rot) => {
    const s = clean(v);
    if (s && s.length > n) falha(`${rot} muito longo.`);
    return s;
  };
  return {
    nome,
    tipo,
    bairro,
    cep,
    observacoes: obs,
    codigo: curto(b.codigo, 30, 'Código'),
    lei_planilha: curto(b.lei_planilha, 100, 'Lei de referência'),
    metragem: curto(b.metragem, 50, 'Metragem'),
    inscricao: curto(b.inscricao, 50, 'Inscrição'),
  };
}

function checarDuplicidade(d, ignorarId, confirmado) {
  if (confirmado) return;
  const iguais = db
    .prepare('SELECT id, nome, bairro, cep FROM logradouros WHERE id != ?')
    .all(ignorarId || 0)
    .filter((e) => fold(e.nome) === fold(d.nome) && fold(e.bairro) === fold(d.bairro) && (e.cep || '') === (d.cep || ''));
  if (iguais.length) {
    falha('Já existe um logradouro com o mesmo nome, bairro e CEP.', 409, { duplicidade: iguais });
  }
}

app.post(
  '/api/logradouros',
  auth.exigir('logradouros'),
  wrap((req, res) => {
    const d = validarLogradouro(req.body);
    checarDuplicidade(d, null, req.body.confirmarDuplicidade === true);
    const id = tx(() => {
      const r = db
        .prepare(
          `INSERT INTO logradouros (codigo, tipo, nome, bairro, cep, lei_planilha, metragem, inscricao, observacoes)
           VALUES (?,?,?,?,?,?,?,?,?)`
        )
        .run(d.codigo, d.tipo, d.nome, d.bairro, d.cep, d.lei_planilha, d.metragem, d.inscricao, d.observacoes);
      auditoria.criou(req.usuario, 'logradouro', Number(r.lastInsertRowid));
      return Number(r.lastInsertRowid);
    });
    res.status(201).json(listarLogradouros(id)[0]);
  })
);

app.put(
  '/api/logradouros/:id',
  auth.exigir('logradouros'),
  wrap((req, res) => {
    const id = Number(req.params.id);
    const antes = auditoria.linha('logradouro', id);
    if (!antes) falha('Logradouro não encontrado.', 404);
    const d = validarLogradouro(req.body);
    checarDuplicidade(d, id, req.body.confirmarDuplicidade === true);
    tx(() => {
      db.prepare(
        `UPDATE logradouros SET codigo=?, tipo=?, nome=?, bairro=?, cep=?, lei_planilha=?, metragem=?, inscricao=?, observacoes=?,
         updated_at = datetime('now','localtime') WHERE id = ?`
      ).run(d.codigo, d.tipo, d.nome, d.bairro, d.cep, d.lei_planilha, d.metragem, d.inscricao, d.observacoes, id);
      auditoria.alterou(req.usuario, 'logradouro', antes);
    });
    res.json(listarLogradouros(id)[0]);
  })
);

app.delete(
  '/api/logradouros/:id',
  auth.exigir('excluir'),
  wrap((req, res) => {
    const id = Number(req.params.id);
    const antes = auditoria.linha('logradouro', id);
    if (!antes) falha('Logradouro não encontrado.', 404);
    const leis = db.prepare('SELECT * FROM leis WHERE logradouro_id = ?').all(id);
    tx(() => {
      for (const lei of leis) auditoria.excluiu(req.usuario, 'lei', lei, 'Exclusão do logradouro');
      auditoria.excluiu(req.usuario, 'logradouro', antes);
      db.prepare('DELETE FROM logradouros WHERE id = ?').run(id);
    });
    leis.forEach((l) => removerArquivo(l.pdf_arquivo));
    res.json({ ok: true });
  })
);

// Edição em massa: define bairro e/ou CEP de vários logradouros de uma vez.
app.post(
  '/api/logradouros/em-massa',
  auth.exigir('logradouros'),
  wrap((req, res) => {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
    if (!ids.length) falha('Selecione ao menos um logradouro.');
    if (ids.length > 2000) falha('Selecione no máximo 2000 logradouros por vez.');
    const campos = {};
    if (clean(b.bairro)) {
      const bairro = clean(b.bairro);
      if (bairro.length > 100) falha('Bairro muito longo (máximo 100 caracteres).');
      campos.bairro = bairro;
    }
    if (clean(b.cep)) {
      const cep = formatCep(b.cep);
      if (!cep) falha('CEP inválido. Informe 8 dígitos (ex.: 88210-000).');
      campos.cep = cep;
    }
    if (!Object.keys(campos).length) falha('Informe o bairro e/ou o CEP a aplicar.');
    const sets = Object.keys(campos).map((c) => `${c} = ?`).join(', ');
    const upd = db.prepare(`UPDATE logradouros SET ${sets}, updated_at = datetime('now','localtime') WHERE id = ?`);
    let n = 0;
    tx(() => {
      for (const id of ids) {
        const antes = auditoria.linha('logradouro', id);
        if (!antes) continue;
        n += Number(upd.run(...Object.values(campos), id).changes);
        auditoria.alterou(req.usuario, 'logradouro', antes, 'Edição em massa');
      }
      const desc = Object.entries(campos).map(([k, v]) => `${k === 'cep' ? 'CEP' : 'bairro'} = ${v}`).join(', ');
      db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)')
        .run(`Edição em massa: ${desc}`, req.usuario.usuario, 0, n, 0, ids.length - n);
    });
    res.json({ atualizados: n });
  })
);

// Exportação da lista (filtrada na tela) em Excel ou CSV.
app.post(
  '/api/exportar',
  auth.exigir('exportar'),
  wrap((req, res) => {
    const b = req.body || {};
    const formato = b.formato === 'csv' ? 'csv' : 'xlsx';
    const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    if (!ids.length) falha('Nenhum logradouro para exportar.');
    if (ids.length > 10000) falha('Lista muito grande para exportar.');
    const porId = new Map(listarLogradouros().map((l) => [l.id, l]));
    const linhas = ids.map((id) => porId.get(id)).filter(Boolean).map((l) => ({
      Logradouro: l.nome,
      Tipo: l.tipo,
      Bairro: l.bairro || 'Não informado',
      CEP: l.cep || 'Não informado',
      'Situação da lei': l.leis.length ? 'Lei cadastrada' : 'Lei pendente',
      'Leis cadastradas': l.leis.map((x) => `${x.numero}/${x.ano}`).join('; '),
      'Links das leis': l.leis.map((x) => x.link).filter(Boolean).join('; '),
      'Lei indicada na planilha': l.lei_planilha || '',
      Código: l.codigo || '',
      Metragem: l.metragem || '',
      Inscrição: l.inscricao || '',
      Observações: l.observacoes || '',
    }));
    const hoje = new Date().toISOString().slice(0, 10);
    const nome = `logradouros-porto-belo-${hoje}.${formato}`;
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    if (formato === 'csv') {
      const cab = Object.keys(linhas[0] || { Logradouro: '' });
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [cab.map(q).join(';'), ...linhas.map((r) => cab.map((c) => q(r[c])).join(';'))].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      return res.send('﻿' + csv);
    }
    const XLSX = require('xlsx');
    const ws = XLSX.utils.json_to_sheet(linhas);
    ws['!cols'] = [40, 10, 20, 11, 15, 20, 40, 18, 10, 12, 16, 60].map((w) => ({ wch: w }));
    ws['!autofilter'] = { ref: ws['!ref'] };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Logradouros');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  })
);

/* ------------------------------------------------------------------ */
/* Leis municipais (cadastro manual)                                   */
/* ------------------------------------------------------------------ */

const MAX_PDF = 25 * 1024 * 1024;
const uploadPdf = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, _file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + '.pdf'),
  }),
  limits: { fileSize: MAX_PDF, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.pdf$/i.test(file.originalname) || file.mimetype === 'application/pdf';
    cb(ok ? null : new ErroValidacao('Envie apenas arquivos PDF.'), ok);
  },
});

function caminhoSeguro(nome) {
  if (!/^[a-f0-9]{32}\.pdf$/.test(nome || '')) return null;
  return path.join(UPLOAD_DIR, nome);
}
function removerArquivo(nome) {
  const p = caminhoSeguro(nome);
  if (p) fs.rm(p, { force: true }, () => {});
}
function arquivoEhPdf(p) {
  const fd = fs.openSync(p, 'r');
  const buf = Buffer.alloc(5);
  fs.readSync(fd, buf, 0, 5, 0);
  fs.closeSync(fd);
  return buf.toString('latin1') === '%PDF-';
}

function validarLei(body, temPdfFinal) {
  const b = body || {};
  const numero = clean(b.numero);
  if (!numero) falha('Informe o número da lei.');
  if (numero.length > 30 || !/\d/.test(numero)) falha('Número da lei inválido.');
  const ano = Number(clean(b.ano));
  const anoAtual = new Date().getFullYear();
  if (!Number.isInteger(ano) || ano < 1800 || ano > anoAtual) falha(`Ano da lei inválido (entre 1800 e ${anoAtual}).`);
  let link = clean(b.link);
  if (link) {
    let u;
    try {
      u = new URL(link);
    } catch {
      falha('Link inválido. Informe um endereço completo, iniciando com http:// ou https://.');
    }
    if (!['http:', 'https:'].includes(u.protocol)) falha('O link deve iniciar com http:// ou https://.');
    if (link.length > 1000) falha('Link muito longo.');
  }
  const obs = clean(b.observacoes) ? String(b.observacoes).trim() : null;
  if (obs && obs.length > 2000) falha('Observações muito longas (máximo 2000 caracteres).');
  if (!temPdfFinal && !link) falha('Anexe o PDF da lei, informe o link externo ou ambos.');
  return { numero, ano, link, observacoes: obs };
}

// Mesma lei (número sem pontuação e ano) já cadastrada neste logradouro: só grava se a pessoa confirmar.
function checarLeiRepetida(d, logradouroId, ignorarId, confirmado) {
  if (confirmado === '1') return;
  const so = (n) => String(n).replace(/\D/g, '').replace(/^0+/, '');
  const igual = db.prepare('SELECT id, numero FROM leis WHERE logradouro_id = ? AND ano = ? AND id <> ?').all(logradouroId, d.ano, ignorarId || 0).find((x) => so(x.numero) === so(d.numero));
  if (igual) falha(`A Lei ${igual.numero}/${d.ano} já está cadastrada neste logradouro.`, 409, { repetida: true });
}

// Executa o upload e garante que o arquivo enviado é realmente um PDF.
function receberPdf(req, res) {
  return new Promise((resolve, reject) => {
    uploadPdf.single('pdf')(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') return reject(new ErroValidacao('O PDF excede o limite de 25 MB.'));
        return reject(err instanceof ErroValidacao ? err : new ErroValidacao('Falha no envio do arquivo.'));
      }
      if (req.file && !arquivoEhPdf(req.file.path)) {
        removerArquivo(req.file.filename);
        return reject(new ErroValidacao('O arquivo enviado não é um PDF válido.'));
      }
      resolve();
    });
  });
}

app.post(
  '/api/logradouros/:id/leis',
  auth.exigir('leis'),
  wrap(async (req, res) => {
    await receberPdf(req, res);
    try {
      const id = Number(req.params.id);
      if (!db.prepare('SELECT id FROM logradouros WHERE id = ?').get(id)) falha('Logradouro não encontrado.', 404);
      const d = validarLei(req.body, !!req.file);
      checarLeiRepetida(d, id, null, req.body.confirmar_repetida);
      const leiId = tx(() => {
        const r = db
          .prepare(
            `INSERT INTO leis (logradouro_id, numero, ano, link, pdf_arquivo, pdf_nome, pdf_tamanho, observacoes)
             VALUES (?,?,?,?,?,?,?,?)`
          )
          .run(id, d.numero, d.ano, d.link, req.file?.filename || null, req.file ? nomeOriginal(req.file) : null, req.file?.size || null, d.observacoes);
        auditoria.criou(req.usuario, 'lei', Number(r.lastInsertRowid));
        return Number(r.lastInsertRowid);
      });
      res.status(201).json(leiPublica(db.prepare('SELECT * FROM leis WHERE id = ?').get(leiId)));
    } catch (e) {
      if (req.file) removerArquivo(req.file.filename);
      throw e;
    }
  })
);

function nomeOriginal(file) {
  // multer entrega o nome em latin1; converte para UTF-8.
  const n = Buffer.from(file.originalname, 'latin1').toString('utf8');
  return n.replace(/[\\/\r\n"]/g, '_').slice(0, 200);
}

app.put(
  '/api/leis/:id',
  auth.exigir('leis'),
  wrap(async (req, res) => {
    await receberPdf(req, res);
    try {
      const lei = db.prepare('SELECT * FROM leis WHERE id = ?').get(Number(req.params.id));
      if (!lei) falha('Lei não encontrada.', 404);
      const removerPdf = req.body.remover_pdf === '1' || req.body.remover_pdf === 'true';
      const temPdfFinal = !!req.file || (!!lei.pdf_arquivo && !removerPdf);
      const d = validarLei(req.body, temPdfFinal);
      checarLeiRepetida(d, lei.logradouro_id, lei.id, req.body.confirmar_repetida);
      // Trocou ou removeu a transcrição: a observação deixa de dizer que o PDF é uma.
      if ((req.file || removerPdf) && ehTranscricao(lei) && d.observacoes) d.observacoes = d.observacoes.split(/\r?\n/).filter((x) => !/^PDF: transcri/i.test(x)).join('\n') || null;
      let pdf = { arquivo: lei.pdf_arquivo, nome: lei.pdf_nome, tamanho: lei.pdf_tamanho };
      if (req.file) pdf = { arquivo: req.file.filename, nome: nomeOriginal(req.file), tamanho: req.file.size };
      else if (removerPdf) pdf = { arquivo: null, nome: null, tamanho: null };
      tx(() => {
        db.prepare(
          `UPDATE leis SET numero=?, ano=?, link=?, observacoes=?, pdf_arquivo=?, pdf_nome=?, pdf_tamanho=?,
           updated_at = datetime('now','localtime') WHERE id = ?`
        ).run(d.numero, d.ano, d.link, d.observacoes, pdf.arquivo, pdf.nome, pdf.tamanho, lei.id);
        auditoria.alterou(req.usuario, 'lei', lei);
      });
      // Substituição ou remoção: apaga o arquivo antigo somente após gravar.
      if (lei.pdf_arquivo && lei.pdf_arquivo !== pdf.arquivo) removerArquivo(lei.pdf_arquivo);
      res.json(leiPublica(db.prepare('SELECT * FROM leis WHERE id = ?').get(lei.id)));
    } catch (e) {
      if (req.file) removerArquivo(req.file.filename);
      throw e;
    }
  })
);

// Conferência: tira a marca "ATENÇÃO — conferir" e registra quem conferiu.
app.post(
  '/api/leis/:id/conferir',
  auth.exigir('leis'),
  wrap((req, res) => {
    const lei = db.prepare('SELECT * FROM leis WHERE id = ?').get(Number(req.params.id));
    if (!lei) falha('Lei não encontrada.', 404);
    const marca = /ATEN[ÇC][ÃA]O\s*[—-]\s*conferir/gi;
    if (!marca.test(lei.observacoes || '')) falha('Esta lei já foi conferida.', 409);
    const obs = lei.observacoes.replace(marca, `Conferida em ${new Date().toLocaleDateString('pt-BR')} por ${req.usuario.nome}. Motivo da conferência`);
    tx(() => {
      db.prepare("UPDATE leis SET observacoes = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(obs, lei.id);
      auditoria.alterou(req.usuario, 'lei', lei, 'Conferência');
    });
    res.json(leiPublica(db.prepare('SELECT * FROM leis WHERE id = ?').get(lei.id)));
  })
);

app.delete(
  '/api/leis/:id',
  auth.exigir('excluir'),
  wrap((req, res) => {
    const lei = db.prepare('SELECT * FROM leis WHERE id = ?').get(Number(req.params.id));
    if (!lei) falha('Lei não encontrada.', 404);
    tx(() => {
      auditoria.excluiu(req.usuario, 'lei', lei);
      db.prepare('DELETE FROM leis WHERE id = ?').run(lei.id);
    });
    if (lei.pdf_arquivo) removerArquivo(lei.pdf_arquivo);
    res.json({ ok: true });
  })
);

app.get(
  '/api/leis/:id/pdf',
  wrap((req, res) => {
    const lei = db.prepare('SELECT * FROM leis WHERE id = ?').get(Number(req.params.id));
    const p = lei && caminhoSeguro(lei.pdf_arquivo);
    if (!p || !fs.existsSync(p)) falha('PDF não encontrado.', 404);
    const nome = lei.pdf_nome || `lei-${lei.numero}-${lei.ano}.pdf`;
    const disp = req.query.download ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${disp}; filename="${nome.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nome)}`
    );
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'self'");
    fs.createReadStream(p).pipe(res);
  })
);

// Atualizações do sistema (aba e pop-up): lidas do arquivo a cada pedido, sem precisar reiniciar.
app.get(
  '/api/atualizacoes',
  auth.exigirLogin,
  wrap((_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(JSON.parse(fs.readFileSync(path.join(__dirname, 'atualizacoes.json'), 'utf8')));
  })
);

// Histórico: registro de auditoria (ver server/auditoria.js).
auditoria.registrar(app, { exigirAdmin: auth.exigirAdmin, wrap, falha });

// Usuários e permissões: só o administrador (ver server/usuarios.js).
require('./usuarios').registrar(app, { wrap, falha });

// Imóveis da Prefeitura (ver server/imoveis.js).
require('./imoveis').registrar(app, { exigir: auth.exigir, wrap, falha });

// Mapa Municipal: equipamentos públicos (ver server/equipamentos.js).
require('./equipamentos').registrar(app, { exigir: auth.exigir, wrap, falha });

// Importação de PDFs de leis em lote (ver server/lote.js).
require('./lote').registrar(app, { exigir: auth.exigir, wrap, falha });

/* ------------------------------------------------------------------ */
/* Importação de planilhas                                             */
/* ------------------------------------------------------------------ */

const uploadPlanilha = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const previas = new Map();

app.post(
  '/api/importacao/previa',
  auth.exigir('importar'),
  uploadPlanilha.single('arquivo'),
  wrap((req, res) => {
    if (!req.file) falha('Selecione uma planilha (.xlsx, .xls ou .csv).');
    let lida;
    try {
      lida = importer.lerPlanilha(req.file.buffer, req.file.originalname);
    } catch (e) {
      falha(e.message);
    }
    if (!lida.linhas.length) falha('A planilha não possui linhas com nome de logradouro.');
    const previa = importer.gerarPrevia(lida.linhas);
    const token = crypto.randomBytes(16).toString('hex');
    for (const [k, v] of previas) if (v.expira < Date.now()) previas.delete(k);
    previas.set(token, { previa, usuarioId: req.usuario.id, arquivo: nomeOriginal(req.file), expira: Date.now() + 30 * 60 * 1000 });
    res.json({ token, arquivo: nomeOriginal(req.file), aba: lida.aba, colunas: lida.colunas, ...previa });
  })
);

app.post(
  '/api/importacao/:token/confirmar',
  auth.exigir('importar'),
  wrap((req, res) => {
    const p = previas.get(req.params.token);
    if (!p || p.expira < Date.now() || p.usuarioId !== req.usuario.id) falha('A prévia expirou. Envie a planilha novamente.', 410);
    previas.delete(req.params.token);
    const r = importer.aplicarPrevia(p.previa, req.body?.incluirDuplicidades, { arquivo: p.arquivo, usuario: req.usuario.usuario, quem: req.usuario });
    res.json(r);
  })
);

app.get('/api/importacao/historico', auth.exigir('importar'), (_req, res) => {
  res.json(db.prepare('SELECT * FROM importacoes ORDER BY id DESC LIMIT 20').all());
});

/* ------------------------------------------------------------------ */
/* Arquivos estáticos e erros                                          */
/* ------------------------------------------------------------------ */

app.use('/vendor/leaflet', express.static(path.join(path.dirname(require.resolve('leaflet')), '')));
app.get('/vendor/chart.umd.js', (_req, res) => res.sendFile(path.join(path.dirname(require.resolve('chart.js')), 'chart.umd.js')));
// Arquivos da interface: o navegador sempre confere se há versão nova (evita usar JS/CSS antigos após atualizações).
app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.use('/api', (_req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

app.use((err, _req, res, _next) => {
  if (err instanceof ErroValidacao) return res.status(err.status).json({ erro: err.message, ...(err.extra || {}) });
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ erro: 'Arquivo excede o tamanho permitido.' });
  // Corpo da requisição inválido ou grande demais (express.json): erro de quem enviou, não do servidor.
  if (err && err.type === 'entity.too.large') return res.status(413).json({ erro: 'Os dados enviados excedem o tamanho permitido.' });
  if (err && err.status >= 400 && err.status < 500) return res.status(err.status).json({ erro: 'Requisição inválida.' });
  console.error(err);
  res.status(500).json({ erro: 'Erro interno. Tente novamente.' });
});

module.exports = app;
