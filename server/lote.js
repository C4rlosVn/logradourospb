'use strict';
// Importação de PDFs de leis em lote.
// Cada PDF é identificado pelo número/ano no nome do arquivo (ex.: "1323-2004.pdf",
// "Lei 1.323 de 2004.pdf", "lei-ordinaria-n-1308-2004-da-denominacao.pdf") e anexado às ruas
// cuja "lei indicada na planilha" tem o mesmo número/ano. Nada é gravado sem confirmação.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { db, tx, DATA_DIR, UPLOAD_DIR } = require('./db');
const auditoria = require('./auditoria');

const TMP = path.join(DATA_DIR, 'tmp-lote');
fs.mkdirSync(TMP, { recursive: true });
const MAX_ARQUIVOS = 600;
const MAX_PDF = 25 * 1024 * 1024;
const MAX_TOTAL = 2 * 1024 * 1024 * 1024; // 2 GB por envio
const VALIDADE = 60 * 60 * 1000;
const lotes = new Map();

const nomeUtf8 = (n) => Buffer.from(n, 'latin1').toString('utf8').replace(/[\\/\r\n"]/g, '_').slice(0, 200);
const chave = (numero, ano) => `${String(numero).replace(/\D/g, '')}/${ano}`;

/** Extrai número e ano do nome do arquivo. */
function lerNome(nome) {
  const base = nome.replace(/\.pdf$/i, '');
  const m = /(?:^|\D)(\d{1,2}\.?\d{3}|\d{1,4})\s*(?:[-_/ ]|\s*de\s*|\s*-\s*)\s*((?:19|20)\d{2})(?!\d)/i.exec(base);
  if (!m) return null;
  const numero = m[1].replace(/\D/g, '');
  const ano = Number(m[2]);
  if (!numero || ano > new Date().getFullYear()) return null;
  return { numero, ano };
}

function limparLote(token) {
  const l = lotes.get(token);
  if (l) fs.rm(l.dir, { recursive: true, force: true }, () => {});
  lotes.delete(token);
}
setInterval(() => {
  for (const [t, l] of lotes) if (l.expira < Date.now()) limparLote(t);
}, 10 * 60 * 1000).unref();
// Restos de execuções anteriores.
for (const d of fs.readdirSync(TMP)) fs.rm(path.join(TMP, d), { recursive: true, force: true }, () => {});

/** PDF de transcrição gerado pelo Portal (scripts/anexar-transcricoes-leisorg.js), a ser trocado pelo original. */
const ehTranscricao = (l) => / - transcricao\.pdf$/i.test(l.pdf_nome || '') && /PDF: transcri/i.test(l.observacoes || '');

/** Calcula os vínculos de cada arquivo (sem gravar). */
function calcular(arquivos) {
  const logrs = db.prepare('SELECT id, nome, bairro, lei_planilha FROM logradouros').all();
  const porLei = new Map();
  for (const l of logrs) {
    const m = /^\s*(\d[\d.]*)\s*\/\s*(\d{4})\s*$/.exec(l.lei_planilha || '');
    if (!m) continue;
    const k = chave(m[1], m[2]);
    if (!porLei.has(k)) porLei.set(k, []);
    porLei.get(k).push(l);
  }
  // Compara o número sem pontuação ("1.323" = "1323") para não duplicar leis cadastradas à mão.
  const jaTem = db.prepare("SELECT id, pdf_arquivo, pdf_nome, observacoes FROM leis WHERE logradouro_id = ? AND replace(replace(numero, '.', ''), ' ', '') = ? AND ano = ?");
  return arquivos.map((a) => {
    const r = { id: a.id, nome: a.nome, tamanho: a.tamanho, numero: a.numero, ano: a.ano, erro: a.erro || null, ruas: [], substituir: [], jaVinculadas: [] };
    if (r.erro || !r.numero) return r;
    for (const l of porLei.get(chave(r.numero, r.ano)) || []) {
      const item = { id: l.id, nome: l.nome, bairro: l.bairro };
      // Lei já cadastrada só com link ou com a transcrição do Portal: o PDF enviado é anexado a ela.
      const leis = jaTem.all(l.id, r.numero, r.ano);
      const troca = leis.every((x) => !x.pdf_arquivo || ehTranscricao(x)) ? leis[0] : null;
      if (!leis.length) r.ruas.push(item);
      else if (troca) r.substituir.push({ ...item, leiId: troca.id, transcricao: !!troca.pdf_arquivo });
      else r.jaVinculadas.push(item);
    }
    return r;
  });
}

function registrar(app, { exigir, wrap, falha }) {
  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, _f, cb) => {
        if (!req.loteDir) {
          req.loteToken = crypto.randomBytes(16).toString('hex');
          req.loteDir = path.join(TMP, req.loteToken);
          fs.mkdirSync(req.loteDir, { recursive: true });
        }
        cb(null, req.loteDir);
      },
      filename: (_r, _f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + '.pdf'),
    }),
    limits: { fileSize: MAX_PDF, files: MAX_ARQUIVOS },
  });

  app.post(
    '/api/leis-lote/previa',
    exigir('importar'),
    (req, res, next) =>
      Number(req.headers['content-length'] || 0) > MAX_TOTAL
        ? res.status(413).json({ erro: 'O envio passa de 2 GB. Divida os PDFs em lotes menores.' })
        : upload.array('pdfs', MAX_ARQUIVOS)(req, res, (err) => {
        if (!err) return next();
        if (req.loteDir) fs.rm(req.loteDir, { recursive: true, force: true }, () => {});
        if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ erro: 'Um dos PDFs excede 25 MB.' });
        if (err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ erro: `Envie no máximo ${MAX_ARQUIVOS} arquivos por vez.` });
        return res.status(400).json({ erro: 'Falha no envio dos arquivos.' });
      }),
    wrap((req, res) => {
      const files = req.files || [];
      if (!files.length) falha('Selecione os PDFs das leis.');
      const arquivos = files.map((f, i) => {
        const nome = nomeUtf8(f.originalname);
        const a = { id: 'a' + i, nome, tamanho: f.size, caminho: f.path };
        const buf = Buffer.alloc(5);
        const fd = fs.openSync(f.path, 'r');
        fs.readSync(fd, buf, 0, 5, 0);
        fs.closeSync(fd);
        if (buf.toString('latin1') !== '%PDF-') a.erro = 'Não é um PDF válido.';
        else {
          const n = lerNome(nome);
          if (n) Object.assign(a, n);
          else a.erro = 'Número/ano da lei não reconhecido no nome do arquivo.';
        }
        return a;
      });
      lotes.set(req.loteToken, { dir: req.loteDir, arquivos, usuarioId: req.usuario.id, expira: Date.now() + VALIDADE });
      res.json({ token: req.loteToken, arquivos: calcular(arquivos) });
    })
  );

  // Recalcula a prévia com número/ano informados manualmente para alguns arquivos.
  app.post(
    '/api/leis-lote/:token/ajustar',
    exigir('importar'),
    wrap((req, res) => {
      const l = lotes.get(req.params.token);
      if (!l || l.usuarioId !== req.usuario.id) falha('O lote expirou. Envie os PDFs novamente.', 410);
      aplicarAjustes(l, req.body?.ajustes);
      res.json({ token: req.params.token, arquivos: calcular(l.arquivos) });
    })
  );

  app.post(
    '/api/leis-lote/:token/confirmar',
    exigir('importar'),
    wrap((req, res) => {
      const l = lotes.get(req.params.token);
      if (!l || l.usuarioId !== req.usuario.id) falha('O lote expirou. Envie os PDFs novamente.', 410);
      aplicarAjustes(l, req.body?.ajustes);
      const calc = calcular(l.arquivos);
      const hoje = new Date().toLocaleDateString('pt-BR');
      const ins = db.prepare(`INSERT INTO leis (logradouro_id, numero, ano, link, pdf_arquivo, pdf_nome, pdf_tamanho, observacoes)
                              VALUES (?,?,?,?,?,?,?,?)`);
      const trocar = db.prepare(`UPDATE leis SET pdf_arquivo=?, pdf_nome=?, pdf_tamanho=?, observacoes=?, updated_at=datetime('now','localtime') WHERE id=?`);
      const criados = [];
      const antigos = [];
      const feitos = new Set(); // dois arquivos da mesma lei no envio: vale o primeiro
      let vinculos = 0;
      let substituidas = 0;
      const usado = (c) => !c.erro && c.ruas.length + c.substituir.length > 0;
      try {
        tx(() => {
          for (const c of calc) {
            if (!usado(c)) continue;
            const a = l.arquivos.find((x) => x.id === c.id);
            const buf = fs.readFileSync(a.caminho);
            const copiar = () => {
              const nomeArq = crypto.randomBytes(16).toString('hex') + '.pdf';
              criados.push(nomeArq);
              fs.writeFileSync(path.join(UPLOAD_DIR, nomeArq), buf);
              return nomeArq;
            };
            const repetido = (r) => {
              const k = `${r.id}|${chave(c.numero, c.ano)}`;
              if (feitos.has(k)) return true;
              feitos.add(k);
              return false;
            };
            for (const r of c.substituir) {
              if (repetido(r)) continue;
              const lei = db.prepare('SELECT * FROM leis WHERE id = ?').get(r.leiId);
              const nota = `PDF anexado por importação em lote em ${hoje} (arquivo "${c.nome}"). O texto do PDF não foi conferido automaticamente.`;
              const obs = (lei.observacoes || '').split('\n').filter((x) => x && !/^(PDF: transcri|Sem PDF:)/i.test(x));
              trocar.run(copiar(), c.nome, c.tamanho, [...obs, nota].join('\n'), lei.id);
              auditoria.alterou(req.usuario, 'lei', lei, 'Importação de PDFs em lote');
              if (lei.pdf_arquivo) antigos.push(lei.pdf_arquivo);
              substituidas++;
            }
            for (const r of c.ruas) {
              if (repetido(r)) continue;
              const nomeArq = copiar();
              const { lastInsertRowid } = ins.run(r.id, c.numero, c.ano, null, nomeArq, c.nome, c.tamanho,
                `Anexada por importação em lote em ${hoje} (arquivo "${c.nome}"), pelo número/ano da lei indicada na planilha. O texto do PDF não foi conferido automaticamente.`);
              auditoria.criou(req.usuario, 'lei', Number(lastInsertRowid), 'Importação de PDFs em lote');
              vinculos++;
            }
          }
          db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)').run(
            `PDFs de leis em lote (${l.arquivos.length} arquivos)`, req.usuario.usuario, vinculos, substituidas,
            calc.reduce((s, c) => s + c.jaVinculadas.length, 0), calc.filter((c) => !usado(c)).length);
        });
      } catch (e) {
        criados.forEach((f) => fs.rmSync(path.join(UPLOAD_DIR, f), { force: true }));
        throw e;
      }
      // Só depois de gravar: apaga as transcrições substituídas.
      antigos.forEach((f) => fs.rm(path.join(UPLOAD_DIR, f), { force: true }, () => {}));
      limparLote(req.params.token);
      res.json({ vinculos, substituidas, arquivosUsados: calc.filter(usado).length, ignorados: calc.filter((c) => !usado(c)).length });
    })
  );

  app.delete('/api/leis-lote/:token', exigir('importar'), (req, res) => {
    const l = lotes.get(req.params.token);
    if (l && l.usuarioId === req.usuario.id) limparLote(req.params.token);
    res.json({ ok: true });
  });
}

function aplicarAjustes(lote, ajustes) {
  if (!ajustes || typeof ajustes !== 'object') return;
  for (const a of lote.arquivos) {
    const v = ajustes[a.id];
    if (typeof v !== 'string' || a.erro === 'Não é um PDF válido.') continue;
    const m = /^\s*(\d[\d.]{0,6})\s*\/\s*((?:19|20)\d{2})\s*$/.exec(v);
    if (m) {
      a.numero = m[1].replace(/\D/g, '');
      a.ano = Number(m[2]);
      a.erro = null;
    }
  }
}

module.exports = { registrar, lerNome };
