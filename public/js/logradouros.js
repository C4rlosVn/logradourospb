import { esc, ic, fold, ni, fmtNum, fmtBytes, api, toast, abrirModal, confirmar, mostrarErro, ocupado, collator, NAO_INFORMADO } from './util.js';
import { estado, pode, categoria, temLei, aConferir, leiAConferir, soTranscricao, nomeBairro, bairros, atualizarLocal, removerLocal, carregarDados, notificar } from './estado.js';
import { exigirLogin } from './sessao.js';
import { importarPdfsLote } from './lote.js';
import { historicoResumo } from './historico.js';

const POR_PAGINA = 25;
const CEP_GERAL = '88210-000';
const FILTROS_VAZIOS = { q: '', bairro: '', tipo: '', lei: '', cad: '' };
const filtros = { ...FILTROS_VAZIOS };
let pagina = 1;
const selecionados = new Set();
let ultimaLista = '#/logradouros';

// Ordenação pelos títulos das colunas e itens por página (também guardados no endereço).
const COLUNAS = { nome: 'Logradouro', bairro: 'Bairro', cep: 'CEP', lei: 'Lei' };
const ordem = { ord: 'bairro', dir: 'asc' };
const TAMANHOS = [25, 50, 100];
let porPagina = POR_PAGINA;
const semTipo = (nome) => String(nome).replace(/^\S+\s+/, '');

/** Endereço da lista com os filtros atuais (usado no "voltar" dos detalhes). */
export const enderecoLista = () => ultimaLista;

/** O que falta no cadastro do logradouro (bairro e CEP próprio). A lei tem coluna e filtro próprios. */
export const pendencias = (l) => [!l.bairro && 'bairro', (!l.cep || l.cep === CEP_GERAL) && 'CEP próprio'].filter(Boolean);

/* ================================================================== */
/* Lista                                                              */
/* ================================================================== */

/** Filtros e página vêm do endereço (#/logradouros?q=…&bairro=…), para que links e recarregamentos os preservem. */
function lerEndereco(params) {
  for (const k of Object.keys(FILTROS_VAZIOS)) filtros[k] = params.get(k) || '';
  pagina = Math.max(1, Number(params.get('pag')) || 1);
  ordem.ord = COLUNAS[params.get('ord')] ? params.get('ord') : 'bairro';
  ordem.dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  porPagina = TAMANHOS.includes(Number(params.get('pp'))) ? Number(params.get('pp')) : POR_PAGINA;
}
function gravarEndereco() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filtros)) if (v) p.set(k, v);
  if (ordem.ord !== 'bairro') p.set('ord', ordem.ord);
  if (ordem.dir === 'desc') p.set('dir', 'desc');
  if (porPagina !== POR_PAGINA) p.set('pp', porPagina);
  if (pagina > 1) p.set('pag', pagina);
  const qs = p.toString();
  ultimaLista = '#/logradouros' + (qs ? '?' + qs : '');
  if (location.hash !== ultimaLista) history.replaceState(null, '', ultimaLista);
}

