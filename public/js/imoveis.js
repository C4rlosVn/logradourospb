// Imóveis da Prefeitura: matrículas do patrimônio municipal no mapa (Leaflet + OpenStreetMap).
import { estado, pode } from './estado.js';
import { esc, ic, fold, irPara, api, toast, abrirModal, mostrarErro, ocupado, fmtNum, collator } from './util.js';

export const METODOS = {
  coordenadas: { nome: 'Localização por coordenadas', curto: 'Por coordenadas', cor: '#1e8e3e' },
  endereco: { nome: 'Localização aproximada por endereço', curto: 'Aproximada por endereço', cor: '#d9a100' },
  bairro: { nome: 'Aproximada pelo bairro (muito imprecisa)', curto: 'Aproximada pelo bairro', cor: '#8e5bb5' },
  manual: { nome: 'Posicionados manualmente', curto: 'Posicionado manualmente', cor: '#0072bc' },
  sem_localizacao: { nome: 'Sem localização — clique para posicionar', curto: 'Sem localização', cor: '#7a8592' },
};
const CENTRO = [-27.162, -48.585];

let mapa = null;
let itens = [];
const marcadores = new Map();
const poligonos = new Map();
const f = { q: '', metodo: '' };
let movendo = null;

/** Abre a aba Imóveis da Prefeitura já pesquisando uma matrícula (usado pelo Mapa Municipal). */
let focarAoAbrir = null;
export function abrirImovel(matricula) {
  f.q = matricula;
  f.metodo = '';
  focarAoAbrir = matricula;
  irPara('#/imoveis');
}

export function destruirImoveis() {
  if (mapa) mapa.remove();
  mapa = null;
  marcadores.clear();
  poligonos.clear();
  movendo = null;
}

const digitos = (s) => String(s || '').replace(/\D/g, '');
const pino = (metodo) =>
  window.L.divIcon({
    className: 'pino-wrap',
    html: `<span class="pino" style="--cor:${METODOS[metodo].cor}">${ic('imovel')}</span>`,
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -36],
  });

function filtrados() {
  const q = f.q.trim();
  const dq = digitos(q);
  const termos = fold(q).split(' ').filter(Boolean);
  return itens.filter((i) => {
    if (f.metodo && i.metodo !== f.metodo) return false;
    if (!q) return true;
    // Número: matrícula ou inscrição (ignora pontos e traços). Texto: também procura na referência.
    if (dq.length >= 2 && (digitos(i.matricula).includes(dq) || digitos(i.inscricao).includes(dq))) return true;
    const alvo = fold([i.matricula, i.inscricao, i.referencia].join(' '));
    return termos.every((t) => alvo.includes(t));
  });
}

