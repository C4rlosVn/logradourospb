// Mapa Municipal: equipamentos públicos de Porto Belo sobre o OpenStreetMap (Leaflet).
import { esc, ic, fold, api, toast, abrirModal, confirmar, mostrarErro, ocupado, fmtNum, collator, NAO_INFORMADO } from './util.js';
import { bairros as bairrosLogradouros } from './estado.js';

export const CATEGORIAS = {
  administracao: { nome: 'Prefeitura e secretarias', cor: '#0072bc' },
  educacao: { nome: 'Escolas', cor: '#00875f' },
  infantil: { nome: 'Creches e educação infantil', cor: '#c98a00' },
  saude: { nome: 'Saúde (UBS e UPA)', cor: '#d64525' },
  social: { nome: 'Assistência social', cor: '#0097ab' },
  cultura: { nome: 'Cultura', cor: '#7a4fb8' },
  turismo: { nome: 'Turismo', cor: '#e0712b' },
  seguranca: { nome: 'Segurança e Defesa Civil', cor: '#a1281b' },
  fundacoes: { nome: 'Fundações (FAMAP e outras)', cor: '#3f6e3a' },
  outros: { nome: 'Outros', cor: '#5b6570' },
};
const CENTRO = [-27.162, -48.575];

let mapa = null;
let itens = [];
const marcadores = new Map();
const f = { q: '', cat: '', bairro: '' };
let modo = null; // { tipo: 'novo' } | { tipo: 'mover', id, original }

export function destruirMapa() {
  if (mapa) mapa.remove();
  mapa = null;
  marcadores.clear();
  modo = null;
}

const pino = (cat, extra = '') =>
  window.L.divIcon({
    className: 'pino-wrap',
    html: `<span class="pino ${extra}" style="--cor:${CATEGORIAS[cat]?.cor || '#5b6570'}">${ic('eq-' + cat)}</span>`,
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -36],
  });

const temPos = (e) => e.lat != null && e.lng != null;
const nomeBairro = (e) => e.bairro || NAO_INFORMADO;

function filtrados() {
  const termos = fold(f.q).split(' ').filter(Boolean);
  return itens.filter((e) => {
    if (f.cat && e.categoria !== f.cat) return false;
    if (f.bairro && nomeBairro(e) !== f.bairro) return false;
    const alvo = fold([e.nome, e.endereco, e.bairro, CATEGORIAS[e.categoria]?.nome].join(' '));
    return termos.every((t) => alvo.includes(t));
  });
}