export function renderLista(el, params) {
  lerEndereco(params);
  const logado = pode('logradouros'); // seleção para edição em massa
  if (!logado) selecionados.clear();
  const opcBairros = bairros();
  const temNI = estado.logradouros.some((l) => !l.bairro);
  if (filtros.bairro && filtros.bairro !== '__ni' && !opcBairros.includes(filtros.bairro)) filtros.bairro = '';

  el.innerHTML = `
    <div class="cabecalho">
      <div><h1>Logradouros</h1><p>Consulte nomes, bairros, CEPs e a legislação de denominação.</p></div>
      <div class="cabecalho-acoes">
        ${pode('importar') ? `<button class="btn" id="btn-lote">${ic('arquivo-up')}Importar PDFs de leis</button>
        <button class="btn" id="btn-importar">${ic('planilha')}Importar planilha</button>` : ''}
        ${logado ? `<button class="btn btn-primario" id="btn-novo">${ic('mais')}Cadastrar logradouro</button>` : ''}
      </div>
    </div>
    <div class="cartao">
      <div class="barra-busca" role="search">
        <label class="sr-only" for="f-q">Pesquisar logradouros</label>
        <div class="busca">${ic('busca')}
          <input class="campo" id="f-q" type="search" placeholder="Pesquisar por nome, bairro, CEP ou número da lei" value="${esc(filtros.q)}" autocomplete="off">
        </div>
      </div>
      <div class="filtros">
        <div><label class="rotulo" for="f-bairro">Bairro</label>
          <select class="campo" id="f-bairro">
            <option value="">Todos os bairros</option>
            ${opcBairros.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}
            ${temNI ? `<option value="__ni">${NAO_INFORMADO}</option>` : ''}
          </select></div>
        <div><label class="rotulo" for="f-tipo">Tipo</label>
          <select class="campo" id="f-tipo">
            <option value="">Todos os tipos</option>
            <option>Rua</option><option>Avenida</option><option>Servidão</option><option value="Outros">Outros</option>
          </select></div>
        <div><label class="rotulo" for="f-lei">Situação da lei</label>
          <select class="campo" id="f-lei">
            <option value="">Todas</option>
            <option value="com">Lei cadastrada</option>
            <option value="sem">Lei pendente</option>
            <option value="conferir">Lei a conferir</option>
            <option value="transcricao">Só transcrição (sem PDF original)</option>
          </select></div>
        <div><label class="rotulo" for="f-cad">Cadastro</label>
          <select class="campo" id="f-cad">
            <option value="">Todos</option>
            <option value="incompleto">Dados incompletos</option>
            <option value="sem_bairro">Sem bairro</option>
            <option value="sem_cep">Sem CEP próprio</option>
            <option value="completo">Completos</option>
          </select></div>
        <div><button class="btn btn-fantasma" id="f-limpar">${ic('limpar')}Limpar</button></div>
      </div>
      <div class="barra-selecao" id="t-selecao" hidden></div>
      <div class="tabela-wrap">
        <table class="tabela-logr">
          <thead><tr>
            ${logado ? '<th class="c-sel"><input type="checkbox" id="sel-pagina" aria-label="Selecionar os logradouros desta página"></th>' : ''}
            ${Object.entries(COLUNAS).map(([k, rot]) => `<th data-col="${k}"><button type="button" class="th-ordenar" data-ord="${k}">${rot}<span class="th-seta"></span></button></th>`).join('')}
            <th class="acoes"><span class="sr-only">Ações</span></th></tr></thead>
          <tbody id="t-corpo"></tbody>
        </table>
      </div>
      <div class="resumo-filtro">
        <span id="f-resumo" aria-live="polite"></span>
        <span class="exportar">Exportar:
          <button class="btn btn-pequeno btn-fantasma" data-exportar="xlsx">${ic('planilha')}Excel</button>
          <button class="btn btn-pequeno btn-fantasma" data-exportar="csv">${ic('doc')}CSV</button></span>
        <label class="por-pagina">Itens por página
          <select class="campo" id="t-pp">${TAMANHOS.map((n) => `<option ${n === porPagina ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <nav class="paginacao" id="t-paginas" aria-label="Paginação"></nav>
      </div>
    </div>`;

  const $ = (s) => el.querySelector(s);
  $('#f-bairro').value = filtros.bairro;
  $('#f-tipo').value = filtros.tipo;
  $('#f-lei').value = filtros.lei;
  $('#f-cad').value = filtros.cad;

  let t;
  $('#f-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      filtros.q = e.target.value;
      pagina = 1;
      desenharTabela(el);
    }, 120);
  });
  for (const [id, campo] of [['#f-bairro', 'bairro'], ['#f-tipo', 'tipo'], ['#f-lei', 'lei'], ['#f-cad', 'cad']]) {
    $(id).addEventListener('change', (e) => {
      filtros[campo] = e.target.value;
      pagina = 1;
      desenharTabela(el);
    });
  }
  $('#f-limpar').onclick = () => {
    Object.assign(filtros, FILTROS_VAZIOS);
    pagina = 1;
    gravarEndereco();
    renderLista(el, new URLSearchParams());
  };
  $('#t-paginas').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-pag]');
    if (!b || b.disabled) return;
    pagina = Number(b.dataset.pag);
    desenharTabela(el);
    el.querySelector('.tabela-wrap').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  // Clicar no título da coluna ordena; clicar de novo inverte a ordem.
  el.querySelector('thead').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ord]');
    if (!b) return;
    if (ordem.ord === b.dataset.ord) ordem.dir = ordem.dir === 'asc' ? 'desc' : 'asc';
    else Object.assign(ordem, { ord: b.dataset.ord, dir: 'asc' });
    pagina = 1;
    desenharTabela(el);
  });
  $('#t-pp').addEventListener('change', (e) => {
    porPagina = Number(e.target.value);
    pagina = 1;
    desenharTabela(el);
  });
  el.querySelectorAll('[data-exportar]').forEach((b) => b.addEventListener('click', () => exportar(b.dataset.exportar, b)));
  $('#btn-novo')?.addEventListener('click', () => formLogradouro());
  $('#btn-importar')?.addEventListener('click', () => importar());
  $('#btn-lote')?.addEventListener('click', () => importarPdfsLote());

  // Seleção para edição em massa
  $('#sel-pagina')?.addEventListener('change', (e) => {
    el.querySelectorAll('#t-corpo input[data-sel]').forEach((c) => {
      c.checked = e.target.checked;
      e.target.checked ? selecionados.add(Number(c.dataset.sel)) : selecionados.delete(Number(c.dataset.sel));
    });
    desenharSelecao(el);
  });
  $('#t-selecao').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sel-acao]');
    if (!b) return;
    if (b.dataset.selAcao === 'todos') filtrar().forEach((l) => selecionados.add(l.id));
    if (b.dataset.selAcao === 'limpar') selecionados.clear();
    if (b.dataset.selAcao === 'editar') return editarEmMassa();
    desenharTabela(el);
  });

  $('#t-corpo').addEventListener('change', (e) => {
    const c = e.target.closest('input[data-sel]');
    if (!c) return;
    c.checked ? selecionados.add(Number(c.dataset.sel)) : selecionados.delete(Number(c.dataset.sel));
    desenharSelecao(el);
  });
  $('#t-corpo').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const id = Number(b.closest('tr').dataset.id);
    const l = estado.logradouros.find((x) => x.id === id);
    if (b.dataset.acao === 'ver') location.hash = '#/logradouros/' + id;
    if (b.dataset.acao === 'editar') formLogradouro(l);
    if (b.dataset.acao === 'excluir') excluirLogradouro(l);
    if (b.dataset.acao === 'bairro') {
      // Clicar no bairro de uma linha filtra a lista por esse bairro.
      filtros.bairro = l.bairro || '__ni';
      $('#f-bairro').value = filtros.bairro;
      pagina = 1;
      desenharTabela(el);
    }
  });

  desenharTabela(el);
}

/** Ordena a lista conforme a coluna escolhida. Vazios ficam sempre no fim. */
function ordenar(lista) {
  const s = ordem.dir === 'desc' ? -1 : 1;
  const porNome = (a, b) => collator.compare(semTipo(a.nome), semTipo(b.nome)) || collator.compare(a.nome, b.nome);
  const vaziosNoFim = (va, vb) => (!va === !vb ? 0 : va ? -1 : 1);
  const cmp = {
    nome: (a, b) => s * porNome(a, b),
    bairro: (a, b) => vaziosNoFim(a.bairro, b.bairro) || s * collator.compare(a.bairro || '', b.bairro || '') || porNome(a, b),
    // CEP próprio primeiro, depois o CEP geral 88210-000 e, por último, os vazios.
    cep: (a, b) => {
      const grupo = (l) => (!l.cep ? 2 : l.cep === CEP_GERAL ? 1 : 0);
      return grupo(a) - grupo(b) || s * (a.cep || '').localeCompare(b.cep || '') || porNome(a, b);
    },
    // Lei: cadastradas primeiro (pela lei mais antiga), depois as pendentes.
    lei: (a, b) => {
      const la = a.leis[0];
      const lb = b.leis[0];
      return vaziosNoFim(la, lb) || (la && lb ? s * (la.ano - lb.ano || Number(String(la.numero).replace(/\D/g, '')) - Number(String(lb.numero).replace(/\D/g, ''))) : 0) || porNome(a, b);
    },
  }[ordem.ord];
  // A lista fica sempre agrupada por bairro (A–Z, "Não informado" no fim);
  // a coluna escolhida ordena DENTRO de cada bairro. Em "Bairro", a direção vale para os bairros.
  const sb = ordem.ord === 'bairro' ? s : 1;
  const porBairro = (a, b) => vaziosNoFim(a.bairro, b.bairro) || sb * collator.compare(a.bairro || '', b.bairro || '');
  return [...lista].sort((a, b) => porBairro(a, b) || cmp(a, b));
}

/** Destaca no texto (sem diferenciar acentos e maiúsculas) os termos pesquisados. */
function destacar(texto, termos) {
  const original = String(texto ?? '');
  if (!termos.length) return esc(original);
  // Versão "dobrada" caractere a caractere, para mapear posições de volta ao texto original.
  const chars = [...original];
  const dobrado = chars.map((c) => c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().charAt(0) || c);
  const alvo = dobrado.join('');
  const marca = new Array(chars.length).fill(false);
  for (const t of termos) {
    if (!t) continue;
    let i = alvo.indexOf(t);
    while (i >= 0) {
      for (let k = i; k < i + t.length; k++) marca[k] = true;
      i = alvo.indexOf(t, i + t.length);
    }
  }
  let out = '';
  let aberto = false;
  chars.forEach((c, k) => {
    if (marca[k] && !aberto) (out += '<mark>'), (aberto = true);
    if (!marca[k] && aberto) (out += '</mark>'), (aberto = false);
    out += esc(c);
  });
  return out + (aberto ? '</mark>' : '');
}

function atualizarCabecalho(el) {
  el.querySelectorAll('thead th[data-col]').forEach((th) => {
    const ativa = th.dataset.col === ordem.ord;
    th.setAttribute('aria-sort', ativa ? (ordem.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.classList.toggle('ordenada', ativa);
    th.querySelector('.th-seta').innerHTML = ic(ativa ? (ordem.dir === 'asc' ? 'seta-cima' : 'seta-baixo') : 'seta-ambas', 'icone-sm');
    th.querySelector('button').title = ativa
      ? `Ordenado em ordem ${ordem.dir === 'asc' ? (th.dataset.col === 'nome' || th.dataset.col === 'bairro' ? 'alfabética (A–Z)' : 'crescente') : (th.dataset.col === 'nome' || th.dataset.col === 'bairro' ? 'alfabética inversa (Z–A)' : 'decrescente')}${th.dataset.col !== 'bairro' ? ' dentro de cada bairro' : ''} — clique para inverter`
      : `Ordenar por ${COLUNAS[th.dataset.col].toLowerCase()}${th.dataset.col !== 'bairro' ? ' dentro de cada bairro' : ''}`;
  });
}

function filtrar() {
  const q = fold(filtros.q);
  const termos = q ? q.split(' ') : [];
  return estado.logradouros.filter((l) => {
    if (filtros.bairro === '__ni' ? l.bairro : filtros.bairro && l.bairro !== filtros.bairro) return false;
    if (filtros.tipo && categoria(l.tipo) !== filtros.tipo) return false;
    if (filtros.lei === 'com' && !temLei(l)) return false;
    if (filtros.lei === 'sem' && temLei(l)) return false;
    if (filtros.lei === 'conferir' && !aConferir(l)) return false;
    if (filtros.lei === 'transcricao' && !soTranscricao(l)) return false;
    if (filtros.cad) {
      const p = pendencias(l);
      if (filtros.cad === 'incompleto' && !p.length) return false;
      if (filtros.cad === 'completo' && p.length) return false;
      if (filtros.cad === 'sem_bairro' && l.bairro) return false;
      if (filtros.cad === 'sem_cep' && !p.includes('CEP próprio')) return false;
    }
    return termos.every((t) => {
      if (l._busca.includes(t)) return true;
      const dig = t.replace(/\D/g, '');
      return dig.length >= 3 && dig === t.replace(/-/g, '') && l._cep.includes(dig);
    });
  });
}

function seloLei(l) {
  if (temLei(l)) {
    const txt = l.leis.map((x) => `Lei ${esc(x.numero)}/${x.ano}`).join(', ');
    return `<span class="selo ok" title="Lei cadastrada">${ic('ok')}${txt}</span>${
      aConferir(l) ? `<span class="selo conferir" title="Vínculo a conferir: veja a observação da lei">${ic('alerta')}A conferir</span>` : ''
    }${soTranscricao(l) ? '<span class="selo transcricao" title="O PDF é uma transcrição; falta o documento original">Transcrição</span>' : ''}`;
  }
  return `<span class="selo pendente" title="Lei pendente de cadastro">${ic('pendente')}Pendente</span>
    ${l.lei_planilha ? `<span class="ref-planilha">Ref. planilha: ${esc(l.lei_planilha)}</span>` : ''}`;
}

const celulaCep = (l) =>
  !l.cep ? '<span class="vazio-celula">Não informado</span>' : l.cep === CEP_GERAL ? `${esc(l.cep)}<span class="cep-geral">CEP geral</span>` : esc(l.cep);

function paginas(atual, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, total, atual - 1, atual, atual + 1]);
  const lista = [...set].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out = [];
  lista.forEach((p, i) => {
    if (i && p - lista[i - 1] > 1) out.push('…');
    out.push(p);
  });
  return out;
}

function desenharSelecao(el) {
  const barra = el.querySelector('#t-selecao');
  if (!barra) return;
  // Descarta seleções de registros que já não existem.
  for (const id of selecionados) if (!estado.logradouros.some((l) => l.id === id)) selecionados.delete(id);
  const total = filtrar().length;
  barra.hidden = !selecionados.size;
  barra.innerHTML = `<strong>${fmtNum(selecionados.size)}</strong> selecionado(s)
    ${selecionados.size < total ? `<button class="btn btn-pequeno btn-fantasma" data-sel-acao="todos">Selecionar todos os ${fmtNum(total)} filtrados</button>` : ''}
    <span class="barra-selecao-acoes">
      <button class="btn btn-pequeno btn-primario" data-sel-acao="editar">${ic('editar')}Definir bairro / CEP</button>
      <button class="btn btn-pequeno btn-fantasma" data-sel-acao="limpar">${ic('fechar')}Limpar seleção</button>
    </span>`;
  const cab = el.querySelector('#sel-pagina');
  if (cab) {
    const caixas = [...el.querySelectorAll('#t-corpo input[data-sel]')];
    const marcadas = caixas.filter((c) => c.checked).length;
    cab.checked = caixas.length > 0 && marcadas === caixas.length;
    cab.indeterminate = marcadas > 0 && marcadas < caixas.length;
  }
}

function desenharTabela(el) {
  const lista = ordenar(filtrar());
  const corpo = el.querySelector('#t-corpo');
  const total = estado.logradouros.length;
  const nPag = Math.max(1, Math.ceil(lista.length / porPagina));
  if (pagina > nPag) pagina = nPag;
  gravarEndereco();
  atualizarCabecalho(el);
  const ini = (pagina - 1) * porPagina;
  const fatia = lista.slice(ini, ini + porPagina);
  const termos = fold(filtros.q).split(' ').filter((t) => t.length >= 2);
  const logado = pode('logradouros');
  const colunas = logado ? 6 : 5;

  el.querySelector('#f-resumo').innerHTML = lista.length
    ? `Exibindo <strong>${fmtNum(ini + 1)}–${fmtNum(ini + fatia.length)}</strong> de <strong>${fmtNum(lista.length)}</strong>${lista.length !== total ? ` (filtrados de ${fmtNum(total)})` : ''}`
    : `Nenhum resultado`;
  el.querySelector('.exportar').hidden = !lista.length || !pode('exportar');
  el.querySelector('#t-paginas').innerHTML =
    nPag > 1
      ? `<button data-pag="${pagina - 1}" ${pagina === 1 ? 'disabled' : ''} aria-label="Página anterior">${ic('anterior', 'icone-sm')}</button>
        ${paginas(pagina, nPag).map((p) => (p === '…' ? '<span class="reticencias">…</span>' : `<button data-pag="${p}" ${p === pagina ? 'aria-current="page"' : ''}>${p}</button>`)).join('')}
        <button data-pag="${pagina + 1}" ${pagina === nPag ? 'disabled' : ''} aria-label="Próxima página">${ic('proximo', 'icone-sm')}</button>`
      : '';

  if (!lista.length) {
    corpo.innerHTML = `<tr><td colspan="${colunas}" class="sem-resultados">${ic('busca')}Nenhum logradouro encontrado com os filtros atuais.</td></tr>`;
    desenharSelecao(el);
    return;
  }
  const contagem = new Map();
  lista.forEach((l) => contagem.set(nomeBairro(l), (contagem.get(nomeBairro(l)) || 0) + 1));
  let html = '';
  let bairroAtual = null;
  fatia.forEach((l) => {
    const b = nomeBairro(l);
    // Cabeçalho de cada bairro (a lista é sempre agrupada por bairro).
    if (b !== bairroAtual) {
      bairroAtual = b;
      html += `<tr class="grupo"><td colspan="${colunas}">${esc(b)} <span class="num">· ${fmtNum(contagem.get(b))}</span></td></tr>`;
    }
    const falta = pendencias(l);
    html += `<tr data-id="${l.id}"${selecionados.has(l.id) ? ' class="selecionada"' : ''}>
      ${logado ? `<td class="c-sel"><input type="checkbox" data-sel="${l.id}" ${selecionados.has(l.id) ? 'checked' : ''} aria-label="Selecionar ${esc(l.nome)}"></td>` : ''}
      <td class="c-nome"><button class="link-logr" data-acao="ver">${destacar(l.nome, termos)}</button>
        <div class="tipo">${esc(l.tipo)}${falta.length ? ` <span class="selo incompleto" title="Falta: ${esc(falta.join(' e '))}">${ic('alerta')}Incompleto</span>` : ''}</div></td>
      <td class="c-bairro" data-rot="Bairro">${
        filtros.bairro
          ? l.bairro ? destacar(l.bairro, termos) : '<span class="vazio-celula">Não informado</span>'
          : `<button class="link-bairro" data-acao="bairro" title="Filtrar por ${esc(b)}">${l.bairro ? destacar(l.bairro, termos) : '<span class="vazio-celula">Não informado</span>'}</button>`
      }</td>
      <td class="cep" data-rot="CEP">${celulaCep(l)}</td>
      <td>${seloLei(l)}</td>
      <td class="acoes">
        <button class="icone-btn" data-acao="ver" title="Ver detalhes" aria-label="Ver detalhes de ${esc(l.nome)}">${ic('olho')}</button>
        ${logado ? `<button class="icone-btn" data-acao="editar" title="Editar" aria-label="Editar ${esc(l.nome)}">${ic('editar')}</button>` : ''}
        ${pode('excluir') ? `<button class="icone-btn perigo" data-acao="excluir" title="Excluir" aria-label="Excluir ${esc(l.nome)}">${ic('lixo')}</button>` : ''}
      </td></tr>`;
  });
  corpo.innerHTML = html;
  corpo.querySelectorAll('input[data-sel]').forEach((c) => c.addEventListener('change', () => c.closest('tr').classList.toggle('selecionada', c.checked)));
  desenharSelecao(el);
}

/* ================================================================== */
/* Exportação e edição em massa                                        */
/* ================================================================== */

async function exportar(formato, botao) {
  const ids = filtrar().map((l) => l.id);
  if (!ids.length) return;
  ocupado(botao, true, 'Gerando…');
  try {
    const r = await fetch('/api/exportar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ ids, formato }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Falha ao exportar.');
    const nome = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || `logradouros.${formato}`;
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: nome });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`${fmtNum(ids.length)} logradouro(s) exportado(s).`);
  } catch (err) {
    toast(err.message, 'erro');
  } finally {
    ocupado(botao, false);
  }
}

async function editarEmMassa() {
  if (!(await exigirLogin())) return;
  const ids = [...selecionados];
  const nomes = estado.logradouros.filter((l) => selecionados.has(l.id)).map((l) => l.nome);
  abrirModal({
    titulo: 'Definir bairro / CEP',
    html: `<form novalidate>
      <div class="alerta info">${ic('info')}<span>Será aplicado a <strong>${fmtNum(ids.length)}</strong> logradouro(s): ${esc(nomes.slice(0, 5).join(', '))}${nomes.length > 5 ? ` e mais ${fmtNum(nomes.length - 5)}` : ''}.</span></div>
      <div class="campo-bloco"><label class="rotulo" for="m-bairro">Bairro <span class="opcional">(deixe vazio para não alterar)</span></label>
        <input class="campo" id="m-bairro" name="bairro" maxlength="100" list="m-bairros" autocomplete="off">
        <datalist id="m-bairros">${bairros().map((b) => `<option value="${esc(b)}">`).join('')}</datalist></div>
      <div class="campo-bloco"><label class="rotulo" for="m-cep">CEP <span class="opcional">(deixe vazio para não alterar)</span></label>
        <input class="campo num" id="m-cep" name="cep" inputmode="numeric" maxlength="9" placeholder="00000-000"></div>
      <p class="ajuda">Os valores informados substituem os atuais em todos os logradouros selecionados. Leis e demais dados não são alterados.</p>
      <button type="submit" hidden></button></form>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="m-ok">Aplicar</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#m-ok');
      const cep = m.querySelector('#m-cep');
      cep.addEventListener('input', () => {
        const d = cep.value.replace(/\D/g, '').slice(0, 8);
        cep.value = d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d;
      });
      const enviar = async (e) => {
        e?.preventDefault();
        const bairro = m.querySelector('#m-bairro').value.trim();
        const c = cep.value.trim();
        if (!bairro && !c) return mostrarErro(form, 'Informe o bairro e/ou o CEP.');
        if (c && c.replace(/\D/g, '').length !== 8) return mostrarErro(form, 'CEP inválido. Informe 8 dígitos (ex.: 88210-000).');
        const ok = await confirmar({
          titulo: 'Confirmar edição em massa',
          mensagem: `Aplicar ${[bairro && `bairro <strong>${esc(bairro)}</strong>`, c && `CEP <strong>${esc(c)}</strong>`].filter(Boolean).join(' e ')} a <strong>${fmtNum(ids.length)}</strong> logradouro(s)?`,
          botao: 'Aplicar',
        });
        if (!ok) return;
        ocupado(btn, true);
        try {
          const r = await api('/api/logradouros/em-massa', { method: 'POST', body: { ids, bairro, cep: c } });
          selecionados.clear();
          fechar();
          await carregarDados();
          notificar();
          toast(`${fmtNum(r.atualizados)} logradouro(s) atualizado(s).`);
        } catch (err) {
          mostrarErro(form, err.message);
          ocupado(btn, false);
        }
      };
      form.addEventListener('submit', enviar);
      btn.addEventListener('click', enviar);
    },
  });
}

