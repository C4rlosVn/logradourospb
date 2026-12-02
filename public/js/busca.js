// Busca rápida (Ctrl+K): encontra páginas, logradouros, estabelecimentos e terrenos de qualquer tela.
import { esc, ic, fold, api } from './util.js';
import { estado, pode, temLei, nomeBairro } from './estado.js';
import { abrirImovel } from './imoveis.js';
import { abrirNoMapa, CATEGORIAS } from './mapa.js';

const PAGINAS = [
  { t: 'Visão geral', s: 'Indicadores e pendências do cadastro', icone: 'painel', href: '#/dashboard' },
  { t: 'Logradouros', s: 'Ruas, bairros, CEPs e leis', icone: 'placa', href: '#/logradouros' },
  { t: 'Leis pendentes', s: 'Logradouros sem lei cadastrada', icone: 'lei', href: '#/logradouros?lei=sem' },
  { t: 'Conferir leis', s: 'Leis marcadas para conferência, uma a uma', icone: 'conferir', href: '#/conferir', ver: () => pode('leis') },
  { t: 'Mapa Municipal', s: 'Equipamentos públicos e terrenos', icone: 'mapa-municipal', href: '#/mapa' },
  { t: 'Imóveis da Prefeitura', s: 'Matrículas do patrimônio municipal', icone: 'casa', href: '#/imoveis' },
  { t: 'Usuários', s: 'Pessoas e permissões de acesso', icone: 'usuario', href: '#/usuarios', ver: () => estado.usuario?.admin },
  { t: 'Histórico', s: 'Quem alterou o quê, e quando', icone: 'historico', href: '#/historico', ver: () => estado.usuario?.admin },
  { t: 'Atualizações', s: 'O que mudou no sistema', icone: 'novidades', href: '#/atualizacoes' },
];
const LIMITE = 6;

let extras = null; // { equipamentos, imoveis } carregados na primeira abertura
let aberto = null;

async function carregarExtras() {
  if (extras) return extras;
  const [equipamentos, imoveis] = await Promise.all([api('/api/equipamentos').catch(() => []), api('/api/imoveis').catch(() => [])]);
  extras = { equipamentos, imoveis };
  setTimeout(() => (extras = null), 60000); // dados podem mudar: recarrega depois de um minuto
  return extras;
}

const digitos = (s) => String(s || '').replace(/\D/g, '');

function procurar(q) {
  const termos = fold(q).split(' ').filter(Boolean);
  const dq = digitos(q);
  const casa = (texto, nums = []) => {
    if (!termos.length) return false;
    if (dq.length >= 3 && nums.some((n) => digitos(n).includes(dq))) return true;
    const alvo = fold(texto);
    return termos.every((t) => alvo.includes(t));
  };
  const grupos = [];
  const visiveis = PAGINAS.filter((p) => !p.ver || p.ver());
  const pag = q.trim() ? visiveis.filter((p) => casa(p.t + ' ' + p.s)) : visiveis;
  if (pag.length) grupos.push({ titulo: 'Páginas', itens: pag.map((p) => ({ ...p, abrir: () => (location.hash = p.href) })) });
  if (!q.trim()) return grupos;

  const logs = estado.logradouros.filter((l) => casa(`${l.tipo} ${l.nome} ${l.bairro || ''}`, [l.cep]));
  if (logs.length) grupos.push({
    titulo: 'Logradouros', total: logs.length, mais: () => (location.hash = '#/logradouros?q=' + encodeURIComponent(q.trim())),
    itens: logs.slice(0, LIMITE).map((l) => ({
      t: l.nome, s: `${nomeBairro(l)}${l.cep ? ' · CEP ' + l.cep : ''}`, icone: 'placa',
      selo: temLei(l) ? ['ok', 'Lei cadastrada'] : ['pendente', 'Lei pendente'],
      abrir: () => (location.hash = '#/logradouros/' + l.id),
    })),
  });
  if (extras) {
    const eqs = extras.equipamentos.filter((e) => casa(`${e.nome} ${e.endereco || ''} ${e.bairro || ''} ${CATEGORIAS[e.categoria]?.nome || ''}`));
    if (eqs.length) grupos.push({
      titulo: 'Estabelecimentos', total: eqs.length,
      itens: eqs.slice(0, LIMITE).map((e) => ({
        t: e.nome, s: [CATEGORIAS[e.categoria]?.curto, e.bairro].filter(Boolean).join(' · '), icone: 'eq-' + e.categoria, cor: CATEGORIAS[e.categoria]?.cor,
        abrir: () => abrirNoMapa(e),
      })),
    });
    const ims = extras.imoveis.filter((i) => casa(`matricula ${i.matricula} ${i.inscricao || ''} ${i.referencia || ''}`, [i.matricula, i.inscricao]));
    if (ims.length) grupos.push({
      titulo: 'Terrenos da Prefeitura', total: ims.length,
      itens: ims.slice(0, LIMITE).map((i) => ({
        t: 'Matrícula ' + i.matricula, s: i.referencia || '', icone: 'imovel',
        abrir: () => abrirImovel(i.matricula),
      })),
    });
  }
  return grupos;
}