export async function renderImoveis(el) {
  destruirImoveis();
  el.innerHTML = `
    <div class="cabecalho">
      <div><h1>Imóveis da Prefeitura</h1><p>Matrículas do patrimônio municipal. Pesquise pela matrícula ou pela inscrição imobiliária.</p></div>
    </div>
    <div class="mapa-layout">
      <aside class="cartao mapa-lista" aria-label="Lista de imóveis">
        <div class="mapa-filtros">
          <div class="busca">${ic('busca')}<input class="campo" id="i-q" type="search" placeholder="Matrícula ou inscrição imobiliária" aria-label="Pesquisar por matrícula ou inscrição imobiliária"></div>
          <select class="campo" id="i-met" aria-label="Filtrar por tipo de localização"><option value="">Todas as localizações</option>
            ${Object.entries(METODOS).map(([k, m]) => `<option value="${k}">${m.nome}</option>`).join('')}</select>
          <div class="mapa-resumo" id="i-resumo"></div>
        </div>
        <div class="mapa-grupos" id="i-grupos"><div class="carregando">Carregando…</div></div>
      </aside>
      <section class="cartao mapa-area">
        <div class="mapa-aviso" id="i-aviso" hidden></div>
        <div class="mapa-legenda" aria-label="Legenda">
          <span><i class="ponto" style="background:${METODOS.coordenadas.cor}"></i>Por coordenadas</span>
          <span><i class="ponto" style="background:${METODOS.endereco.cor}"></i>Aproximada por endereço</span>
          <span><i class="ponto" style="background:${METODOS.bairro.cor}"></i>Aproximada pelo bairro</span>
          <span><i class="ponto" style="background:${METODOS.manual.cor}"></i>Posicionado manualmente</span>
        </div>
        <div id="i-mapa" class="mapa" role="region" aria-label="Mapa dos imóveis da Prefeitura"></div>
      </section>
    </div>`;
  if (!window.L) return;
  mapa = window.L.map(el.querySelector('#i-mapa')).setView(CENTRO, 13);
  // Recalcula o tamanho quando a área do mapa muda (ex.: a lista lateral termina de carregar),
  // senão o centro calculado pelo Leaflet fica deslocado.
  const ro = new ResizeObserver(() => mapa?.invalidateSize({ pan: false }));
  ro.observe(mapa.getContainer());
  mapa.on('unload', () => ro.disconnect());
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(mapa);

  try {
    itens = await api('/api/imoveis');
  } catch (err) {
    el.querySelector('#i-grupos').innerHTML = `<div class="sem-resultados">${esc(err.message)}</div>`;
    return;
  }
  if (!mapa) return;

  const $ = (s) => el.querySelector(s);
  $('#i-q').value = f.q;
  $('#i-met').value = f.metodo;
  $('#i-q').addEventListener('input', (e) => ((f.q = e.target.value), atualizar(el)));
  $('#i-met').addEventListener('change', (e) => ((f.metodo = e.target.value), atualizar(el, true)));
  $('#i-grupos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-im]');
    if (!b) return;
    const i = itens.find((x) => x.id === Number(b.dataset.im));
    if (i?.lat == null) pode('imoveis') ? iniciarPosicionar(el, i) : toast('Este imóvel ainda não tem localização.');
    else focar(el, i.id);
  });
  $('#i-aviso').addEventListener('click', (e) => {
    const b = e.target.closest('[data-aviso]');
    if (b?.dataset.aviso === 'salvar') salvarPosicao(el);
    if (b?.dataset.aviso === 'cancelar') cancelarMover(el);
    if (b?.dataset.aviso === 'editar') formulario(el, itens.find((x) => x.id === movendo?.id));
  });
  mapa.on('popupopen', (ev) => ev.popup.getElement().addEventListener('click', (e) => {
    const b = e.target.closest('[data-pop]');
    if (!b) return;
    const im = itens.find((x) => x.id === Number(b.dataset.id));
    mapa.closePopup();
    if (b.dataset.pop === 'editar') formulario(el, im);
    if (b.dataset.pop === 'mover') iniciarMover(el, im);
  }));
  atualizar(el, true);
  if (focarAoAbrir) {
    const alvo = itens.find((i) => i.matricula === focarAoAbrir && i.lat != null);
    focarAoAbrir = null;
    if (alvo) focar(el, alvo.id);
  }
}