/* ================================================================== */
/* Detalhes                                                           */
/* ================================================================== */

export function renderDetalhe(el, id) {
  const l = estado.logradouros.find((x) => x.id === id);
  if (!l) {
    el.innerHTML = `<a class="voltar" href="${esc(enderecoLista())}">${ic('voltar')}Logradouros</a>
      <div class="cartao"><div class="sem-resultados">${ic('alerta')}Logradouro não encontrado. Ele pode ter sido excluído.</div></div>`;
    return;
  }
  const editaLogr = pode('logradouros');
  const editaLeis = pode('leis');
  const status = temLei(l)
    ? `<span class="selo ok">${ic('ok')}Lei cadastrada</span>`
    : `<span class="selo pendente">${ic('pendente')}Lei pendente</span>`;
  const complementares = [
    ['Código', l.codigo],
    ['Lei indicada na planilha', l.lei_planilha],
    ['Metragem', l.metragem],
    ['Inscrição', l.inscricao],
  ];

  const emissao = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  el.innerHTML = `
    <div class="impressao-cab" aria-hidden="true"><img src="img/porto-belo.svg" alt="">
      <div><strong>Prefeitura Municipal de Porto Belo</strong><span>Portal de Logradouros · Ficha do logradouro</span></div></div>
    <a class="voltar" href="${esc(enderecoLista())}">${ic('voltar')}Logradouros</a>
    <div class="cabecalho">
      <div><h1>${esc(l.nome)}</h1>
        <div class="etiquetas">
          <span class="etiqueta">${ic('placa')}${esc(l.tipo)}</span>
          <span class="etiqueta">${ic('pin')}${l.bairro ? esc(l.bairro) : 'Bairro não informado'}</span>
          ${status}
        </div></div>
      <div class="cabecalho-acoes">
        <button class="btn" id="d-imprimir">${ic('doc')}Imprimir ficha</button>
        ${editaLogr ? `<button class="btn" id="d-editar">${ic('editar')}Editar</button>` : ''}
        ${pode('excluir') ? `<button class="btn btn-perigo" id="d-excluir">${ic('lixo')}Excluir</button>` : ''}
      </div>
    </div>
    <div class="detalhe-grid">
      <div class="coluna">
        <section class="cartao">
          <div class="cartao-cab"><h2>${ic('pin')}Informações do logradouro</h2></div>
          <div class="cartao-corpo">
            <dl class="campos">
              <dt>Nome</dt><dd>${esc(l.nome)}</dd>
              <dt>Tipo</dt><dd>${esc(l.tipo)}</dd>
              <dt>Bairro</dt><dd>${ni(l.bairro)}</dd>
              <dt>CEP</dt><dd class="num">${ni(l.cep)}${l.cep === CEP_GERAL ? ' <span class="nao-informado">(CEP geral)</span>' : ''}</dd>
            </dl>
            <div class="subtitulo-secao">Dados complementares da planilha</div>
            <dl class="campos">${complementares.map(([k, v]) => `<dt>${k}</dt><dd>${ni(v)}</dd>`).join('')}</dl>
          </div>
        </section>
        <section class="cartao">
          <div class="cartao-cab"><h2>${ic('notas')}Observações</h2>
            ${editaLogr ? `<button class="btn btn-pequeno btn-fantasma" id="d-obs">${ic('editar')}Editar</button>` : ''}</div>
          <div class="cartao-corpo">
            ${l.observacoes ? `<p class="observacoes-texto">${esc(l.observacoes)}</p>` : '<p class="observacoes-texto nao-informado">Nenhuma observação registrada.</p>'}
          </div>
        </section>
        ${estado.usuario?.admin ? `<section class="cartao cartao-historico">
          <div class="cartao-cab"><h2>${ic('historico')}Histórico</h2></div>
          <div class="cartao-corpo" id="d-historico"><p class="hist-nota">Carregando…</p></div>
        </section>` : ''}
      </div>
      <section class="cartao">
        <div class="cartao-cab"><div><h2>${ic('lei')}Legislação municipal</h2><p>Cadastro manual da lei de denominação.</p></div>
          ${editaLeis && l.leis.length ? `<button class="btn btn-pequeno btn-primario" id="d-nova-lei">${ic('mais')}Adicionar lei</button>` : ''}</div>
        <div class="cartao-corpo" id="d-leis">
          ${l.leis.length ? l.leis.map((x) => cartaoLei(x)).join('') : `<div class="vazio-bloco">${ic('doc')}
            <strong>Nenhuma lei cadastrada</strong>
            ${l.lei_planilha ? `A planilha de origem indica: <b>${esc(l.lei_planilha)}</b>.` : 'Cadastre a lei com o PDF, o link ou ambos.'}
            ${editaLeis ? `<div><button class="btn btn-primario" id="d-nova-lei">${ic('mais')}Cadastrar lei</button></div>` : ''}</div>`}
        </div>
      </section>
    </div>
    <p class="impressao-rodape">Emitido em ${esc(emissao)} pelo Portal de Logradouros da Prefeitura Municipal de Porto Belo.</p>`;

  if (estado.usuario?.admin) historicoResumo(el.querySelector('#d-historico'), 'logradouro', l.id);
  el.querySelector('#d-imprimir').onclick = () => window.print();
  el.querySelector('#d-editar')?.addEventListener('click', () => formLogradouro(l));
  el.querySelector('#d-obs')?.addEventListener('click', () => formObservacoes(l));
  el.querySelector('#d-nova-lei')?.addEventListener('click', () => formLei(l));
  el.querySelector('#d-excluir')?.addEventListener('click', () => excluirLogradouro(l, true));
  el.querySelector('#d-leis').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lei]');
    if (!b) return;
    const lei = l.leis.find((x) => x.id === Number(b.dataset.lei));
    if (b.dataset.acao === 'pdf') visualizarPdf(lei);
    if (b.dataset.acao === 'editar') formLei(l, lei);
    if (b.dataset.acao === 'excluir') excluirLei(l, lei);
  });
}