export function abrirBusca() {
  if (aberto) return aberto.querySelector('input').focus();
  const anterior = document.activeElement;
  const fundo = document.createElement('div');
  fundo.className = 'busca-rapida-fundo';
  fundo.innerHTML = `
    <div class="busca-rapida" role="dialog" aria-modal="true" aria-label="Busca rápida">
      <div class="busca-rapida-campo">${ic('busca')}
        <input type="search" placeholder="Buscar rua, bairro, CEP, estabelecimento ou matrícula…" aria-label="Buscar" autocomplete="off" spellcheck="false"
          role="combobox" aria-expanded="true" aria-controls="br-lista" aria-autocomplete="list">
        <kbd>Esc</kbd></div>
      <div class="busca-rapida-lista" id="br-lista" role="listbox"></div>
      <div class="busca-rapida-rodape"><span><kbd>↑</kbd><kbd>↓</kbd> navegar</span><span><kbd>Enter</kbd> abrir</span><span><kbd>Esc</kbd> fechar</span>
        <span class="busca-rapida-marca">Portal de Logradouros · Porto Belo</span></div>
    </div>`;
  document.body.appendChild(fundo);
  // Trava a rolagem da página do fundo enquanto a busca está aberta.
  const raizHtml = document.documentElement;
  const overflowAntes = [raizHtml.style.overflow, document.body.style.overflow];
  raizHtml.style.overflow = document.body.style.overflow = 'hidden';
  aberto = fundo;
  const input = fundo.querySelector('input');
  const lista = fundo.querySelector('#br-lista');
  let acoes = [];
  let sel = 0;

  const fechar = () => {
    fundo.classList.add('saindo');
    setTimeout(() => fundo.remove(), 120);
    aberto = null;
    [raizHtml.style.overflow, document.body.style.overflow] = overflowAntes;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('hashchange', fechar);
    anterior?.focus?.();
  };
  const marcar = (i) => {
    sel = Math.max(0, Math.min(i, acoes.length - 1));
    lista.querySelectorAll('[role=option]').forEach((o, k) => o.setAttribute('aria-selected', String(k === sel)));
    const o = lista.querySelector(`[data-i="${sel}"]`);
    if (o) {
      o.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', o.id);
    }
  };
  const executar = (i) => {
    const a = acoes[i];
    if (!a) return;
    fechar();
    a();
  };
  const desenhar = () => {
    const q = input.value;
    const grupos = procurar(q);
    acoes = [];
    if (!grupos.length) {
      lista.innerHTML = `<div class="busca-rapida-vazio">${ic('busca')}<strong>Nada encontrado</strong><span>Tente outro nome, um CEP ou o número da matrícula.</span></div>`;
      return;
    }
    lista.innerHTML = grupos.map((g) => `
      <div class="busca-rapida-grupo" role="group" aria-label="${esc(g.titulo)}">
        <div class="busca-rapida-titulo">${esc(g.titulo)}${g.total > LIMITE ? `<span>${g.total} resultados</span>` : ''}</div>
        ${g.itens.map((it) => {
          const i = acoes.push(it.abrir) - 1;
          return `<div class="busca-rapida-item" role="option" id="br-${i}" data-i="${i}" aria-selected="false">
            <span class="busca-rapida-ic" ${it.cor ? `style="--cor:${it.cor}"` : ''}>${ic(it.icone)}</span>
            <span class="busca-rapida-txt"><strong>${esc(it.t)}</strong>${it.s ? `<small>${esc(it.s)}</small>` : ''}</span>
            ${it.selo ? `<span class="selo ${it.selo[0]}">${esc(it.selo[1])}</span>` : ''}
            ${ic('proximo', 'icone-sm busca-rapida-seta')}
          </div>`;
        }).join('')}
        ${g.mais && g.total > LIMITE ? (() => {
          const i = acoes.push(g.mais) - 1;
          return `<div class="busca-rapida-item busca-rapida-mais" role="option" id="br-${i}" data-i="${i}" aria-selected="false">${ic('busca')}<span>Ver os ${g.total} logradouros na lista</span></div>`;
        })() : ''}
      </div>`).join('');
    marcar(0);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); marcar(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcar(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); executar(sel); }
    else if (e.key === 'Tab') { e.preventDefault(); input.focus(); }
  };
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('hashchange', fechar); // botão Voltar do navegador fecha a busca
  input.addEventListener('input', desenhar);
  lista.addEventListener('mousemove', (e) => {
    const o = e.target.closest('[data-i]');
    if (o && Number(o.dataset.i) !== sel) marcar(Number(o.dataset.i));
  });
  lista.addEventListener('click', (e) => {
    const o = e.target.closest('[data-i]');
    if (o) executar(Number(o.dataset.i));
  });
  fundo.addEventListener('mousedown', (e) => e.target === fundo && fechar());
  // Roda do mouse / toque fora da lista de resultados não rola nada.
  const segurar = (e) => {
    if (!lista.contains(e.target) || lista.scrollHeight <= lista.clientHeight) e.preventDefault();
  };
  fundo.addEventListener('wheel', segurar, { passive: false });
  fundo.addEventListener('touchmove', segurar, { passive: false });
  desenhar();
  input.focus();
  carregarExtras().then(() => aberto === fundo && input.value && desenhar());
}

/** Atalhos: Ctrl+K / ⌘K em qualquer lugar; "/" quando não se está digitando. */
export function ligarBusca() {
  document.addEventListener('keydown', (e) => {
    if (!estado.usuario || document.querySelector('.modal-fundo')) return;
    const digitando = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      abrirBusca();
    } else if (e.key === '/' && !digitando && !aberto) {
      e.preventDefault();
      abrirBusca();
    }
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-abrir-busca]')) abrirBusca();
  });
}
