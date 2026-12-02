'use strict';
// Gera PDFs de TRANSCRIÇÃO (não são o documento original) com o texto já salvo em pesquisa-leis/coleta.jsonl
// e os anexa às leis importadas do leis.org que ainda não têm PDF. Não acessa a internet.
// Uso: node scripts/anexar-transcricoes-leisorg.js <pasta dos PDFs>            -> só gera os PDFs e mostra a prévia
//      node scripts/anexar-transcricoes-leisorg.js <pasta dos PDFs> --gravar   -> anexa (faça um backup antes)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const GRAVAR = process.argv.includes('--gravar');
const PASTA = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!PASTA) {
  console.error('Informe a pasta onde gerar os PDFs.');
  process.exit(1);
}
const RAIZ = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(RAIZ, 'dados');
const UPLOAD_DIR = path.join(DATA_DIR, 'pdfs');
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SEM_PDF = 'Sem PDF: o leis.org traz o texto, não o documento original.';
const COM_PDF = 'PDF: transcrição gerada pelo Portal a partir do texto do leis.org; não é o documento original.';
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const coleta = new Map(
  fs.readFileSync(path.join(RAIZ, 'pesquisa-leis', 'coleta.jsonl'), 'utf8').split('\n').filter((l) => l.trim())
    .map((l) => JSON.parse(l)).map((r) => [`${r.numero}/${r.ano}`, r])
);

function pagina(r) {
  const ini = r.texto.search(/^LEI\b/m);
  const fim = r.texto.indexOf('Nota: Este texto');
  if (ini < 0 || fim <= ini) throw new Error(`Lei ${r.numero}/${r.ano}: texto incompleto`);
  const [cab, ...resto] = r.texto.slice(ini, fim).split('\n').map((p) => p.trim()).filter(Boolean);
  const data = r.consulta.slice(0, 10).split('-').reverse().join('/');
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Lei ${r.numero}/${r.ano} - transcrição</title>
<style>@page{size:A4;margin:25mm 22mm}body{font:12pt/1.5 Arial}h1{font-size:14pt;text-align:center}.aviso{border:1px solid #777;padding:8px 12px;font-size:9.5pt;margin-bottom:24px;overflow-wrap:anywhere}p{text-align:justify}</style>
<div class="aviso"><b>TRANSCRIÇÃO, NÃO É O DOCUMENTO ORIGINAL.</b> PDF gerado pelo Portal de Logradouros a partir do texto publicado no leis.org, consultado em ${data}. Não substitui o original publicado.<br>${esc(r.url)}</div>
<h1>${esc(cab)}</h1>${resto.map((p) => `<p>${esc(p)}</p>`).join('')}</html>`;
}

const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
const leis = db.prepare("SELECT * FROM leis WHERE pdf_arquivo IS NULL AND observacoes LIKE 'Fonte: leis.org%' AND link LIKE 'https://leis.org/%'").all();
fs.mkdirSync(PASTA, { recursive: true });
const pdfs = new Map();
for (const l of leis) {
  const k = `${l.numero}/${l.ano}`;
  if (pdfs.has(k)) continue;
  const r = coleta.get(k);
  if (!r || r.url !== l.link) throw new Error(`Lei ${k}: link do sistema não bate com a coleta`);
  const nome = `Lei ${l.numero}-${l.ano} - transcricao.pdf`;
  const destino = path.resolve(PASTA, nome);
  if (!fs.existsSync(destino)) {
    const htmlArq = path.resolve(PASTA, `${l.numero}-${l.ano}.html`);
    fs.writeFileSync(htmlArq, pagina(r));
    execFileSync(CHROME, ['--headless', '--disable-gpu', `--user-data-dir=${path.resolve(PASTA, 'perfil')}`, '--no-pdf-header-footer',
      `--print-to-pdf=${destino}`, pathToFileURL(htmlArq).href], { stdio: 'ignore', timeout: 60000 });
  }
  const buf = fs.readFileSync(destino);
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-' || !buf.subarray(-32).toString('latin1').includes('%%EOF')) throw new Error('PDF inválido: ' + destino);
  pdfs.set(k, { nome, buf });
}
console.log(`${leis.length} leis sem PDF; ${pdfs.size} PDFs de transcrição prontos.`);
if (!GRAVAR) {
  console.log('Prévia apenas: nada foi anexado.');
  process.exit(0);
}

const upd = db.prepare(`UPDATE leis SET pdf_arquivo=?, pdf_nome=?, pdf_tamanho=?, observacoes=?, updated_at=datetime('now','localtime')
                        WHERE id=? AND pdf_arquivo IS NULL`);
const copiados = [];
db.exec('BEGIN IMMEDIATE');
try {
  for (const l of leis) {
    const { nome, buf } = pdfs.get(`${l.numero}/${l.ano}`);
    const arq = crypto.randomBytes(16).toString('hex') + '.pdf';
    copiados.push(arq);
    fs.writeFileSync(path.join(UPLOAD_DIR, arq), buf);
    const obs = l.observacoes.includes(SEM_PDF) ? l.observacoes.replace(SEM_PDF, COM_PDF) : `${l.observacoes}\n${COM_PDF}`;
    if (upd.run(arq, nome, buf.length, obs, l.id).changes !== 1) throw new Error(`Lei id ${l.id} mudou durante a gravação`);
  }
  db.exec('COMMIT');
} catch (e) {
  db.exec('ROLLBACK');
  copiados.forEach((f) => fs.rmSync(path.join(UPLOAD_DIR, f), { force: true }));
  throw e;
}
console.log(`Anexados: ${copiados.length} PDFs.`);