function cartaoLei(x) {
  return `<div class="lei-item">
    <div class="lei-topo">
      <div class="lei-titulo"><span class="lei-icone">${ic('lei')}</span>
        <div><div class="lei-nome">Lei nº ${esc(x.numero)}/${x.ano}</div>
        <div class="lei-meta">Atualizada em ${esc(formatarData(x.updated_at))}</div>
        ${leiAConferir(x) ? `<span class="selo conferir">${ic('alerta')}A conferir</span>` : ''}${x.transcricao ? '<span class="selo transcricao" title="Falta o documento original">Transcrição</span>' : ''}</div></div>
      <div>${pode('leis') ? `<button class="icone-btn" data-lei="${x.id}" data-acao="editar" title="Editar lei" aria-label="Editar lei">${ic('editar')}</button>` : ''}
        ${pode('excluir') ? `<button class="icone-btn perigo" data-lei="${x.id}" data-acao="excluir" title="Excluir lei" aria-label="Excluir lei">${ic('lixo')}</button>` : ''}</div>
    </div>
    ${x.observacoes ? `<p class="lei-obs">${esc(x.observacoes)}</p>` : ''}
    <div class="lei-docs">
      ${x.tem_pdf ? `<button class="btn btn-pequeno" data-lei="${x.id}" data-acao="pdf">${ic('olho')}Visualizar PDF</button>
        <a class="btn btn-pequeno" href="/api/leis/${x.id}/pdf?download=1" download>${ic('baixar')}Baixar <span class="lei-meta">(${fmtBytes(x.pdf_tamanho || 0)})</span></a>` : ''}
      ${x.link ? `<a class="btn btn-pequeno" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${ic('externo')}Abrir link externo</a>` : ''}
    </div>
    <p class="so-impressao lei-meta">${x.tem_pdf ? 'PDF anexado no sistema. ' : ''}${x.link ? 'Publicação: ' + esc(x.link) : ''}</p>
  </div>`;
}