function atualizar(el, enquadrar = false) {
  const lista = filtrados();
  const porMet = (k) => itens.filter((i) => i.metodo === k).length;
  el.querySelector('#i-resumo').innerHTML = `<strong>${fmtNum(lista.length)}</strong> de ${fmtNum(itens.length)} imóveis ·
    ${fmtNum(porMet('coordenadas'))} por coordenadas · ${fmtNum(porMet('endereco'))} aproximados${porMet('bairro') ? ` · ${fmtNum(porMet('bairro'))} pelo bairro` : ''}${porMet('manual') ? ` · ${fmtNum(porMet('manual'))} posicionados à mão` : ''}${porMet('sem_localizacao') ? ` · <strong>${fmtNum(porMet('sem_localizacao'))} sem localização</strong>` : ''}`;
  const grupos = Object.keys(METODOS).map((k) => [k, lista.filter((i) => i.metodo === k).sort((a, b) => collator.compare(a.matricula, b.matricula))]).filter(([, l]) => l.length);
  el.querySelector('#i-grupos').innerHTML = grupos.length
    ? grupos.map(([k, l]) => `
      <details class="mapa-grupo" open>
        <summary><span class="pino pino-mini" style="--cor:${METODOS[k].cor}">${ic('imovel')}</span>${METODOS[k].nome}<span class="num">${l.length}</span></summary>
        ${l.map((i) => `<button type="button" class="mapa-item" data-im="${i.id}">
            <strong>Matrícula ${esc(i.matricula)}</strong>
            <small>${i.inscricao ? 'Inscrição ' + esc(i.inscricao) : '<span class="nao-informado">Inscrição não informada</span>'}</small>
            <small>${esc(i.referencia || '')}</small>
            ${i.lat == null ? `<span class="selo">${ic('mover')}Clique para posicionar no mapa</span>` : i.metodo === 'bairro' ? `<span class="selo">${ic('mover')}Posição muito imprecisa — mover</span>` : i.posicao_ajustada && i.metodo !== 'manual' ? `<span class="selo ok">${ic('ok')}Posição ajustada</span>` : ''}
          </button>`).join('')}
      </details>`).join('')
    : '<div class="sem-resultados">Nenhum imóvel encontrado.</div>';

  const ids = new Set(lista.map((i) => i.id));
  for (const [id, m] of marcadores) if (!ids.has(id)) (mapa.removeLayer(m), marcadores.delete(id));
  for (const [id, p] of poligonos) if (!ids.has(id)) (mapa.removeLayer(p), poligonos.delete(id));
  for (const i of lista) {
    if (i.lat == null) continue;
    let m = marcadores.get(i.id);
    if (!m) {
      m = window.L.marker([i.lat, i.lng], { title: 'Matrícula ' + i.matricula }).addTo(mapa);
      marcadores.set(i.id, m);
    }
    m.setLatLng([i.lat, i.lng]).setIcon(pino(i.metodo));
    m.bindPopup(() => painel(itens.find((x) => x.id === i.id)), { maxWidth: 340, minWidth: 290 });
    // Perímetro do terreno (quando os vértices foram informados).
    const antigo = poligonos.get(i.id);
    if (antigo) (mapa.removeLayer(antigo), poligonos.delete(i.id));
    if (i.perimetro?.length >= 3) {
      const pg = window.L.polygon(i.perimetro, { color: METODOS.coordenadas.cor, weight: 2, fillOpacity: 0.15 }).addTo(mapa);
      pg.bindPopup(() => painel(itens.find((x) => x.id === i.id)), { maxWidth: 340, minWidth: 290 });
      poligonos.set(i.id, pg);
    }
  }
  if (enquadrar && marcadores.size) mapa.fitBounds(window.L.featureGroup([...marcadores.values()]).getBounds().pad(0.1), { maxZoom: 16 });
}

function painel(i) {
  const met = METODOS[i.metodo];
  const local = i.perimetro ? 'Perímetro desenhado a partir dos vértices informados.'
    : i.metodo === 'coordenadas' ? 'Vértice do perímetro registrado na matrícula (UTM SIRGAS 2000, convertido). Não é o centro do terreno.'
    : i.metodo === 'bairro' ? `<strong>Muito imprecisa:</strong> a via da matrícula não foi encontrada no mapa; o alfinete está no ${esc(i.via_osm || 'centro do bairro')}. Use <em>Mover</em> para colocar no local certo.`
    : i.metodo === 'manual' ? 'Posicionado manualmente no mapa (a via da matrícula não foi encontrada no OpenStreetMap).'
    : `Aproximada pelo traçado da via ${esc((i.via_osm || '').replace(/\s*\(way\/\d+\)/, ''))} no OpenStreetMap. Não indica o lote.`;
  return `<div class="painel-eq">
    <span class="painel-cat" style="--cor:${met.cor}">${ic('imovel')}${met.curto}${i.posicao_ajustada && i.metodo !== 'manual' ? ' · posição ajustada' : ''}</span>
    <h3>Matrícula ${esc(i.matricula)}</h3>
    <dl>
      <dt>Inscrição</dt><dd>${i.inscricao ? esc(i.inscricao) : '<span class="nao-informado">Não informada</span>'}</dd>
      <dt>Referência</dt><dd>${esc(i.referencia || '')}</dd>
      <dt>Localização</dt><dd>${local}</dd>
      ${i.obs_relatorio ? `<dt>Relatório</dt><dd>${esc(i.obs_relatorio)}</dd>` : ''}
      ${i.observacoes ? `<dt>Observações</dt><dd>${esc(i.observacoes)}</dd>` : ''}
    </dl>
    <div class="painel-acoes">
      ${pode('imoveis') ? `<button type="button" class="btn btn-pequeno btn-primario" data-pop="editar" data-id="${i.id}">${ic('editar')}Editar</button>
      <button type="button" class="btn btn-pequeno" data-pop="mover" data-id="${i.id}" title="Ajustar a posição do alfinete">${ic('mover')}Mover</button>` : ''}
      ${estado.usuario?.admin ? `<a class="btn btn-pequeno" href="#/historico?entidade=imovel&id=${i.id}" title="Histórico de alterações" aria-label="Histórico de alterações">${ic('historico')}</a>` : ''}
      ${i.documento ? `<a class="btn btn-pequeno" href="${esc(i.documento)}" target="_blank" rel="noopener noreferrer" title="Abrir o PDF da matrícula">${ic('doc')}PDF</a>` : ''}
    </div></div>`;
}

