'use strict';
// Anexa às ruas as leis do acervo do levantamento anterior (PDF + link da publicação),
// conforme a análise (analise-leis/analise.json) e o parecer do agente (parecer-agente.json).
// Idempotente: não duplica uma lei já vinculada ao mesmo logradouro.
// Uso: node scripts/anexar-leis.js <pasta sistema_logradouros> [--gravar]
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ORIGEM = process.argv[2];
const GRAVAR = process.argv.includes('--gravar');
const RAIZ = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(RAIZ, 'dados');
const UPLOAD_DIR = path.join(DATA_DIR, 'pdfs');
const analise = JSON.parse(fs.readFileSync(path.join(RAIZ, 'analise-leis', 'analise.json'), 'utf8'));
const arqParecer = path.join(RAIZ, 'analise-leis', 'parecer-agente.json');
const parecer = new Map(fs.existsSync(arqParecer) ? JSON.parse(fs.readFileSync(arqParecer, 'utf8')).map((p) => [p.id, p]) : []);

const acervo = new DatabaseSync(path.join(ORIGEM, 'dados', 'logradouros.db'), { readOnly: true });
const leiAcervo = (chave) => {
  const [n, a] = String(chave).split('/');
  return acervo.prepare('SELECT * FROM lei WHERE numero = ? AND ano = ?').get(n.replace(/\D/g, ''), Number(a));
};
const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));

const DATA_ANALISE = '01/12/2026';
function notaFonte(lei) {
  const partes = [`Fonte: ${lei.fonte || 'DOM/SC'}${lei.data_consulta ? ', consulta em ' + lei.data_consulta.split('-').reverse().join('/') : ''}.`];
  if (lei.ementa) partes.push(`Ementa: ${lei.ementa}.`);
  if (lei.pdf_origem) partes.push(`Documento: ${lei.pdf_origem}.`);
  return partes.join(' ');
}

const plano = [];
for (const r of analise) {
  const p = parecer.get(r.id);
  let chave = null;
  let nota = '';
  if (r.situacao === 'confirmada') {
    chave = `${r.lei.numero}/${r.lei.ano}`;
    nota = `Vínculo conferido automaticamente em ${DATA_ANALISE}: a lei denomina "${r.nomes_na_lei.find(Boolean) || r.nome}".`;
  } else if (p && ['correta', 'provavelmente_correta'].includes(p.veredito) && r.lei) {
    chave = `${r.lei.numero}/${r.lei.ano}`;
    nota = `${p.veredito === 'correta' ? 'Vínculo conferido' : 'ATENÇÃO — conferir: provável correspondência'} (análise em ${DATA_ANALISE}). ${p.justificativa}`;
  } else if (p && p.veredito === 'correta' && !r.lei && r.sugestoes.length) {
    // A lei da planilha (anterior a 2009) não está no acervo, mas há lei posterior que a altera.
    chave = r.sugestoes[0].split(' ')[0];
    nota = `Lei de alteração da lei de denominação ${r.lei_planilha} (esta não consta no acervo digital; PDF a obter no arquivo da Prefeitura/Câmara). Análise em ${DATA_ANALISE}: ${p.justificativa}`;
  } else if (p && ['incorreta', 'sugerir_outra'].includes(p.veredito) && p.lei_sugerida) {
    chave = p.lei_sugerida;
    nota = `ATENÇÃO — conferir: a planilha indica ${r.lei_planilha || 'nenhuma lei'}, mas a análise de ${DATA_ANALISE} identificou esta lei como a que denomina o logradouro. ${p.justificativa}`;
  }
  if (!chave) continue;
  const lei = leiAcervo(chave);
  if (!lei || !lei.pdf_arquivo) continue;
  plano.push({ logradouro_id: r.id, nome: r.nome, lei, nota });
}

const jaTem = db.prepare('SELECT 1 FROM leis WHERE logradouro_id = ? AND numero = ? AND ano = ?');
const ins = db.prepare(`INSERT INTO leis (logradouro_id, numero, ano, link, pdf_arquivo, pdf_nome, pdf_tamanho, observacoes)
                        VALUES (?,?,?,?,?,?,?,?)`);
let anexadas = 0;
let existentes = 0;
const copiados = [];
if (GRAVAR) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  db.exec('BEGIN');
  try {
    for (const p of plano) {
      if (jaTem.get(p.logradouro_id, p.lei.numero, p.lei.ano)) {
        existentes++;
        continue;
      }
      const origem = path.join(ORIGEM, 'dados', 'documentos', p.lei.pdf_arquivo);
      const buf = fs.readFileSync(origem);
      if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('Arquivo não é PDF: ' + origem);
      const nomeArq = crypto.randomBytes(16).toString('hex') + '.pdf';
      fs.writeFileSync(path.join(UPLOAD_DIR, nomeArq), buf);
      copiados.push(nomeArq);
      ins.run(p.logradouro_id, p.lei.numero, p.lei.ano, p.lei.link_original || null, nomeArq,
        `Lei ${p.lei.numero}-${p.lei.ano}.pdf`, buf.length, `${p.nota}\n${notaFonte(p.lei)}`);
      anexadas++;
    }
    db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)').run(
      'Leis anexadas — acervo do levantamento (DOM/SC e Câmara)', 'sistema', anexadas, 0, existentes, 0);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    copiados.forEach((f) => fs.rmSync(path.join(UPLOAD_DIR, f), { force: true }));
    throw e;
  }
}
console.log(`Plano: ${plano.length} leis a anexar${GRAVAR ? ` | anexadas: ${anexadas}, já existentes: ${existentes}` : ' (simulação; use --gravar)'}`);
