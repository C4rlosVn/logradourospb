import { esc } from './util.js';
import { estado, carregarSessao, carregarDados, aoMudar } from './estado.js';
import { renderUsuario, pedirLogin } from './sessao.js';
import { renderDashboard, destruirDashboard } from './dashboard.js';
import { renderLista, renderDetalhe } from './logradouros.js';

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
  destruirDashboard();
  const scroll = window.scrollY;

  if (secao === 'logradouros' && partes[1]) {
    renderDetalhe(pagina, Number(partes[1]));
    document.title = 'Logradouro — Portal de Logradouros';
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

async function iniciar() {
  pagina.innerHTML = '<div class="carregando">Carregando…</div>';
  try {
    await carregarSessao();
    await carregarDados();
  } catch (e) {
    pagina.innerHTML = `<div class="cartao"><div class="sem-resultados">Não foi possível carregar os dados. ${esc(e.message)}</div></div>`;
    return;
  }
  renderUsuario();
  if (!location.hash) history.replaceState(null, '', '#/dashboard');
  window.addEventListener('hashchange', () => {
    render(true);
  });
  // Alterações nos dados ou na sessão redesenham a página atual mantendo a posição.
  aoMudar(() => render(false));
  render(true);
  if (estado.precisaConfigurar) pedirLogin();
}

document.getElementById('abrir-menu').addEventListener('click', () => app.classList.toggle('menu-aberto'));
document.addEventListener('click', (e) => {
  if (app.classList.contains('menu-aberto') && !e.target.closest('.lateral') && !e.target.closest('#abrir-menu')) app.classList.remove('menu-aberto');
});

iniciar();