function focar(el, id) {
  const i = itens.find((x) => x.id === id);
  const m = marcadores.get(id);
  if (!i || !m) return;
  mapa.closePopup();
  el.querySelector('#i-mapa').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  // Alfinete exatamente no centro (sem animação) e depois o painel.
  mapa.setView([i.lat, i.lng], Math.max(mapa.getZoom(), 18), { animate: false });
  const popup = m.getPopup();
  if (popup) popup.options.autoPan = mapa.getSize().y < 640;
  m.openPopup();
  const icone = m.getElement();
  if (icone) {
    icone.classList.remove('pino-destaque');
    void icone.offsetWidth;
    icone.classList.add('pino-destaque');
    setTimeout(() => icone.classList.remove('pino-destaque'), 2400);
  }
}

/* ----- ajuste manual da posição ----- */
function aviso(el, html) {
  const a = el.querySelector('#i-aviso');
  a.hidden = !html;
  a.innerHTML = html || '';
}
function iniciarMover(el, i) {
  cancelarMover(el);
  const m = marcadores.get(i.id);
  if (!m) return;
  movendo = { id: i.id, original: m.getLatLng() };
  m.dragging.enable();
  m.getElement()?.classList.add('arrastando');
  mapa.setView(m.getLatLng(), Math.max(mapa.getZoom(), 18), { animate: false });
  aviso(el, `${ic('mover')}<span>Arraste o alfinete da <strong>matrícula ${esc(i.matricula)}</strong> até o local correto.</span>
    <button class="btn btn-pequeno btn-primario" data-aviso="salvar">Salvar posição</button><button class="btn btn-pequeno" data-aviso="cancelar">Cancelar</button>`);
}
/** Imóvel sem localização: clique no mapa para colocar o alfinete, ajuste arrastando e salve. */
function iniciarPosicionar(el, i) {
  cancelarMover(el);
  movendo = { id: i.id, novo: true, marcador: null };
  movendo.aoClicar = (e) => {
    if (!movendo?.novo) return;
    if (!movendo.marcador) {
      movendo.marcador = window.L.marker(e.latlng, { icon: pino('manual'), draggable: true, title: 'Matrícula ' + i.matricula }).addTo(mapa);
      el.querySelector('[data-aviso="salvar"]').disabled = false;
    } else movendo.marcador.setLatLng(e.latlng);
  };
  mapa.on('click', movendo.aoClicar);
  mapa.getContainer().classList.add('posicionando');
  el.querySelector('#i-mapa').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  aviso(el, `${ic('mover')}<span><strong>Matrícula ${esc(i.matricula)}</strong> (${esc(i.referencia || '')}): clique no mapa no local do imóvel; depois arraste para ajustar.</span>
    <button class="btn btn-pequeno btn-primario" data-aviso="salvar" disabled>Salvar posição</button><button class="btn btn-pequeno" data-aviso="editar">Editar dados</button><button class="btn btn-pequeno" data-aviso="cancelar">Cancelar</button>`);
}
function encerrarMover(el) {
  if (!movendo) return;
  if (movendo.novo) {
    mapa.off('click', movendo.aoClicar);
    mapa.getContainer().classList.remove('posicionando');
    if (movendo.marcador) mapa.removeLayer(movendo.marcador);
    movendo = null;
    aviso(el, '');
    return;
  }
  const m = marcadores.get(movendo.id);
  m?.dragging.disable();
  m?.getElement()?.classList.remove('arrastando');
  movendo = null;
  aviso(el, '');
}
function cancelarMover(el) {
  if (movendo && !movendo.novo) marcadores.get(movendo.id)?.setLatLng(movendo.original);
  encerrarMover(el);
}
async function salvarPosicao(el) {
  const { id } = movendo;
  const m = movendo.novo ? movendo.marcador : marcadores.get(id);
  if (!m) return;
  const p = m.getLatLng();
  encerrarMover(el);
  await salvar(el, id, { lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }, 'Posição salva.').catch(() => {});
}