export async function renderMapa(el) {
  destruirMapa();
  el.innerHTML = `
    <div class="cabecalho">
      <div><h1>Mapa Municipal</h1><p>Equipamentos públicos de Porto Belo. Clique num item da lista ou num alfinete para ver os dados.</p></div>
      <div class="cabecalho-acoes"><button class="btn btn-primario" id="m-novo">${ic('mais')}Adicionar estabelecimento</button></div>
    </div>
    <div class="mapa-layout">
      <aside class="cartao mapa-lista" aria-label="Lista de estabelecimentos">
        <div class="mapa-filtros">
          <div class="busca">${ic('busca')}<input class="campo" id="m-q" type="search" placeholder="Pesquisar estabelecimento" aria-label="Pesquisar estabelecimento"></div>
          <div class="mapa-filtros-linha">
            <select class="campo" id="m-cat" aria-label="Filtrar por categoria"><option value="">Todas as categorias</option>
              ${Object.entries(CATEGORIAS).map(([k, c]) => `<option value="${k}">${c.nome}</option>`).join('')}</select>
            <select class="campo" id="m-bairro" aria-label="Filtrar por bairro"></select>
          </div>
          <div class="mapa-resumo" id="m-resumo"></div>
        </div>
        <div class="mapa-grupos" id="m-grupos"><div class="carregando">Carregando…</div></div>
      </aside>
      <section class="cartao mapa-area">
        <div class="mapa-aviso" id="m-aviso" hidden></div>
        <div id="m-mapa" class="mapa" role="region" aria-label="Mapa de Porto Belo"></div>
      </section>
    </div>`;

  if (!window.L) {
    el.querySelector('#m-mapa').innerHTML = '<div class="sem-resultados">Não foi possível carregar o mapa.</div>';
    return;
  }
  mapa = window.L.map(el.querySelector('#m-mapa'), { zoomControl: true }).setView(CENTRO, 13);
  // Recalcula o tamanho quando a área do mapa muda (ex.: a lista lateral termina de carregar),
  // senão o centro calculado pelo Leaflet fica deslocado.
  const ro = new ResizeObserver(() => mapa?.invalidateSize({ pan: false }));
  ro.observe(mapa.getContainer());
  mapa.on('unload', () => ro.disconnect());
  const creditoOsm = '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  const osm = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    crossOrigin: 'anonymous', // permite verificar se a imagem é o aviso de bloqueio
    // A política de uso do OpenStreetMap exige o Referer nas imagens do mapa.
    referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: creditoOsm,
  });
  osm.addTo(mapa);
  // Se o OpenStreetMap devolver a imagem de "Access blocked" (faixa amarela e preta), avisa em vez de mostrar o mapa quebrado.
  const avisarBloqueio = () => {
    const a = el.querySelector('#m-aviso');
    if (!mapa || !a || !a.hidden) return;
    a.hidden = false;
    a.classList.add('erro');
    a.innerHTML = `${ic('alerta')}<span>O OpenStreetMap recusou as imagens do mapa. Os alfinetes continuam funcionando; recarregue a página com Ctrl+F5 e, se persistir, avise o suporte.</span>`;
  };
  osm.once('tileload', (e) => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const x = c.getContext('2d');
      x.drawImage(e.tile, 0, 0);
      let faixa = 0;
      for (let y = 0; y < 256; y += 8) {
        const p = x.getImageData(4, y, 1, 1).data;
        if (p[0] > 200 && p[1] > 200 && p[2] < 80) faixa++;
      }
      if (faixa > 5) avisarBloqueio();
    } catch {}
  });
  osm.once('tileerror', avisarBloqueio);
  mapa.on('click', (e) => {
    if (modo?.tipo === 'novo') {
      sairModo();
      formulario(null, e.latlng);
    }
  });

  try {
    itens = await api('/api/equipamentos');
  } catch (err) {
    el.querySelector('#m-grupos').innerHTML = `<div class="sem-resultados">${esc(err.message)}</div>`;
    return;
  }
  if (!mapa) return; // a página mudou durante o carregamento

  const $ = (s) => el.querySelector(s);
  $('#m-q').addEventListener('input', (e) => ((f.q = e.target.value), atualizar(el)));
  $('#m-cat').addEventListener('change', (e) => ((f.cat = e.target.value), atualizar(el, true)));
  $('#m-bairro').addEventListener('change', (e) => ((f.bairro = e.target.value), atualizar(el, true)));
  $('#m-cat').value = f.cat;
  $('#m-q').value = f.q;
  $('#m-novo').onclick = () => entrarModoNovo(el);
  $('#m-grupos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-eq]');
    if (b) focar(el, Number(b.dataset.eq));
  });
  $('#m-aviso').addEventListener('click', (e) => {
    const b = e.target.closest('[data-aviso]');
    if (!b) return;
    if (b.dataset.aviso === 'cancelar') cancelarModo();
    if (b.dataset.aviso === 'salvar') salvarPosicao().catch(() => {});
  });
  // Botões dentro dos painéis (popups) dos alfinetes: o Leaflet não deixa o clique subir, então liga ao abrir.
  mapa.on('popupopen', (ev) => ev.popup.getElement().addEventListener('click', (e) => {
    const b = e.target.closest('[data-pop]');
    if (!b) return;
    const eq = itens.find((x) => x.id === Number(b.dataset.id));
    if (b.dataset.pop === 'editar') formulario(eq);
    if (b.dataset.pop === 'mover') entrarModoMover(el, eq);
    if (b.dataset.pop === 'editar') mapa.closePopup();
    if (b.dataset.pop === 'conferir') salvar({ ...eq, posicao_conferida: 1 }, 'Posição confirmada.').catch(() => {});
  }));

  atualizar(el, true);
}

