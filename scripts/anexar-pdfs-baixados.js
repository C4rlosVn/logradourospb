'use strict';
// Envia download-leis/ pela prévia de importação em lote e confirma, pelo mesmo caminho da tela.
// Só envia o que tools/conferir_texto.py marcou como ok e, por padrão, só o que entra em lei JÁ cadastrada
// (no lugar da transcrição ou em lei só com link). Lei ainda não cadastrada só com --incluir-novas.
// Uso: node scripts/anexar-pdfs-baixados.js <usuario> [--confirmar] [--incluir-revisar] [--incluir-novas]
// A senha é digitada no terminal, sem aparecer. Sem --confirmar, só simula. Com --confirmar, faz um backup antes.
// Saída: 0 ok | 1 erro ou arquivo com problema
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { lerSenha, encerrarEntrada } = require('./ler-senha');

// Cópia da regra de server/lote.js. Não usar require('../server/lote'): carregá-lo abre o banco e apaga
// os envios em lote em andamento no sistema ligado.
function lerNome(nome) {
  const m = /(?:^|\D)(\d{1,2}\.?\d{3}|\d{1,4})\s*(?:[-_/ ]|\s*de\s*|\s*-\s*)\s*((?:19|20)\d{2})(?!\d)/i.exec(nome.replace(/\.pdf$/i, ''));
  return m ? `${m[1].replace(/\D/g, '')}/${m[2]}` : null;
}

const args = process.argv.slice(2);
const OPCOES = ['--confirmar', '--incluir-revisar', '--incluir-novas'];
const usuario = args.find((a) => !a.startsWith('--'));
const CONFIRMAR = args.includes('--confirmar');
const INCLUIR_REVISAR = args.includes('--incluir-revisar');
const INCLUIR_NOVAS = args.includes('--incluir-novas');
const BASE = process.env.BASE || 'http://localhost:3000';
const DIR = process.env.DIR_LEIS || path.join(__dirname, '..', 'download-leis');
const MAX_PDF = 25 * 1024 * 1024;
const MAX_ARQUIVOS = 600; // limites de server/lote.js
const MAX_TOTAL = 2 * 1024 * 1024 * 1024;

// Um só argumento solto: senha na linha de comando ficaria no histórico do terminal.
if (!usuario || args.filter((a) => !a.startsWith('--')).length > 1 || args.some((a) => a.startsWith('--') && !OPCOES.includes(a))) {
  console.error('Uso: node scripts/anexar-pdfs-baixados.js <usuario> [--confirmar] [--incluir-revisar] [--incluir-novas]');
  process.exit(1);
}

