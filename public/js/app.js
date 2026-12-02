import { esc, fecharModais } from './util.js';
import { estado, pode, carregarSessao, carregarDados, aoMudar } from './estado.js';
import { renderUsuario, mostrarLogin, mostrarTrocaSenha, definirAoEntrar } from './sessao.js';
import { iniciarNatal } from './natal.js';
import { renderUsuarios } from './usuarios.js';
import { renderDashboard, destruirDashboard } from './dashboard.js';
import { renderLista, renderDetalhe } from './logradouros.js';
import { renderMapa, destruirMapa } from './mapa.js';
import { renderImoveis, destruirImoveis } from './imoveis.js';
import { ligarBusca } from './busca.js';
import { renderConferir, pendentesConferir } from './conferir.js';
import { renderHistorico } from './historico.js';
import { renderAtualizacoes, iniciarAtualizacoes } from './atualizacoes.js';

const pagina = document.getElementById('pagina');
const app = document.getElementById('app');

function rota() {
  const [caminho, query = ''] = location.hash.replace(/^#/, '').split('?');
  const partes = caminho.split('/').filter(Boolean);
  return { partes, params: new URLSearchParams(query) };
}

function render(trocouRota = true) {
  const { partes, params } = rota();
  const secao = partes[0] || 'dashboard';
  document.querySelectorAll('.menu a').forEach((a) => {
    if (a.dataset.rota === secao) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  app.classList.remove('menu-aberto');
  const nConferir = pode('leis') ? pendentesConferir().length : 0;
  document.querySelector('.menu [data-rota="conferir"]').hidden = !nConferir;
  document.getElementById('menu-conferir-n').textContent = nConferir;
  destruirDashboard();
  destruirMapa();
  destruirImoveis();
  const scroll = window.scrollY;

  if (secao === 'logradouros' && partes[1]) {
    renderDetalhe(pagina, Number(partes[1]));
    document.title = 'Logradouro — Portal de Logradouros';
  } else if (secao === 'imoveis') {
    renderImoveis(pagina);
    document.title = 'Imóveis da Prefeitura — Portal de Logradouros';
  } else if (secao === 'mapa') {
    renderMapa(pagina);
    document.title = 'Mapa Municipal — Portal de Logradouros';
  } else if (secao === 'conferir' && pode('leis')) {
    renderConferir(pagina, params);
    document.title = 'Conferir leis — Portal de Logradouros';
  } else if (secao === 'usuarios' && estado.usuario.admin) {
    renderUsuarios(pagina);
    document.title = 'Usuários — Portal de Logradouros';
  } else if (secao === 'historico' && estado.usuario?.admin) {
    renderHistorico(pagina, params);
    document.title = 'Histórico — Portal de Logradouros';
  } else if (secao === 'atualizacoes') {
    renderAtualizacoes(pagina);
    document.title = 'Atualizações — Portal de Logradouros';
  } else if (secao === 'logradouros') {
    renderLista(pagina, params);
    document.title = 'Logradouros — Portal de Logradouros';
  } else {
    if (secao !== 'dashboard') return void (location.hash = '#/dashboard');
    renderDashboard(pagina);
    document.title = 'Visão geral — Portal de Logradouros';
  }
  if (trocouRota) {
    window.scrollTo(0, 0);
    pagina.focus({ preventScroll: true });
  } else window.scrollTo(0, scroll);
}

let rotasLigadas = false;

/** Carrega os dados e abre o sistema (chamado na abertura com sessão válida e após o login). */
async function entrarNoSistema() {
  app.hidden = false;
  pagina.innerHTML = '<div class="carregando">Carregando…</div>';
  try {
    await carregarDados();
  } catch (e) {
    if (e.status === 401) return; // a página de login já foi exibida
    pagina.innerHTML = `<div class="cartao"><div class="sem-resultados">Não foi possível carregar os dados. ${esc(e.message)}</div></div>`;
    return;
  }
  renderUsuario();
  document.querySelector('.menu [data-rota="historico"]').hidden = !estado.usuario.admin;
  document.querySelector('.menu [data-rota="usuarios"]').hidden = !estado.usuario.admin;
  if (!location.hash || location.hash === '#') history.replaceState(null, '', '#/dashboard');
  if (!rotasLigadas) {
    rotasLigadas = true;
    iniciarNatal(() => render(false));
    ligarBusca();
    window.addEventListener('hashchange', () => {
      if (!estado.usuario) return;
      fecharModais();
      render(true);
    });
    // Alterações nos dados redesenham a página atual mantendo a posição.
    aoMudar(() => estado.usuario && render(false));
  }
  render(true);
  iniciarAtualizacoes();
}

async function iniciar() {
  definirAoEntrar(entrarNoSistema);
  try {
    await carregarSessao();
  } catch (e) {
    document.body.innerHTML = `<p class="carregando">Não foi possível conectar ao servidor. ${esc(e.message)}</p>`;
    return;
  }
  if (estado.usuario?.trocarSenha) mostrarTrocaSenha();
  else if (estado.usuario) entrarNoSistema();
  else mostrarLogin();
}

document.getElementById('abrir-menu').addEventListener('click', () => app.classList.toggle('menu-aberto'));
document.addEventListener('click', (e) => {
  if (app.classList.contains('menu-aberto') && !e.target.closest('.lateral') && !e.target.closest('#abrir-menu')) app.classList.remove('menu-aberto');
});

iniciar();