/** Redesenha lista e alfinetes conforme os filtros. */
function atualizar(el, enquadrar = false) {
  const sel = el.querySelector('#m-bairro');
  const listaBairros = [...new Set(itens.map(nomeBairro))].sort((a, b) => (a === NAO_INFORMADO ? 1 : b === NAO_INFORMADO ? -1 : collator.compare(a, b)));
  if (f.bairro && !listaBairros.includes(f.bairro)) f.bairro = '';
  sel.innerHTML = `<option value="">Todos os bairros</option>${listaBairros.map((b) => `<option ${b === f.bairro ? 'selected' : ''}>${esc(b)}</option>`).join('')}`;

  const lista = filtrados();
  const semPos = lista.filter((e) => !temPos(e)).length;
  const conferir = lista.filter((e) => temPos(e) && !e.posicao_conferida).length;
  el.querySelector('#m-resumo').innerHTML = `<strong>${fmtNum(lista.length)}</strong> de ${fmtNum(itens.length)} estabelecimentos
    ${conferir ? `· <span class="txt-aviso">${fmtNum(conferir)} com posição a conferir</span>` : ''}
    ${semPos ? `· <span class="txt-aviso">${fmtNum(semPos)} sem localização</span>` : ''}`;

  const grupos = Object.keys(CATEGORIAS).map((k) => [k, lista.filter((e) => e.categoria === k).sort((a, b) => collator.compare(a.nome, b.nome))]).filter(([, l]) => l.length);
  el.querySelector('#m-grupos').innerHTML = grupos.length
    ? grupos.map(([k, l]) => `
      <details class="mapa-grupo" open>
        <summary><span class="pino pino-mini" style="--cor:${CATEGORIAS[k].cor}">${ic('eq-' + k)}</span>${CATEGORIAS[k].nome}<span class="num">${l.length}</span></summary>
        ${l.map((e) => `<button type="button" class="mapa-item" data-eq="${e.id}">
            <strong>${esc(e.nome)}</strong>
            <small>${e.endereco ? esc(e.endereco) : '<span class="nao-informado">Endereço não informado</span>'}${e.bairro ? ' · ' + esc(e.bairro) : ''}</small>
            ${!temPos(e) ? `<span class="selo incompleto">${ic('alerta')}Sem localização</span>` : !e.posicao_conferida ? `<span class="selo conferir">${ic('alerta')}Posição a conferir</span>` : ''}
          </button>`).join('')}
      </details>`).join('')
    : '<div class="sem-resultados">Nenhum estabelecimento encontrado.</div>';

  // Alfinetes
  const ids = new Set(lista.map((e) => e.id));
  for (const [id, m] of marcadores) if (!ids.has(id)) (mapa.removeLayer(m), marcadores.delete(id));
  for (const e of lista) {
    if (!temPos(e)) continue;
    let m = marcadores.get(e.id);
    if (!m) {
      m = window.L.marker([e.lat, e.lng], { title: e.nome, keyboard: true }).addTo(mapa);
      marcadores.set(e.id, m);
    }
    m.setLatLng([e.lat, e.lng]).setIcon(pino(e.categoria, e.posicao_conferida ? '' : 'a-conferir'));
    m.bindPopup(() => painel(itens.find((x) => x.id === e.id)), { maxWidth: 340, minWidth: 290 });
  }
  if (enquadrar && marcadores.size) mapa.fitBounds(window.L.featureGroup([...marcadores.values()]).getBounds().pad(0.15), { maxZoom: 16 });
}

function painel(e) {
  const c = CATEGORIAS[e.categoria] || CATEGORIAS.outros;
  const linha = (rot, v) => `<dt>${rot}</dt><dd>${v ? esc(v) : '<span class="nao-informado">Não informado</span>'}</dd>`;
  return `<div class="painel-eq">
    <span class="painel-cat" style="--cor:${c.cor}">${ic('eq-' + e.categoria)}${c.nome}</span>
    <h3>${esc(e.nome)}</h3>
    ${e.posicao_conferida ? '' : `<p class="painel-aviso">${ic('alerta')}Posição vinda do OpenStreetMap, ainda não conferida.</p>`}
    <dl>${linha('Endereço', e.endereco)}${linha('Bairro', e.bairro)}${linha('CEP', e.cep)}${linha('Telefone', e.telefone)}${linha('Horário', e.horario)}${e.observacoes ? linha('Observações', e.observacoes) : ''}</dl>
    <div class="painel-acoes">
      <button type="button" class="btn btn-pequeno btn-primario" data-pop="editar" data-id="${e.id}">${ic('editar')}Editar</button>
      <button type="button" class="btn btn-pequeno" title="Reposicionar o alfinete" data-pop="mover" data-id="${e.id}">${ic('mover')}Mover</button>
      ${e.posicao_conferida ? '' : `<button type="button" class="btn btn-pequeno" title="Confirmar que a posição está correta" data-pop="conferir" data-id="${e.id}">${ic('ok')}Confirmar</button>`}
    </div></div>`;
}