const formatarData = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(s || '');
  return m ? `${m[3]}/${m[2]}/${m[1]} às ${m[4]}:${m[5]}` : s || '';
};

function visualizarPdf(lei) {
  abrirModal({
    titulo: `Lei nº ${lei.numero}/${lei.ano} — ${lei.pdf_nome || 'PDF'}`,
    classe: 'pdf',
    html: `<iframe class="visor-pdf" src="/api/leis/${lei.id}/pdf" title="PDF da Lei ${esc(lei.numero)}/${lei.ano}"></iframe>`,
    rodape: `<a class="btn" href="/api/leis/${lei.id}/pdf" target="_blank" rel="noopener">${ic('externo')}Abrir em nova aba</a>
             <a class="btn btn-primario" href="/api/leis/${lei.id}/pdf?download=1" download>${ic('baixar')}Baixar PDF</a>`,
    aoAbrir: (m) => (m.querySelector('.modal-corpo').style.padding = '0'),
  });
}

/* ================================================================== */
/* Cadastro e edição de logradouro                                     */
/* ================================================================== */

const corpoLogradouro = (l, extra = {}) => ({
  nome: l.nome, tipo: l.tipo, bairro: l.bairro, cep: l.cep, codigo: l.codigo, metragem: l.metragem,
  inscricao: l.inscricao, lei_planilha: l.lei_planilha, observacoes: l.observacoes, ...extra,
});

