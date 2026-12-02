// Histórico: registro de auditoria (quem criou, alterou ou excluiu o quê, com antes e depois).
import { esc, ic, api, fmtNum, fmtBytes } from './util.js';
import { estado } from './estado.js';
import { CATEGORIAS } from './mapa.js';
import { METODOS } from './imoveis.js';

const ENTIDADES = { logradouro: 'Logradouro', lei: 'Lei', equipamento: 'Estabelecimento', imovel: 'Imóvel', usuario: 'Usuário' };
const ACOES = { criou: ['Criou', 'novo'], alterou: ['Alterou', 'melhoria'], excluiu: ['Excluiu', 'excluiu'] };
const CAMPOS = {
  nome: 'Nome', tipo: 'Tipo', bairro: 'Bairro', cep: 'CEP', codigo: 'Código', metragem: 'Metragem', inscricao: 'Inscrição', lei_planilha: 'Lei indicada na planilha',
  observacoes: 'Observações', numero: 'Número', ano: 'Ano', link: 'Link', pdf_nome: 'PDF', pdf_tamanho: 'Tamanho do PDF', categoria: 'Categoria', endereco: 'Endereço',
  telefone: 'Telefone', horario: 'Horário', lat: 'Latitude', lng: 'Longitude', posicao_conferida: 'Posição conferida', posicao_ajustada: 'Posição ajustada', fonte: 'Fonte',
  perimetro: 'Perímetro', metodo: 'Localização', usuario: 'Usuário', senha: 'Senha', permissoes: 'Permissões', ativo: 'Ativo', matricula: 'Matrícula', referencia: 'Referência',
};
// Detalhes internos que não ajudam quem lê.
const OCULTOS = new Set(['logradouro_id', 'pdf_arquivo', 'osm_id']);
const VAZIO = { q: '', usuario: '', entidade: '', acao: '', de: '', ate: '', id: '' };

const dataHora = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(s || '');
  return m ? `${m[3]}/${m[2]}/${m[1]} às ${m[4]}` : s || '';
};

function valor(campo, v) {
  if (v === null || v === undefined || v === '') return '<span class="nao-informado">vazio</span>';
  if (campo === 'pdf_tamanho') return fmtBytes(v);
  if (campo === 'posicao_conferida' || campo === 'posicao_ajustada' || campo === 'ativo') return v ? 'Sim' : 'Não';
  if (campo === 'categoria') return esc(CATEGORIAS[v]?.nome || v);
  if (campo === 'metodo') return esc(METODOS[v]?.curto || v);
  if (campo === 'perimetro') { try { return `${JSON.parse(v).length} vértices`; } catch { return 'desenhado'; } }
  return esc(v);
}

function htmlCampos(r) {
  if (r.campos.senha) return '<p class="hist-nota">A senha foi trocada. O histórico não guarda senhas.</p>';
  const linhas = Object.entries(r.campos).filter(([c]) => !OCULTOS.has(c));
  if (!linhas.length) return '<p class="hist-nota">O arquivo PDF foi trocado por outro de mesmo nome e tamanho.</p>';
  return `<table class="hist-campos"><thead><tr><th>Campo</th>${r.acao === 'criou' ? '<th>Valor</th>' : r.acao === 'excluiu' ? '<th>Valor excluído</th>' : '<th>Antes</th><th>Depois</th>'}</tr></thead><tbody>
    ${linhas.map(([c, { de, para }]) => `<tr><th>${esc(CAMPOS[c] || c)}</th>${r.acao === 'criou' ? `<td>${valor(c, para)}</td>` : r.acao === 'excluiu' ? `<td>${valor(c, de)}</td>` : `<td>${valor(c, de)}</td><td>${valor(c, para)}</td>`}</tr>`).join('')}</tbody></table>`;
}

function htmlItem(r) {
  const [acao, classe] = ACOES[r.acao] || [r.acao, 'novo'];
  return `<details class="hist-item"><summary>
      <span class="atu-tipo ${classe}">${acao}</span>
      <span class="hist-txt"><strong>${esc(r.rotulo)}</strong>
        <small>${ENTIDADES[r.entidade] || esc(r.entidade)} · por ${esc(r.usuario_nome)} (${esc(r.usuario)}) · ${dataHora(r.quando)}${r.origem ? ' · ' + esc(r.origem) : ''}</small></span>
      ${ic('seta-baixo', 'icone-sm')}</summary>
    <div class="hist-corpo">${htmlCampos(r)}</div></details>`;
}

const consulta = (p) => new URLSearchParams(Object.entries(p).filter(([, v]) => v)).toString();

/** Últimas alterações de um registro, na ficha dele. */
export async function historicoResumo(el, entidade, id) {
  try {
    const r = await api('/api/auditoria?' + consulta({ entidade, id, tam: 5 }));
    if (!el.isConnected) return;
    el.innerHTML = r.itens.length
      ? `<div class="hist-lista">${r.itens.map(htmlItem).join('')}</div>${r.total > r.itens.length ? `<a class="btn btn-pequeno btn-fantasma" href="#/historico?entidade=${entidade}&id=${id}">Ver as ${fmtNum(r.total)} alterações</a>` : ''}`
      : '<p class="hist-nota">Nenhuma alteração registrada.</p>';
  } catch (err) {
    if (el.isConnected) el.innerHTML = `<p class="hist-nota">${esc(err.message)}</p>`;
  }
}