function focar(el, id) {
  const e = itens.find((x) => x.id === id);
  if (!e) return;
  if (!temPos(e)) return entrarModoMover(el, e);
  const m = marcadores.get(id);
  if (!m) return;
  mapa.closePopup();
  el.querySelector('#m-mapa').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  // Põe o alfinete exatamente no centro do mapa (sem animação) e só então abre o painel.
  // O painel não desloca o mapa quando cabe acima do alfinete; em mapas baixos (celular) ele ajusta.
  const zoom = Math.max(mapa.getZoom(), 18);
  mapa.setView([e.lat, e.lng], zoom, { animate: false });
  const popup = m.getPopup();
  if (popup) popup.options.autoPan = mapa.getSize().y < 640;
  m.openPopup();
  // Destaque piscante para deixar claro qual é o alfinete.
  const icone = m.getElement();
  if (icone) {
    icone.classList.remove('pino-destaque');
    void icone.offsetWidth;
    icone.classList.add('pino-destaque');
    setTimeout(() => icone.classList.remove('pino-destaque'), 2400);
  }
}

/* ----- modos: novo alfinete e reposicionar ----- */
function aviso(el, html) {
  const a = el.querySelector('#m-aviso');
  a.classList.remove('erro');
  a.hidden = !html;
  a.innerHTML = html || '';
}
function entrarModoNovo(el) {
  cancelarModo();
  modo = { tipo: 'novo', el };
  mapa.getContainer().classList.add('modo-mira');
  aviso(el, `${ic('mira')}<span>Clique no mapa onde fica o novo estabelecimento.</span><button class="btn btn-pequeno" data-aviso="cancelar">Cancelar</button>`);
}
function entrarModoMover(el, e) {
  cancelarModo();
  mapa.closePopup();
  let m = marcadores.get(e.id);
  if (!m) {
    // Sem localização: cria o alfinete no centro do mapa para ser arrastado.
    m = window.L.marker(mapa.getCenter(), { icon: pino(e.categoria, 'a-conferir') }).addTo(mapa);
    marcadores.set(e.id, m);
  }
  modo = { tipo: 'mover', el, id: e.id, original: temPos(e) ? [e.lat, e.lng] : null };
  m.dragging.enable();
  m.getElement()?.classList.add('arrastando');
  mapa.setView(m.getLatLng(), Math.max(mapa.getZoom(), 17));
  aviso(el, `${ic('mover')}<span>Arraste o alfinete de <strong>${esc(e.nome)}</strong> até o local correto.</span>
    <button class="btn btn-pequeno btn-primario" data-aviso="salvar">Salvar posição</button><button class="btn btn-pequeno" data-aviso="cancelar">Cancelar</button>`);
}
function sairModo() {
  if (!modo) return;
  mapa?.getContainer().classList.remove('modo-mira');
  if (modo.tipo === 'mover') {
    const m = marcadores.get(modo.id);
    m?.dragging.disable();
    m?.getElement()?.classList.remove('arrastando');
  }
  aviso(modo.el, '');
  modo = null;
}
function cancelarModo() {
  if (modo?.tipo === 'mover') {
    const m = marcadores.get(modo.id);
    if (modo.original) m?.setLatLng(modo.original);
    else if (m) (mapa.removeLayer(m), marcadores.delete(modo.id));
  }
  sairModo();
}
async function salvarPosicao() {
  const { id } = modo;
  const p = marcadores.get(id).getLatLng();
  const e = itens.find((x) => x.id === id);
  sairModo();
  await salvar({ ...e, lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), posicao_conferida: 1 }, 'Posição salva.');
}

/* ----- gravação ----- */
async function salvar(dados, msg) {
  try {
    const r = await api(dados.id ? `/api/equipamentos/${dados.id}` : '/api/equipamentos', { method: dados.id ? 'PUT' : 'POST', body: dados });
    const i = itens.findIndex((x) => x.id === r.id);
    if (i >= 0) itens[i] = r;
    else itens.push(r);
    const el = document.querySelector('.mapa-layout')?.parentElement;
    if (el) atualizar(el);
    toast(msg);
    return r;
  } catch (err) {
    toast(err.message, 'erro');
    throw err;
  }
}

