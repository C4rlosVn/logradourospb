// Atualizações do sistema: aba com o histórico e pop-up quando há novidade (lista em server/atualizacoes.json).
import { esc, ic, api, abrirModal, irPara } from './util.js';
import { estado } from './estado.js';

const TIPOS = { novo: 'Novo', melhoria: 'Melhoria', correcao: 'Correção' };
const INTERVALO = 5 * 60 * 1000;

let lista = [];
let adiada = 0; // versão para a qual o usuário escolheu "Depois"
let vigiando = false;

// Última atualização vista por este usuário, neste navegador.
const chaveVista = () => `atualizacao-vista-${estado.usuario?.id}`;
const lerVista = () => { try { return Number(localStorage.getItem(chaveVista())) || 0; } catch { return 0; } };
const gravarVista = (id) => { try { localStorage.setItem(chaveVista(), id); } catch {} };
const ultimoId = () => lista[0]?.id || 0;

const dataBr = (s) => String(s).split('-').reverse().join('/');
const htmlItens = (a) => `<ul class="atu-itens">${a.itens.map((i) => `<li><span class="atu-tipo ${TIPOS[i.tipo] ? i.tipo : 'novo'}">${TIPOS[i.tipo] || TIPOS.novo}</span><span>${esc(i.texto)}</span></li>`).join('')}</ul>`;

async function carregar() {
  lista = (await api('/api/atualizacoes')).sort((a, b) => b.id - a.id);
}

/** Aviso (ponto amarelo) no menu enquanto houver atualização não vista. */
function marcarMenu() {
  const p = document.getElementById('menu-atualizacoes-ponto');
  if (p) p.hidden = lerVista() >= ultimoId();
}

/** Chamado ao entrar no sistema: mostra o pop-up das novidades ainda não vistas e passa a vigiar novas versões. */
export async function iniciarAtualizacoes() {
  try {
    await carregar();
  } catch {
    return; // sem a lista, o sistema segue normalmente
  }
  marcarMenu();
  if (!vigiando) {
    vigiando = true;
    setInterval(verificar, INTERVALO);
    window.addEventListener('focus', verificar);
  }
  const vista = lerVista();
  if (vista >= ultimoId() || location.hash.startsWith('#/atualizacoes') || document.querySelector('.modal-fundo')) return;
  // No primeiro acesso mostra só a mais recente; depois, todas as que o usuário ainda não viu.
  mostrarNovidades(vista ? lista.filter((a) => a.id > vista) : lista.slice(0, 1));
}

function mostrarNovidades(novas) {
  abrirModal({
    titulo: 'ATUALIZAÇÃO',
    classe: 'atu-modal',
    html: `<p class="atu-intro">${ic('novidades')}<span>O Portal de Logradouros foi atualizado. Veja o que mudou:</span></p>
      ${novas.map((a) => `<section class="atu-bloco"><h3>${esc(a.titulo)} <small>${dataBr(a.data)}</small></h3>${htmlItens(a)}</section>`).join('')}`,
    rodape: `<button class="btn" id="atu-todas">Ver todas</button><button class="btn btn-primario" data-fechar autofocus>Entendi</button>`,
    aoAbrir: (m, fechar) => m.querySelector('#atu-todas').addEventListener('click', () => {
      fechar();
      irPara('#/atualizacoes');
    }),
    aoFechar: () => {
      if (!estado.usuario) return; // a sessão terminou: mostra de novo no próximo acesso
      gravarVista(ultimoId());
      marcarMenu();
    },
  });
}

/** Com o sistema aberto: avisa se saiu uma versão nova no servidor. Não interrompe quem está com uma janela aberta. */
async function verificar() {
  if (!estado.usuario || document.querySelector('.modal-fundo, .busca-rapida-fundo')) return;
  let novas;
  try {
    const r = await fetch('/api/atualizacoes', { credentials: 'same-origin' });
    if (!r.ok) return;
    novas = await r.json();
  } catch {
    return;
  }
  const ultima = novas.reduce((m, a) => (a.id > m.id ? a : m), { id: 0 });
  if (ultima.id <= ultimoId() || ultima.id === adiada || !estado.usuario || document.querySelector('.modal-fundo, .busca-rapida-fundo')) return;
  abrirModal({
    titulo: 'ATUALIZAÇÃO',
    classe: 'atu-modal',
    html: `<p class="atu-intro">${ic('novidades')}<span>Há uma atualização do sistema: <strong>${esc(ultima.titulo)}</strong>. Recarregue a página para usá-la.</span></p>`,
    rodape: `<button class="btn" data-fechar>Depois</button><button class="btn btn-primario" id="atu-agora" autofocus>Atualizar agora</button>`,
    aoAbrir: (m) => m.querySelector('#atu-agora').addEventListener('click', () => location.reload()),
    aoFechar: () => (adiada = ultima.id),
  });
}

export async function renderAtualizacoes(el) {
  el.innerHTML = `<div class="cabecalho"><div><h1>Atualizações</h1><p>O que mudou no Portal de Logradouros, da mais recente para a mais antiga.</p></div></div>
    <div class="atu-lista"><div class="carregando">Carregando…</div></div>`;
  const alvo = el.querySelector('.atu-lista');
  try {
    await carregar();
  } catch (err) {
    if (alvo.isConnected) alvo.innerHTML = `<div class="cartao"><div class="sem-resultados">${esc(err.message)}</div></div>`;
    return;
  }
  if (!alvo.isConnected) return; // a página mudou durante o carregamento
  const vista = lerVista();
  alvo.innerHTML = lista.map((a) => `<article class="cartao atu-cartao">
      <div class="cartao-cab"><div><h2>${esc(a.titulo)}${a.id > vista ? ' <span class="atu-tipo novo">Nova</span>' : ''}</h2><p>${dataBr(a.data)}</p></div></div>
      <div class="cartao-corpo">${htmlItens(a)}</div></article>`).join('') || '<div class="cartao"><div class="sem-resultados">Nenhuma atualização registrada.</div></div>';
  gravarVista(ultimoId());
  marcarMenu();
}