let pedido = 0;
export async function renderHistorico(el, params) {
  const f = Object.fromEntries(Object.keys(VAZIO).map((k) => [k, params.get(k) || '']));
  let pag = Math.max(1, Number(params.get('pag')) || 1);
  el.innerHTML = `
    <div class="cabecalho"><div><h1>Histórico</h1><p>Quem criou, alterou ou excluiu cada registro, com o valor de antes e o de depois.</p></div></div>
    <div class="cartao">
      <div class="barra-busca" role="search"><label class="sr-only" for="h-q">Pesquisar no histórico</label>
        <div class="busca">${ic('busca')}<input class="campo" id="h-q" type="search" placeholder="Pesquisar por registro ou pessoa" value="${esc(f.q)}" autocomplete="off"></div></div>
      <div class="filtros">
        <div><label class="rotulo" for="h-usuario">Quem</label><select class="campo" id="h-usuario"><option value="">Todos</option></select></div>
        <div><label class="rotulo" for="h-entidade">Registro</label><select class="campo" id="h-entidade"><option value="">Todos</option>${Object.entries(ENTIDADES).filter(([k]) => k !== 'usuario' || estado.usuario.admin).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
        <div><label class="rotulo" for="h-acao">Ação</label><select class="campo" id="h-acao"><option value="">Todas</option>${Object.entries(ACOES).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
        <div><label class="rotulo" for="h-de">De</label><input class="campo" id="h-de" type="date" value="${esc(f.de)}"></div>
        <div><label class="rotulo" for="h-ate">Até</label><input class="campo" id="h-ate" type="date" value="${esc(f.ate)}"></div>
        <div><button class="btn btn-fantasma" id="h-limpar">${ic('limpar')}Limpar</button></div>
      </div>
      <div id="h-so" class="hist-so" hidden>${ic('info')}<span>Mostrando só um registro.</span><button class="btn btn-pequeno btn-fantasma" id="h-todos">Ver todos</button></div>
      <div class="hist-lista" id="h-lista"><div class="carregando">Carregando…</div></div>
      <div class="resumo-filtro"><span id="h-resumo" aria-live="polite"></span><nav class="paginacao" id="h-paginas" aria-label="Paginação"></nav></div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  $('#h-entidade').value = f.entidade;
  $('#h-acao').value = f.acao;

  async function buscar() {
    const meu = ++pedido;
    const qs = consulta({ ...f, pag: pag > 1 ? pag : '' });
    const hash = '#/historico' + (qs ? '?' + qs : '');
    if (location.hash !== hash) history.replaceState(null, '', hash);
    let r;
    try {
      r = await api('/api/auditoria?' + qs);
    } catch (err) {
      if (meu === pedido && el.contains($('#h-lista'))) $('#h-lista').innerHTML = `<div class="sem-resultados">${esc(err.message)}</div>`;
      return;
    }
    if (meu !== pedido || !$('#h-lista')) return; // outra busca ou outra tela
    const nPag = Math.max(1, Math.ceil(r.total / r.tam));
    if (pag > nPag) { pag = nPag; return buscar(); }
    $('#h-usuario').innerHTML = `<option value="">Todos</option>${r.usuarios.map((u) => `<option value="${esc(u.usuario)}" ${u.usuario === f.usuario ? 'selected' : ''}>${esc(u.nome)} (${esc(u.usuario)})</option>`).join('')}`;
    $('#h-so').hidden = !f.id;
    $('#h-lista').innerHTML = r.itens.length ? r.itens.map(htmlItem).join('') : `<div class="sem-resultados">${ic('historico')}${r.inicio ? 'Nenhuma alteração com os filtros atuais.' : 'Nenhuma alteração registrada ainda.'}</div>`;
    $('#h-resumo').innerHTML = `<strong>${fmtNum(r.total)}</strong> registro(s)${r.inicio ? ` · histórico desde ${dataHora(r.inicio)}` : ''}`;
    $('#h-paginas').innerHTML = nPag > 1
      ? `<button data-pag="${pag - 1}" ${pag === 1 ? 'disabled' : ''} aria-label="Página anterior">${ic('anterior', 'icone-sm')}</button><span>${fmtNum(pag)} de ${fmtNum(nPag)}</span>
        <button data-pag="${pag + 1}" ${pag === nPag ? 'disabled' : ''} aria-label="Próxima página">${ic('proximo', 'icone-sm')}</button>` : '';
  }
  const mudar = (campos) => { Object.assign(f, campos); pag = 1; buscar(); };
  let t;
  $('#h-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => mudar({ q: e.target.value.trim() }), 250); });
  for (const k of ['usuario', 'acao', 'de', 'ate']) $('#h-' + k).addEventListener('change', (e) => mudar({ [k]: e.target.value }));
  $('#h-entidade').addEventListener('change', (e) => mudar({ entidade: e.target.value, id: '' }));
  $('#h-todos').onclick = () => { $('#h-entidade').value = ''; mudar({ entidade: '', id: '' }); };
  $('#h-limpar').onclick = () => { clearTimeout(t); history.replaceState(null, '', '#/historico'); renderHistorico(el, new URLSearchParams()); };
  $('#h-paginas').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-pag]');
    if (!b || b.disabled) return;
    pag = Number(b.dataset.pag);
    buscar();
    window.scrollTo(0, 0);
  });
  buscar();
}
