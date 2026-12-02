// Conferir leis: uma a uma, o nome da rua no cadastro ao lado do que a lei diz e do PDF.
import { esc, ic, api, fold, toast, confirmar, ocupado, fmtNum } from './util.js';
import { estado, pode, leiAConferir, atualizarLocal } from './estado.js';
import { formLogradouro, formLei, excluirLei } from './logradouros.js';

const MOTIVOS = { grafia: 'Grafia diferente', alterada: 'Lei alterada depois', nome: 'Nome não aparece igual', outros: 'Outros' };
let filtro = '';
let atual = null; // id da lei na tela
let ordemAntes = []; // ordem da última lista, para achar a próxima quando a atual sai dela

const textoMotivo = (lei) => (/ATEN[ÇC][ÃA]O\s*[—-]\s*conferir:?\s*([^\n]*)/i.exec(lei.observacoes || '') || [])[1] || '';
function motivo(lei) {
  const t = textoMotivo(lei);
  return /alterada depois/i.test(t) ? 'alterada' : /diferença de grafia/i.test(t) ? 'grafia' : /nome não aparece/i.test(t) ? 'nome' : 'outros';
}
const linhaObs = (lei, rotulo) => (new RegExp(`^${rotulo}: (.*)$`, 'm').exec(lei.observacoes || '') || [])[1] || '';

export const pendentesConferir = () => estado.logradouros.flatMap((l) => l.leis.filter(leiAConferir).map((lei) => ({ l, lei, motivo: motivo(lei) })));

const palavras = (s) => fold(s).replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((p) => p.length > 2 || /^\d+$/.test(p));
/** Marca no texto as palavras que estão (ou não) no conjunto. */
function marcar(texto, conjunto, classe, seEsta) {
  return String(texto).split(/(\s+|[^\p{L}\p{N}]+)/u).map((p) => {
    const f = fold(p);
    if (f.length <= 2 || !/[a-z0-9]/.test(f)) return esc(p);
    return conjunto.has(f) === seEsta ? `<mark class="${classe}">${esc(p)}</mark>` : esc(p);
  }).join('');
}

export function renderConferir(el, params) {
  const todas = pendentesConferir();
  const lista = todas.filter((x) => !filtro || x.motivo === filtro);
  const pedida = Number(params.get('lei')) || atual;
  let i = lista.findIndex((x) => x.lei.id === pedida);
  if (i < 0) {
    // A lei saiu da lista (conferida, corrigida ou excluída): vai para a seguinte.
    const depois = ordemAntes.slice(ordemAntes.indexOf(pedida) + 1);
    i = Math.max(0, lista.findIndex((x) => depois.includes(x.lei.id)));
  }
  ordemAntes = lista.map((x) => x.lei.id);
  const x = lista[i];
  atual = x?.lei.id ?? null;
  const hash = '#/conferir' + (atual ? '?lei=' + atual : '');
  if (location.hash !== hash) history.replaceState(null, '', hash);

  const n = (k) => todas.filter((y) => y.motivo === k).length;
  el.innerHTML = `
    <div class="cabecalho"><div><h1>Conferir leis</h1><p>Compare o nome da rua com o que a lei diz. Confirme, corrija ou passe para a próxima.</p></div></div>
    <div class="conf-filtros" role="group" aria-label="Motivo">
      <button type="button" class="conf-chip" data-motivo="" aria-pressed="${!filtro}">Todas <b>${fmtNum(todas.length)}</b></button>
      ${Object.entries(MOTIVOS).filter(([k]) => n(k) || filtro === k).map(([k, r]) => `<button type="button" class="conf-chip" data-motivo="${k}" aria-pressed="${filtro === k}">${r} <b>${fmtNum(n(k))}</b></button>`).join('')}
    </div>
    ${x ? htmlItem(x, i, lista.length) : `<div class="cartao"><div class="sem-resultados">${ic('ok')}${todas.length ? 'Nenhuma lei com este motivo.' : 'Nenhuma lei a conferir. Tudo conferido!'}</div></div>`}`;

  const irPara = (k) => {
    atual = lista[(k + lista.length) % lista.length].lei.id;
    renderConferir(el, new URLSearchParams({ lei: atual }));
  };
  el.querySelector('.conf-filtros').addEventListener('click', (e) => {
    const b = e.target.closest('[data-motivo]');
    if (!b) return;
    filtro = b.dataset.motivo;
    renderConferir(el, new URLSearchParams());
  });
  if (!x) return;
  el.querySelector('.conf').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-conf]');
    if (!b) return;
    const acao = b.dataset.conf;
    if (acao === 'anterior') irPara(i - 1);
    if (acao === 'proxima') irPara(i + 1);
    if (acao === 'rua') formLogradouro(x.l);
    if (acao === 'lei') formLei(x.l, x.lei);
    if (acao === 'excluir') excluirLei(x.l, x.lei);
    if (acao === 'confirmar') {
      const ok = await confirmar({ titulo: 'Confirmar lei', mensagem: `A <strong>Lei nº ${esc(x.lei.numero)}/${x.lei.ano}</strong> é mesmo a de <strong>${esc(x.l.nome)}</strong>? A marca "A conferir" sai e fica registrado quem conferiu.`, botao: 'Confirmar' });
      if (!ok) return;
      ocupado(b, true);
      try {
        await api(`/api/leis/${x.lei.id}/conferir`, { method: 'POST', body: {} });
        atualizarLocal(await api('/api/logradouros/' + x.l.id)); // redesenha já na próxima
        toast('Lei confirmada.');
      } catch (err) {
        toast(err.message, 'erro');
        if (b.isConnected) ocupado(b, false);
      }
    }
  });
}