async function salvar(el, id, dados, msg) {
  const i = itens.find((x) => x.id === id);
  try {
    const r = await api('/api/imoveis/' + id, { method: 'PUT', body: { inscricao: i.inscricao, observacoes: i.observacoes, ...dados } });
    itens[itens.indexOf(i)] = r;
    atualizar(el);
    toast(msg);
    return r;
  } catch (err) {
    toast(err.message, 'erro');
    throw err;
  }
}

function formulario(el, i) {
  abrirModal({
    titulo: `Matrícula ${i.matricula}`,
    classe: 'largo',
    html: `<form novalidate>
      <div class="form-grid">
        <div><label class="rotulo" for="im-mat">Matrícula</label><input class="campo" id="im-mat" value="${esc(i.matricula)}" readonly></div>
        <div><label class="rotulo" for="im-insc">Inscrição imobiliária</label><input class="campo" id="im-insc" name="inscricao" maxlength="60" value="${esc(i.inscricao)}" placeholder="Ex.: 01.02.048.0022" autofocus></div>
        <div class="inteiro"><span class="rotulo">Referência registrada na matrícula</span><p class="ajuda" style="margin:0">${esc(i.referencia || '')}${i.obs_relatorio ? ' — ' + esc(i.obs_relatorio) : ''}</p></div>
        ${i.coordenada_registrada ? `<div class="inteiro"><span class="rotulo">Coordenada registrada no relatório</span><p class="ajuda" style="margin:0">${esc(i.coordenada_registrada)}</p></div>` : ''}
        <div class="inteiro"><label class="rotulo" for="im-vert">Perímetro do terreno <span class="opcional">(opcional — vértices UTM SIRGAS 2000, fuso 22S, um par "E N" por linha)</span></label>
          <textarea class="campo num" id="im-vert" name="vertices" rows="4" placeholder="741370,689 6993949,277&#10;741380,000 6993940,000&#10;…">${''}</textarea>
          <div class="ajuda">${i.perimetro ? `Perímetro atual com ${i.perimetro.length} vértices. Deixe em branco para manter; preencha para substituir.` : 'Com pelo menos 3 vértices, o terreno é desenhado no mapa.'}</div></div>
        <div class="inteiro"><label class="rotulo" for="im-obs">Observações</label><textarea class="campo" id="im-obs" name="observacoes" maxlength="2000">${esc(i.observacoes)}</textarea></div>
      </div><button type="submit" hidden></button></form>`,
    rodape: `${i.documento ? `<a class="btn" href="${esc(i.documento)}" target="_blank" rel="noopener noreferrer" style="margin-right:auto">${ic('doc')}Abrir matrícula (PDF)</a>` : ''}
      <button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="im-ok">Salvar</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#im-ok');
      const enviar = async (e) => {
        e?.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        const dados = { inscricao: d.inscricao, observacoes: d.observacoes };
        if (d.vertices.trim()) dados.vertices = d.vertices;
        ocupado(btn, true);
        try {
          await salvar(el, i.id, dados, 'Imóvel atualizado.');
          fechar();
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