function formulario(e, posicao) {
  const novo = !e;
  const v = e || { categoria: 'outros', lat: posicao?.lat, lng: posicao?.lng };
  const bairrosSug = [...new Set([...bairrosLogradouros(), ...itens.map((x) => x.bairro).filter(Boolean)])].sort(collator.compare);
  abrirModal({
    titulo: novo ? 'Adicionar estabelecimento' : 'Editar estabelecimento',
    classe: 'largo',
    html: `<form novalidate>
      <div class="form-grid">
        <div class="inteiro"><label class="rotulo" for="q-nome">Nome</label><input class="campo" id="q-nome" name="nome" maxlength="200" value="${esc(v.nome)}" required></div>
        <div><label class="rotulo" for="q-cat">Categoria</label><select class="campo" id="q-cat" name="categoria">
          ${Object.entries(CATEGORIAS).map(([k, c]) => `<option value="${k}" ${k === v.categoria ? 'selected' : ''}>${c.nome}</option>`).join('')}</select></div>
        <div><label class="rotulo" for="q-bairro">Bairro</label><input class="campo" id="q-bairro" name="bairro" maxlength="100" list="q-bairros" value="${esc(v.bairro)}">
          <datalist id="q-bairros">${bairrosSug.map((b) => `<option value="${esc(b)}">`).join('')}</datalist></div>
        <div class="inteiro"><label class="rotulo" for="q-end">Endereço e número</label><input class="campo" id="q-end" name="endereco" maxlength="200" value="${esc(v.endereco)}" placeholder="Ex.: Rua José Sancho, 120"></div>
        <div><label class="rotulo" for="q-cep">CEP</label><input class="campo num" id="q-cep" name="cep" inputmode="numeric" maxlength="9" value="${esc(v.cep)}" placeholder="00000-000"></div>
        <div><label class="rotulo" for="q-tel">Telefone</label><input class="campo" id="q-tel" name="telefone" maxlength="60" value="${esc(v.telefone)}" placeholder="(47) 0000-0000"></div>
        <div class="inteiro"><label class="rotulo" for="q-hor">Horário de atendimento</label><input class="campo" id="q-hor" name="horario" maxlength="200" value="${esc(v.horario)}" placeholder="Ex.: Segunda a sexta, 8h às 17h"></div>
        <div class="inteiro"><label class="rotulo" for="q-obs">Observações</label><textarea class="campo" id="q-obs" name="observacoes" maxlength="2000">${esc(v.observacoes)}</textarea></div>
        <div class="inteiro mapa-pos">
          <span>${ic('pin')}${v.lat != null ? `Posição: ${Number(v.lat).toFixed(5)}, ${Number(v.lng).toFixed(5)}` : 'Sem localização — use "Reposicionar" depois de salvar'}</span>
          <label class="check"><input type="checkbox" name="posicao_conferida" ${v.posicao_conferida || novo ? 'checked' : ''}> Posição conferida</label>
        </div>
      </div><button type="submit" hidden></button></form>`,
    rodape: `${novo ? '' : `<button class="btn btn-perigo" id="q-excluir" style="margin-right:auto">${ic('lixo')}Excluir</button>`}
      <button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="q-ok">${novo ? 'Adicionar' : 'Salvar'}</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#q-ok');
      const cep = m.querySelector('#q-cep');
      cep.addEventListener('input', () => {
        const d = cep.value.replace(/\D/g, '').slice(0, 8);
        cep.value = d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d;
      });
      const enviar = async (ev) => {
        ev?.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        if (!d.nome.trim()) return mostrarErro(form, 'Informe o nome.');
        if (d.cep && d.cep.replace(/\D/g, '').length !== 8) return mostrarErro(form, 'CEP inválido. Informe 8 dígitos.');
        ocupado(btn, true);
        try {
          await salvar({ ...v, ...d, posicao_conferida: d.posicao_conferida ? 1 : 0, id: e?.id }, novo ? 'Estabelecimento adicionado.' : 'Dados atualizados.');
          fechar();
        } catch (err) {
          mostrarErro(form, err.message);
          ocupado(btn, false);
        }
      };
      form.addEventListener('submit', enviar);
      btn.addEventListener('click', enviar);
      m.querySelector('#q-excluir')?.addEventListener('click', async () => {
        if (!(await confirmar({ titulo: 'Excluir estabelecimento', mensagem: `Excluir <strong>${esc(e.nome)}</strong> do mapa? Esta ação não pode ser desfeita.`, botao: 'Excluir', perigo: true }))) return;
        try {
          await api('/api/equipamentos/' + e.id, { method: 'DELETE' });
          itens = itens.filter((x) => x.id !== e.id);
          const mk = marcadores.get(e.id);
          if (mk) (mapa.removeLayer(mk), marcadores.delete(e.id));
          fechar();
          const el = document.querySelector('.mapa-layout')?.parentElement;
          if (el) atualizar(el);
          toast('Estabelecimento excluído.');
        } catch (err) {
          toast(err.message, 'erro');
        }
      });
    },
  });
}