function htmlItem({ l, lei, motivo: m }, i, total) {
  const trecho = linhaObs(lei, 'Trecho');
  const ementa = linhaObs(lei, 'Ementa');
  const daLei = new Set(palavras(trecho + ' ' + ementa));
  const daRua = new Set(palavras(l.nome.replace(/^\S+\s+/, '')));
  const [tipo, ...resto] = l.nome.split(' ');
  const nome = trecho || ementa ? `${esc(tipo)} ${marcar(resto.join(' '), daLei, 'conf-falta', false)}` : esc(l.nome);
  const bloco = (rot, html) => (html ? `<div class="conf-bloco"><span class="rotulo">${rot}</span><p>${html}</p></div>` : '');
  return `<div class="conf">
    <section class="cartao conf-dados">
      <div class="conf-topo"><button class="icone-btn" data-conf="anterior" title="Anterior" aria-label="Lei anterior" ${total < 2 ? 'disabled' : ''}>${ic('anterior')}</button>
        <span><b>${fmtNum(i + 1)}</b> de ${fmtNum(total)}</span>
        <button class="icone-btn" data-conf="proxima" title="Próxima" aria-label="Próxima lei" ${total < 2 ? 'disabled' : ''}>${ic('proximo')}</button>
        <span class="selo conferir">${MOTIVOS[m]}</span></div>
      <div class="conf-corpo">
        <div class="conf-bloco"><span class="rotulo">Nome no cadastro</span><p class="conf-nome">${nome}</p>
          <small>${esc(l.bairro || 'Bairro não informado')}${l.codigo ? ' · código ' + esc(l.codigo) : ''}${l.lei_planilha ? ' · planilha: ' + esc(l.lei_planilha) : ''}</small></div>
        <div class="conf-bloco"><span class="rotulo">Lei nº ${esc(lei.numero)}/${lei.ano}</span>${ementa ? `<p>${marcar(ementa, daRua, 'conf-igual', true)}</p>` : ''}</div>
        ${bloco('Trecho achado automaticamente', trecho && marcar(trecho, daRua, 'conf-igual', true))}
        ${bloco('Por que conferir', esc(textoMotivo(lei)))}
        ${trecho || ementa ? '<p class="conf-legenda"><mark class="conf-igual">verde</mark> está no cadastro e na lei · <mark class="conf-falta">laranja</mark> está só no cadastro. O trecho pode ser de outra rua da mesma lei: confira no PDF.</p>' : ''}
        ${lei.link ? `<a class="btn btn-pequeno btn-fantasma" href="${esc(lei.link)}" target="_blank" rel="noopener noreferrer">${ic('externo')}Abrir link da lei</a>` : ''}
        <a class="btn btn-pequeno btn-fantasma" href="#/logradouros/${l.id}">${ic('placa')}Abrir ficha da rua</a>
      </div>
      <div class="conf-acoes">
        <button class="btn btn-primario" data-conf="confirmar">${ic('ok')}Confirmar</button>
        ${pode('logradouros') ? `<button class="btn" data-conf="rua">${ic('editar')}Corrigir rua</button>` : ''}
        <button class="btn" data-conf="lei">${ic('lei')}Corrigir lei</button>
        ${pode('excluir') ? `<button class="btn btn-perigo" data-conf="excluir">${ic('lixo')}Lei errada</button>` : ''}
      </div>
    </section>
    <section class="cartao conf-pdf">${lei.tem_pdf
      ? `${lei.transcricao ? `<div class="conf-aviso">${ic('info')}<span>Transcrição, não é o documento original.</span></div>` : ''}<iframe src="/api/leis/${lei.id}/pdf#navpanes=0&view=FitH" title="PDF da Lei ${esc(lei.numero)}/${lei.ano}"></iframe>`
      : `<div class="sem-resultados">${ic('doc')}Esta lei não tem PDF. Use o link da lei.</div>`}</section>
  </div>`;
}