let sess = null;
async function chamar(metodo, url, corpo) {
  const json = corpo && !(corpo instanceof FormData);
  const r = await fetch(BASE + url, {
    method: metodo,
    headers: { origin: BASE, ...(sess ? { cookie: sess } : {}), ...(json ? { 'content-type': 'application/json' } : {}) },
    body: json ? JSON.stringify(corpo) : corpo,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${url}: ${j.erro || 'HTTP ' + r.status}`);
  return { j, r };
}

async function previa(arquivos) {
  const fd = new FormData();
  for (const { nome, p } of arquivos) fd.append('pdfs', new Blob([fs.readFileSync(p)], { type: 'application/pdf' }), nome);
  return (await chamar('POST', '/api/leis-lote/previa', fd)).j;
}
const descartar = (token) => chamar('DELETE', `/api/leis-lote/${token}`).catch((e) => console.error('Aviso: prévia não descartada:', e.message));

(async () => {
  const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
  const enviar = [];
  const grupos = { 'sem PDF no manifest (falha no download)': [], 'arquivo sumiu da pasta': [], 'acima de 25 MB (envie pela tela)': [], 'nome não corresponde à lei': [], 'revisar antes de anexar': [] };
  const [semPdf, sumiu, pesados, foraRegra, revisar] = Object.values(grupos);
  for (const [chave, s] of Object.entries(man)) {
    if (s.erro || !s.arquivo) { semPdf.push(chave); continue; }
    const p = path.join(DIR, s.arquivo);
    if (!fs.existsSync(p)) { sumiu.push(s.arquivo); continue; }
    if (fs.statSync(p).size > MAX_PDF) { pesados.push(s.arquivo); continue; }
    if (lerNome(s.arquivo) !== chave) { foraRegra.push(s.arquivo); continue; }
    // Sem conferência gravada = trata como revisar (nunca passa em branco).
    if (s.conferencia?.veredito !== 'ok' && !INCLUIR_REVISAR) { revisar.push(`${s.arquivo} (${s.conferencia?.motivo || 'sem conferência'})`); continue; }
    enviar.push({ nome: s.arquivo, p, tam: fs.statSync(p).size });
  }
  console.log(`Manifest: ${Object.keys(man).length} | a enviar: ${enviar.length}`);
  const mostrar = () => Object.entries(grupos).filter(([, l]) => l.length).forEach(([t, l]) => console.log(`\n${t}: ${l.length}\n  ${l.join('\n  ')}`));
  if (!enviar.length) {
    mostrar();
    throw new Error('Nada a enviar.');
  }
  if (enviar.length > MAX_ARQUIVOS || enviar.reduce((t, a) => t + a.tam, 0) > MAX_TOTAL) throw new Error('Passa do limite de 600 arquivos ou 2 GB por envio. Divida em lotes.');

  const senha = await lerSenha(`Senha de ${usuario}: `);
  encerrarEntrada();
  const { r } = await chamar('POST', '/api/login', { usuario, senha: senha || '' });
  sess = r.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  if (!sess) throw new Error('Login sem cookie de sessão.');

  try {
    let pv = await previa(enviar);
    const novas = pv.arquivos.filter((a) => !a.erro && a.ruas.length);
    if (novas.length && !INCLUIR_NOVAS) {
      // A importação em lote cadastraria estas leis: ficam de fora e o lote é reenviado sem elas.
      grupos['lei ainda não cadastrada (use --incluir-novas)'] = novas.map((a) => `${a.nome} → ${a.ruas.map((x) => x.nome).join(', ')}`);
      await descartar(pv.token);
      const fora = new Set(novas.map((a) => a.nome));
      const resto = enviar.filter((a) => !fora.has(a.nome));
      if (!resto.length) {
        mostrar();
        throw new Error('Nada a anexar em leis já cadastradas.');
      }
      pv = await previa(resto);
      if (pv.arquivos.some((a) => a.ruas.length)) {
        await descartar(pv.token);
        throw new Error('O cadastro mudou durante a prévia. Rode de novo.');
      }
    }
    const soma = (k) => pv.arquivos.reduce((t, a) => t + (a.erro ? 0 : a[k].length), 0);
    const vinculos = soma('ruas');
    const trocas = soma('substituir');
    const erros = pv.arquivos.filter((a) => a.erro);
    const semRua = pv.arquivos.filter((a) => !a.erro && !a.ruas.length && !a.substituir.length && !a.jaVinculadas.length);
    const resumo = { arquivos: pv.arquivos.length, leisNovas: vinculos, pdfsTrocados: trocas, jaTinhamPdf: soma('jaVinculadas'), semRua: semRua.length, naoReconhecidos: erros.length };
    if (erros.length) grupos['não reconhecido pelo sistema'] = erros.map((a) => `${a.nome} (${a.erro})`);
    if (semRua.length) grupos['sem rua correspondente'] = semRua.map((a) => a.nome);

    if (!CONFIRMAR || !(vinculos + trocas)) {
      await descartar(pv.token);
      mostrar();
      console.log('\n' + JSON.stringify({ simulacao: !CONFIRMAR, ...resumo }));
      if (!(vinculos + trocas)) throw new Error('Nada a anexar.');
      console.log('Simulação: nada foi gravado. Para gravar, rode com --confirmar.');
      return;
    }

    try {
      execFileSync(process.execPath, [path.join(__dirname, 'backup.js'), ...(process.env.BACKUP_DIR ? [process.env.BACKUP_DIR] : [])], { stdio: ['ignore', 'inherit', 'inherit'] });
    } catch {
      await descartar(pv.token);
      throw new Error('O backup falhou: nada foi gravado.');
    }
    const { j } = await chamar('POST', `/api/leis-lote/${pv.token}/confirmar`, { ajustes: {} });
    mostrar();
    console.log('\n' + JSON.stringify({ simulacao: false, ...resumo, gravado: j }));
    if (j.vinculos !== vinculos || j.substituidas !== trocas) throw new Error('O gravado não bate com a prévia: confira antes de continuar.');
  } finally {
    await chamar('POST', '/api/logout').catch(() => {});
  }
  if (Object.entries(grupos).some(([t, l]) => l.length && !/^(revisar|lei ainda)/.test(t))) process.exitCode = 1;
})().catch((e) => {
  console.error('ERRO: ' + e.message);
  process.exitCode = 1;
});