async function formObservacoes(l) {
  if (!(await exigirLogin())) return;
  abrirModal({
    titulo: 'Observações',
    html: `<form novalidate><div class="alerta info">${ic('pin')}<span>${esc(l.nome)}</span></div>
      <label class="rotulo" for="o-texto">Informações complementares <span class="opcional">(até 2000 caracteres)</span></label>
      <textarea class="campo" id="o-texto" name="observacoes" maxlength="2000" rows="7" autofocus>${esc(l.observacoes)}</textarea>
      <button type="submit" hidden></button></form>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="o-ok">Salvar</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#o-ok');
      const enviar = async (e) => {
        e?.preventDefault();
        ocupado(btn, true);
        try {
          const r = await api(`/api/logradouros/${l.id}`, { method: 'PUT', body: corpoLogradouro(l, { observacoes: m.querySelector('#o-texto').value, confirmarDuplicidade: true }) });
          fechar();
          atualizarLocal(r);
          toast('Observações salvas.');
        } catch (err) {
          mostrarErro(form, err.message);
          ocupado(btn, false);
        }
      };
      form.addEventListener('submit', enviar);
      btn.addEventListener('click', enviar);
    },
  });
}

export async function formLogradouro(l) {
  if (!(await exigirLogin())) return;
  const editar = !!l;
  const v = l || {};
  const tipos = estado.tipos;
  abrirModal({
    titulo: editar ? 'Editar logradouro' : 'Cadastrar logradouro',
    classe: 'largo',
    html: `<form id="f-logr" novalidate>
      <div class="form-grid">
        <div class="inteiro"><label class="rotulo" for="g-nome">Nome completo do logradouro</label>
          <input class="campo" id="g-nome" name="nome" required maxlength="200" value="${esc(v.nome)}" placeholder="Ex.: Rua José Sancho"></div>
        <div><label class="rotulo" for="g-tipo">Tipo</label>
          <select class="campo" id="g-tipo" name="tipo">${tipos.map((t) => `<option ${t === (v.tipo || 'Rua') ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <div class="ajuda">Sugerido a partir do nome; confira.</div></div>
        <div><label class="rotulo" for="g-bairro">Bairro <span class="opcional">(opcional)</span></label>
          <input class="campo" id="g-bairro" name="bairro" maxlength="100" list="lista-bairros" value="${esc(v.bairro)}" placeholder="Não informado">
          <datalist id="lista-bairros">${bairros().map((b) => `<option value="${esc(b)}">`).join('')}</datalist></div>
        <div><label class="rotulo" for="g-cep">CEP <span class="opcional">(opcional)</span></label>
          <input class="campo num" id="g-cep" name="cep" inputmode="numeric" maxlength="9" value="${esc(v.cep)}" placeholder="00000-000"></div>
        <div><label class="rotulo" for="g-codigo">Código <span class="opcional">(opcional)</span></label>
          <input class="campo" id="g-codigo" name="codigo" maxlength="30" value="${esc(v.codigo)}"></div>
        <div><label class="rotulo" for="g-metragem">Metragem <span class="opcional">(opcional)</span></label>
          <input class="campo" id="g-metragem" name="metragem" maxlength="50" value="${esc(v.metragem)}"></div>
        <div><label class="rotulo" for="g-inscricao">Inscrição <span class="opcional">(opcional)</span></label>
          <input class="campo" id="g-inscricao" name="inscricao" maxlength="50" value="${esc(v.inscricao)}"></div>
        <div class="inteiro"><label class="rotulo" for="g-lei-planilha">Lei indicada na planilha <span class="opcional">(referência; não altera a situação da lei)</span></label>
          <input class="campo" id="g-lei-planilha" name="lei_planilha" maxlength="100" value="${esc(v.lei_planilha)}"></div>
        <div class="inteiro"><label class="rotulo" for="g-obs">Observações <span class="opcional">(opcional)</span></label>
          <textarea class="campo" id="g-obs" name="observacoes" maxlength="2000">${esc(v.observacoes)}</textarea></div>
      </div><button type="submit" hidden></button></form>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="g-ok">${editar ? 'Salvar alterações' : 'Cadastrar'}</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#g-ok');
      const nome = m.querySelector('#g-nome');
      const tipo = m.querySelector('#g-tipo');
      const cep = m.querySelector('#g-cep');
      let tipoManual = editar;
      tipo.addEventListener('change', () => (tipoManual = true));
      nome.addEventListener('input', () => {
        if (tipoManual) return;
        const p = fold(nome.value.split(' ')[0]);
        const hit = tipos.find((t) => fold(t) === p) || (p === 'av' ? 'Avenida' : null);
        if (hit) tipo.value = hit;
      });
      cep.addEventListener('input', () => {
        const d = cep.value.replace(/\D/g, '').slice(0, 8);
        cep.value = d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d;
      });
      const enviar = async (e, confirmarDuplicidade = false) => {
        e?.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        form.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
        if (!d.nome.trim()) {
          nome.setAttribute('aria-invalid', 'true');
          return mostrarErro(form, 'Informe o nome do logradouro.');
        }
        if (d.cep && d.cep.replace(/\D/g, '').length !== 8) {
          cep.setAttribute('aria-invalid', 'true');
          return mostrarErro(form, 'CEP inválido. Informe 8 dígitos (ex.: 88210-000).');
        }
        ocupado(btn, true);
        try {
          const r = await api(editar ? `/api/logradouros/${l.id}` : '/api/logradouros', {
            method: editar ? 'PUT' : 'POST',
            body: { ...d, confirmarDuplicidade },
          });
          fechar();
          atualizarLocal(r);
          toast(editar ? 'Logradouro atualizado.' : 'Logradouro cadastrado.');
          if (!editar) location.hash = '#/logradouros/' + r.id;
        } catch (err) {
          ocupado(btn, false);
          if (err.status === 409 && err.dados?.duplicidade) {
            const ok = await confirmar({
              titulo: 'Possível duplicidade',
              mensagem: `${esc(err.message)} Deseja salvar mesmo assim?`,
              botao: 'Salvar mesmo assim',
            });
            if (ok) return enviar(null, true);
            return;
          }
          mostrarErro(form, err.message);
        }
      };
      form.addEventListener('submit', enviar);
      btn.addEventListener('click', (e) => enviar(e));
    },
  });
}

async function excluirLogradouro(l, voltar = false) {
  if (!(await exigirLogin())) return;
  const nLeis = l.leis.length;
  const ok = await confirmar({
    titulo: 'Excluir logradouro',
    mensagem: `Excluir <strong>${esc(l.nome)}</strong>${l.bairro ? ' (' + esc(l.bairro) + ')' : ''}?
      ${nLeis ? `<br><br>As <strong>${nLeis} lei(s)</strong> vinculadas e seus PDFs também serão excluídos.` : ''}
      <br><br>Esta ação não pode ser desfeita.`,
    botao: 'Excluir',
    perigo: true,
  });
  if (!ok) return;
  try {
    await api('/api/logradouros/' + l.id, { method: 'DELETE' });
    removerLocal(l.id);
    toast('Logradouro excluído.');
    if (voltar) location.hash = '#/logradouros';
  } catch (err) {
    toast(err.message, 'erro');
  }
}

/* ================================================================== */
/* Área de upload com arrastar e soltar                                */
/* ================================================================== */

/**
 * Transforma um <div class="dropzone"> com <input type=file> em área de arrastar e soltar.
 * `validar(arquivo)` devolve mensagem de erro ou null. Retorna { arquivo(), limpar() }.
 */
function montarDropzone(zona, lista, { validar, aoMudar } = {}) {
  const input = zona.querySelector('input[type=file]');
  let atual = null;
  const desenhar = () => {
    lista.innerHTML = atual
      ? `<div class="arquivo-item"><span class="icone-doc">${ic('doc')}</span>
          <span class="nome">${esc(atual.name)}<small>${fmtBytes(atual.size)} · será enviado ao salvar</small></span>
          <button type="button" class="icone-btn" data-remover aria-label="Remover arquivo selecionado">${ic('fechar')}</button></div>`
      : '';
    lista.querySelector('[data-remover]')?.addEventListener('click', () => definir(null));
    aoMudar?.(atual);
  };
  const definir = (f) => {
    zona.removeAttribute('aria-invalid');
    if (f && validar) {
      const erro = validar(f);
      if (erro) {
        zona.setAttribute('aria-invalid', 'true');
        toast(erro, 'erro');
        f = null;
      }
    }
    atual = f;
    input.value = '';
    desenhar();
  };
  input.addEventListener('change', () => definir(input.files[0] || null));
  ['dragenter', 'dragover'].forEach((ev) =>
    zona.addEventListener(ev, (e) => {
      e.preventDefault();
      zona.classList.add('ativo');
    })
  );
  ['dragleave', 'drop'].forEach((ev) => zona.addEventListener(ev, () => zona.classList.remove('ativo')));
  zona.addEventListener('drop', (e) => {
    e.preventDefault();
    definir(e.dataTransfer.files[0] || null);
  });
  return { arquivo: () => atual, limpar: () => definir(null) };
}

/* ================================================================== */
/* Leis (cadastro manual)                                              */
/* ================================================================== */

export async function formLei(l, lei) {
  if (!(await exigirLogin())) return;
  const editar = !!lei;
  let numero = lei?.numero || '';
  let ano = lei?.ano || '';
  let preenchido = false;
  if (!editar && !l.leis.length && l.lei_planilha) {
    const m = /^\s*(\d[\d.]*)\s*\/\s*(\d{4})\s*$/.exec(l.lei_planilha);
    if (m) {
      numero = m[1];
      ano = m[2];
      preenchido = true;
    }
  }
  const anoAtual = new Date().getFullYear();
  const MAX = 25 * 1024 * 1024;
  abrirModal({
    titulo: editar ? `Editar Lei nº ${lei.numero}/${lei.ano}` : 'Cadastrar lei municipal',
    classe: 'largo',
    html: `<form id="f-lei" novalidate>
      <div class="alerta info">${ic('pin')}<span>${esc(l.nome)}</span></div>
      ${preenchido ? `<div class="alerta aviso">${ic('info')}<span>Número e ano pré-preenchidos com a referência da planilha (${esc(l.lei_planilha)}). Confira com o documento antes de salvar.</span></div>` : ''}
      <div class="form-grid">
        <div><label class="rotulo" for="lei-numero">Número da lei</label>
          <input class="campo" id="lei-numero" name="numero" required maxlength="30" value="${esc(numero)}" placeholder="Ex.: 1323"></div>
        <div><label class="rotulo" for="lei-ano">Ano da lei</label>
          <input class="campo num" id="lei-ano" name="ano" required inputmode="numeric" maxlength="4" value="${esc(ano)}" placeholder="Ex.: 2004"></div>
        <div class="inteiro"><span class="rotulo" id="lei-pdf-rot">Documento PDF</span>
          ${editar && lei.tem_pdf ? `<div class="arquivo-item" id="pdf-atual" style="margin:0 0 8px"><span class="icone-doc">${ic('doc')}</span>
            <span class="nome">${esc(lei.pdf_nome || 'documento.pdf')}<small>PDF atual · ${fmtBytes(lei.pdf_tamanho || 0)}</small></span>
            <label class="check"><input type="checkbox" name="remover_pdf" value="1"> Remover</label></div>` : ''}
          <div class="dropzone" id="lei-zona">
            <span class="dropzone-icone">${ic('arquivo-up')}</span>
            <strong>Arraste o PDF aqui ou <span>clique para selecionar</span></strong>
            <small>${editar && lei.tem_pdf ? 'Um novo arquivo substitui o PDF atual · ' : ''}Somente PDF, até 25 MB</small>
            <input type="file" id="lei-pdf" accept="application/pdf,.pdf" aria-labelledby="lei-pdf-rot">
          </div>
          <div id="lei-arquivo"></div></div>
        <div class="inteiro"><label class="rotulo" for="lei-link">Link externo da legislação</label>
          <input class="campo" id="lei-link" name="link" type="url" maxlength="1000" value="${esc(lei?.link)}" placeholder="https://">
          <div class="ajuda">Informe o PDF, o link ou ambos.</div></div>
        <div class="inteiro"><label class="rotulo" for="lei-obs">Observações <span class="opcional">(opcional)</span></label>
          <textarea class="campo" id="lei-obs" name="observacoes" maxlength="2000">${esc(lei?.observacoes)}</textarea></div>
      </div><button type="submit" hidden></button></form>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="lei-ok">${editar ? 'Salvar alterações' : 'Cadastrar lei'}</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#lei-ok');
      const $ = (s) => m.querySelector(s);
      const remover = form.querySelector('[name=remover_pdf]');
      remover?.addEventListener('change', () => $('#pdf-atual').classList.toggle('removido', remover.checked));
      const zona = montarDropzone($('#lei-zona'), $('#lei-arquivo'), {
        validar: (f) =>
          !/\.pdf$/i.test(f.name) && f.type !== 'application/pdf' ? 'Selecione um arquivo PDF.' : f.size > MAX ? 'O PDF excede o limite de 25 MB.' : null,
        aoMudar: (f) => {
          if (f && remover) {
            remover.checked = false;
            $('#pdf-atual').classList.remove('removido');
          }
        },
      });
      const enviar = async (e, confirmarRepetida = false) => {
        e?.preventDefault();
        form.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
        const erro = (campo, msg) => {
          $(campo).setAttribute('aria-invalid', 'true');
          $(campo).querySelector?.('input')?.focus?.();
          if ($(campo).focus) $(campo).focus();
          mostrarErro(form, msg);
        };
        const num = $('#lei-numero').value.trim();
        const an = Number($('#lei-ano').value.trim());
        const arq = zona.arquivo();
        const link = $('#lei-link').value.trim();
        const pdfFinal = !!arq || (editar && lei.tem_pdf && !remover?.checked);
        if (!num || !/\d/.test(num)) return erro('#lei-numero', 'Informe o número da lei.');
        if (!Number.isInteger(an) || an < 1800 || an > anoAtual) return erro('#lei-ano', `Informe um ano válido (até ${anoAtual}).`);
        if (link && !/^https?:\/\/\S+\.\S+/i.test(link)) return erro('#lei-link', 'Link inválido. Use um endereço completo iniciando com http:// ou https://.');
        if (!pdfFinal && !link) return erro('#lei-zona', 'Anexe o PDF da lei, informe o link externo ou ambos.');
        const fd = new FormData(form);
        if (arq) fd.set('pdf', arq, arq.name);
        if (confirmarRepetida) fd.set('confirmar_repetida', '1');
        ocupado(btn, true);
        try {
          await api(editar ? `/api/leis/${lei.id}` : `/api/logradouros/${l.id}/leis`, { method: editar ? 'PUT' : 'POST', form: fd });
          const atual = await api('/api/logradouros/' + l.id);
          fechar();
          atualizarLocal(atual);
          toast(editar ? 'Lei atualizada.' : 'Lei cadastrada. Situação atualizada para "Lei cadastrada".');
        } catch (err) {
          ocupado(btn, false);
          if (err.status === 409 && err.dados?.repetida) {
            const ok = await confirmar({ titulo: 'Lei repetida', mensagem: `${esc(err.message)} Deseja salvar mesmo assim?`, botao: 'Salvar mesmo assim' });
            if (ok) enviar(null, true);
            return;
          }
          mostrarErro(form, err.message);
        }
      };
      form.addEventListener('submit', (e) => enviar(e));
      btn.addEventListener('click', (e) => enviar(e));
    },
  });
}

export async function excluirLei(l, lei) {
  if (!(await exigirLogin())) return;
  const ok = await confirmar({
    titulo: 'Excluir lei',
    mensagem: `Excluir a <strong>Lei nº ${esc(lei.numero)}/${lei.ano}</strong> de ${esc(l.nome)}?
      ${lei.tem_pdf ? '<br>O PDF anexado também será excluído.' : ''}<br><br>Esta ação não pode ser desfeita.`,
    botao: 'Excluir lei',
    perigo: true,
  });
  if (!ok) return;
  try {
    await api('/api/leis/' + lei.id, { method: 'DELETE' });
    atualizarLocal(await api('/api/logradouros/' + l.id));
    toast('Lei excluída.');
  } catch (err) {
    toast(err.message, 'erro');
  }
}

/* ================================================================== */
/* Importação de planilhas                                             */
/* ================================================================== */

const ROTULOS = { codigo: 'Código', tipo: 'Tipo', bairro: 'Bairro', cep: 'CEP', lei_planilha: 'Lei (planilha)', metragem: 'Metragem', inscricao: 'Inscrição', observacoes: 'Observações', nome: 'Nome' };

async function importar() {
  if (!(await exigirLogin())) return;
  abrirModal({
    titulo: 'Importar planilha',
    classe: 'largo',
    html: `<div id="imp">
      <ul class="dicas">
        <li>Formatos: Excel (.xlsx, .xls) ou CSV. Antes de gravar, será exibida uma prévia.</li>
        <li>Colunas reconhecidas: <strong>logradouro</strong> (obrigatória), tipo, bairro, CEP, lei, código, metragem, inscrição, observações.</li>
        <li>Nenhum registro é excluído, campos vazios não apagam dados e as leis cadastradas são preservadas.</li>
      </ul>
      <div class="dropzone" id="imp-zona">
        <span class="dropzone-icone">${ic('planilha')}</span>
        <strong>Arraste a planilha aqui ou <span>clique para selecionar</span></strong>
        <small>.xlsx, .xls ou .csv · até 15 MB</small>
        <input type="file" id="imp-arq" aria-label="Selecionar planilha" accept=".xlsx,.xls,.csv,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv">
      </div>
      <div id="imp-arquivo"></div>
      <div id="imp-hist" style="margin-top:16px"></div>
    </div>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="imp-ok">Gerar prévia</button>`,
    aoAbrir: (m, fechar) => {
      const btn = m.querySelector('#imp-ok');
      const corpo = m.querySelector('#imp');
      let previa = null;
      const zona = montarDropzone(m.querySelector('#imp-zona'), m.querySelector('#imp-arquivo'), {
        validar: (f) => (!/\.(xlsx|xls|csv|ods)$/i.test(f.name) ? 'Selecione uma planilha .xlsx, .xls ou .csv.' : f.size > 15 * 1024 * 1024 ? 'A planilha excede 15 MB.' : null),
      });
      api('/api/importacao/historico')
        .then((h) => {
          if (!h.length) return;
          m.querySelector('#imp-hist').innerHTML = `<details class="lista-import"><summary>Histórico de importações e atualizações (${h.length})</summary><div class="itens">
            ${h.map((x) => `<div class="linha">${esc(formatarData(x.created_at))} — ${esc(x.arquivo)} <span class="det">por ${esc(x.usuario)}: ${x.novos} novos, ${x.atualizados} atualizados, ${x.inalterados} inalterados, ${x.ignorados} ignorados</span></div>`).join('')}
          </div></details>`;
        })
        .catch(() => {});

      btn.addEventListener('click', async () => {
        if (!previa) {
          const arq = zona.arquivo();
          if (!arq) return mostrarErro(corpo, 'Selecione uma planilha.');
          const fd = new FormData();
          fd.append('arquivo', arq, arq.name);
          ocupado(btn, true, 'Analisando…');
          try {
            previa = await api('/api/importacao/previa', { method: 'POST', form: fd });
            corpo.innerHTML = htmlPrevia(previa);
            ocupado(btn, false);
            const nada = !previa.novos.length && !previa.atualizados.length && !previa.duplicidades.length;
            btn.textContent = 'Confirmar importação';
            btn.disabled = nada;
            if (nada) btn.title = 'Nenhuma alteração a importar';
          } catch (err) {
            ocupado(btn, false);
            mostrarErro(corpo, err.message);
          }
          return;
        }
        const incluir = [...corpo.querySelectorAll('input[name=incluir]:checked')].map((x) => x.value);
        ocupado(btn, true, 'Importando…');
        try {
          const r = await api(`/api/importacao/${previa.token}/confirmar`, { method: 'POST', body: { incluirDuplicidades: incluir } });
          fechar();
          await carregarDados();
          notificar();
          toast(`Importação concluída: ${r.novos} novos, ${r.atualizados} atualizados, ${r.inalterados} sem alteração.`);
        } catch (err) {
          ocupado(btn, false);
          mostrarErro(corpo, err.message);
        }
      });
    },
  });
}

function htmlPrevia(p) {
  const desc = (r) =>
    `${esc(r.nome)} <span class="det">· linha ${r.linha} · ${esc(r.tipo)} · ${r.bairro ? esc(r.bairro) : 'bairro não informado'}${r.cep ? ' · ' + esc(r.cep) : ''}${r.lei_planilha ? ' · lei ' + esc(r.lei_planilha) : ''}</span>`;
  const bloco = (titulo, n, itens, aberto = false) =>
    n ? `<details class="lista-import" ${aberto ? 'open' : ''}><summary>${titulo} (${fmtNum(n)})</summary><div class="itens">${itens}</div></details>` : '';
  const item = (num, rot) => `<div class="item"><div class="num">${fmtNum(num)}</div><div class="rot">${rot}</div></div>`;
  return `
    <div class="alerta info">${ic('planilha')}<span>Arquivo <strong>${esc(p.arquivo)}</strong> · aba "${esc(p.aba)}" · ${fmtNum(p.totalLinhas)} linhas lidas ·
      colunas reconhecidas: ${p.colunas.map((c) => esc(ROTULOS[c] || c)).join(', ')}</span></div>
    <div class="resumo-import">
      ${item(p.novos.length, 'Novos')}
      ${item(p.atualizados.length, 'Atualizados')}
      ${item(p.inalterados.length, 'Sem alteração')}
      ${item(p.duplicidades.length, 'Possíveis duplicidades')}
      ${item(p.repetidasNoArquivo.length, 'Linhas repetidas')}
    </div>
    ${bloco('Possíveis duplicidades — marque as que devem ser importadas como novo registro', p.duplicidades.length,
      p.duplicidades.map((d) => `<div class="linha"><label class="check"><input type="checkbox" name="incluir" value="${d.chave}" ${d.padraoIncluir ? 'checked' : ''}> ${desc(d.registro)}</label>
        <div class="mud">${esc(d.motivo)}</div></div>`).join(''), true)}
    ${bloco('Novos registros', p.novos.length, p.novos.map((n) => `<div class="linha">${desc(n.registro)}${n.alertas.length ? `<div class="mud">${esc(n.alertas.join(' '))}</div>` : ''}</div>`).join(''))}
    ${bloco('Registros atualizados', p.atualizados.length, p.atualizados.map((a) => `<div class="linha">${esc(a.nome)} <span class="det">· linha ${a.linha}</span>
      ${a.mudancas.map((x) => `<div class="mud">${ROTULOS[x.campo] || x.campo}: <del>${x.de ? esc(x.de) : 'não informado'}</del> → <ins>${esc(x.para)}</ins></div>`).join('')}</div>`).join(''))}
    ${bloco('Linhas repetidas na planilha (ignoradas)', p.repetidasNoArquivo.length, p.repetidasNoArquivo.map((r) => `<div class="linha">Linha ${r.linha}: ${esc(r.nome)} <span class="det">idêntica à linha ${r.igualA}</span></div>`).join(''))}
    ${bloco('Avisos', p.avisos.length, p.avisos.map((a) => `<div class="linha">Linha ${a.linha}: ${esc(a.nome)}<div class="mud">${esc(a.avisos.join(' '))}</div></div>`).join(''))}
    ${!p.novos.length && !p.atualizados.length && !p.duplicidades.length ? `<div class="alerta aviso">${ic('info')}<span>Nenhuma alteração encontrada: a base já está atualizada com esta planilha.</span></div>` : ''}`;
}
