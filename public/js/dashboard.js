import { esc, ic, fmtNum, collator, NAO_INFORMADO } from './util.js';
import { natalFaixa, natalMensagem } from './natal.js';
import { estado, pode, categoria, temLei, aConferir, nomeBairro } from './estado.js';

let graficos = [];
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export function destruirDashboard() {
  graficos.forEach((g) => g.destroy());
  graficos = [];
}

const saudacao = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
};

export function renderDashboard(el) {
  destruirDashboard();
  const L = estado.logradouros;
  const total = L.length;
  const porCat = { Rua: 0, Avenida: 0, Servidão: 0, Outros: 0 };
  L.forEach((l) => porCat[categoria(l.tipo)]++);
  const comLei = L.filter(temLei).length;
  const semLei = total - comLei;
  const conferir = L.filter(aConferir).length;
  const pctNum = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  const pct = (n) => pctNum(n).toLocaleString('pt-BR');

  const porBairro = new Map();
  L.forEach((l) => porBairro.set(nomeBairro(l), (porBairro.get(nomeBairro(l)) || 0) + 1));
  // Bairros em ordem decrescente; "Não informado" sempre por último.
  const bairrosOrd = [...porBairro.entries()].sort((a, b) =>
    a[0] === NAO_INFORMADO ? 1 : b[0] === NAO_INFORMADO ? -1 : b[1] - a[1] || collator.compare(a[0], b[0])
  );
  const outrosTipos = [...new Set(L.filter((l) => categoria(l.tipo) === 'Outros').map((l) => l.tipo))].sort(collator.compare);
  const semBairro = L.filter((l) => !l.bairro).length;
  const semCepProprio = L.filter((l) => !l.cep || l.cep === '88210-000').length;

  // Leis cadastradas por bairro (mesma ordem do gráfico).
  const leisBairro = bairrosOrd.map(([b, n]) => ({ b, n, com: L.filter((l) => nomeBairro(l) === b && temLei(l)).length }));

  const card = (rot, val, icone, sub, href, classe = '') => `
    <a class="cartao indicador ${classe}" href="${href}" title="Ver ${rot.toLowerCase()} na lista">
      <div class="indicador-topo"><span class="indicador-rotulo">${rot}</span><span class="indicador-icone">${ic(icone)}</span></div>
      <div class="indicador-valor">${fmtNum(val)}</div>
      <div class="indicador-sub">${sub || '&nbsp;'}</div>
    </a>`;
  const linkBairro = (b) => '#/logradouros?bairro=' + encodeURIComponent(b === NAO_INFORMADO ? '__ni' : b);

  const pend = (icone, rot, desc, n, href, tom) => `
    <a class="pendencia ${n ? tom : 'zerada'}" href="${href}">
      <span class="pendencia-icone">${ic(n ? icone : 'ok')}</span>
      <span class="pendencia-texto"><strong>${rot}</strong><small>${n ? desc : 'Nada pendente'}</small></span>
      <span class="pendencia-num num">${fmtNum(n)}</span>
      ${ic('proximo', 'icone-sm pendencia-seta')}
    </a>`;

  el.innerHTML = `
    <section class="boas-vindas" aria-label="Boas-vindas">
      ${natalFaixa()}
      <div class="boas-vindas-txt">
        <span class="sobretitulo">Prefeitura Municipal de Porto Belo</span>
        <h1>${saudacao()}, ${esc((estado.usuario?.nome || '').split(/\s+/)[0])}</h1>
        <p>Visão geral do cadastro de logradouros · ${esc(new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
        ${natalMensagem()}
      </div>
      <div class="boas-vindas-acoes">
        <button type="button" class="btn btn-claro" data-abrir-busca>${ic('busca')}Buscar<kbd>Ctrl K</kbd></button>
        <a class="btn btn-claro" href="#/logradouros?lei=sem">${ic('lei')}Leis pendentes</a>
        <a class="btn btn-claro" href="#/mapa">${ic('mapa-municipal')}Mapa Municipal</a>
      </div>
      <img class="boas-vindas-ondas" src="img/ondas.svg" alt="">
    </section>
    <section class="indicadores" aria-label="Indicadores">
      ${card('Total de logradouros', total, 'total', `${fmtNum(porBairro.size - (porBairro.has(NAO_INFORMADO) ? 1 : 0))} bairros identificados`, '#/logradouros', 'principal')}
      ${card('Ruas', porCat.Rua, 'ruas', pct(porCat.Rua) + '% do total', '#/logradouros?tipo=Rua')}
      ${card('Avenidas', porCat.Avenida, 'avenida', pct(porCat.Avenida) + '% do total', '#/logradouros?tipo=Avenida')}
      ${card('Servidões', porCat['Servidão'], 'servidao', pct(porCat['Servidão']) + '% do total', '#/logradouros?tipo=' + encodeURIComponent('Servidão'))}
      ${card('Outros', porCat.Outros, 'outros', outrosTipos.length ? esc(outrosTipos.join(', ')) : 'Nenhum', '#/logradouros?tipo=Outros')}
    </section>

    <section class="cartao" aria-label="Progresso do cadastro das leis">
      <div class="cartao-cab"><div><h2>${ic('lei')}Progresso do cadastro das leis municipais</h2>
        <p>Logradouros com a lei de denominação cadastrada no sistema</p></div>
        <a class="btn btn-pequeno btn-fantasma" href="#/logradouros?lei=sem">Ver pendentes ${ic('proximo')}</a></div>
      <div class="cartao-corpo">
        <div class="progresso-leis">
          <div class="progresso-pct num">${pct(comLei)}%<small>concluído</small></div>
          <div>
            <div class="barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctNum(comLei)}" aria-label="Leis cadastradas">
              <span style="width:${pctNum(comLei)}%"></span></div>
            <div class="legenda">
              <span><i class="ponto ok"></i>Lei cadastrada <b>${fmtNum(comLei)}</b></span>
              <span><i class="ponto pendente"></i>Lei pendente <b>${fmtNum(semLei)}</b></span>
              ${conferir ? `<a href="${pode('leis') ? '#/conferir' : '#/logradouros?lei=conferir'}" class="selo conferir" style="margin:0;text-decoration:none">${ic('alerta')}${fmtNum(conferir)} a conferir</a>` : ''}
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="graficos">
      <div class="coluna">
        <div class="cartao">
          <div class="cartao-cab"><div><h2>Distribuição por tipo</h2><p>Clique em uma barra para ver os logradouros do tipo</p></div></div>
          <div class="cartao-corpo"><div class="grafico-area" style="height:${4 * 44 + 40}px"><canvas id="g-tipo" role="img" aria-label="Gráfico de barras: logradouros por tipo"></canvas></div>
            ${tabelaDados(['Tipo', 'Quantidade'], Object.entries(porCat))}</div>
        </div>
        <div class="cartao">
          <div class="cartao-cab"><div><h2>${ic('alerta')}Pendências do cadastro</h2><p>Clique para abrir a lista e completar</p></div></div>
          <div class="cartao-corpo lista-pendencias">
            ${pend('pin', 'Sem bairro', 'Logradouros sem bairro informado', semBairro, '#/logradouros?cad=sem_bairro', 'tom-aviso')}
            ${pend('mapa', 'Sem CEP próprio', 'Sem CEP ou com o CEP geral 88210-000', semCepProprio, '#/logradouros?cad=sem_cep', 'tom-aviso')}
            ${pend('pendente', 'Lei pendente', 'Sem lei de denominação cadastrada', semLei, '#/logradouros?lei=sem', 'tom-neutro')}
            ${pend('alerta', 'Lei a conferir', 'Vínculo marcado para conferência', conferir, pode('leis') ? '#/conferir' : '#/logradouros?lei=conferir', 'tom-aviso')}
          </div>
        </div>
      </div>
      <div class="cartao">
        <div class="cartao-cab"><div><h2>Logradouros por bairro</h2><p>Clique em uma barra para ver os logradouros do bairro</p></div></div>
        <div class="cartao-corpo"><div class="grafico-area" style="height:${Math.max(120, bairrosOrd.length * 34 + 40)}px"><canvas id="g-bairro" role="img" aria-label="Gráfico de barras: logradouros por bairro"></canvas></div>
          ${tabelaDados(['Bairro', 'Quantidade'], bairrosOrd)}</div>
      </div>
    </section>

    <section class="cartao progresso-bairros" aria-label="Progresso das leis por bairro">
      <div class="cartao-cab"><div><h2>${ic('lei')}Progresso das leis por bairro</h2>
        <p>Quantos logradouros de cada bairro já têm a lei cadastrada. Clique para ver os pendentes do bairro.</p></div></div>
      <div class="cartao-corpo">
        <ul class="bairros-lista">
          ${leisBairro.map(({ b, n, com }) => {
            const p = n ? Math.round((com / n) * 100) : 0;
            return `<li><a href="${linkBairro(b)}&lei=sem" title="Ver logradouros de ${esc(b)} sem lei">
              <span class="pb-nome${b === NAO_INFORMADO ? ' ni' : ''}">${esc(b)}</span>
              <span class="pb-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-label="Leis cadastradas em ${esc(b)}"><span style="width:${p}%"></span></span>
              <span class="pb-num num"><b>${p}%</b> ${fmtNum(com)} de ${fmtNum(n)}</span></a></li>`;
          }).join('')}
        </ul>
      </div>
    </section>`;


  if (!window.Chart) return;
  const Chart = window.Chart;
  Chart.defaults.font.family = css('--fonte');
  Chart.defaults.font.size = 12;
  Chart.defaults.color = css('--texto-2');

  const grade = css('--grafico-grade');
  const tooltip = {
    backgroundColor: css('--texto'),
    padding: 10,
    cornerRadius: 8,
    displayColors: false,
    titleFont: { weight: '600' },
    callbacks: { label: (c) => `${fmtNum(c.parsed.x)} logradouro(s) · ${pct(c.parsed.x)}%` },
  };
  // Valor ao final de cada barra (identificação não depende só da cor).
  const rotuloValor = {
    id: 'rotuloValor',
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      ctx.save();
      ctx.font = `600 12px ${css('--fonte')}`;
      ctx.fillStyle = css('--texto');
      ctx.textBaseline = 'middle';
      chart.getDatasetMeta(0).data.forEach((bar, i) => ctx.fillText(fmtNum(chart.data.datasets[0].data[i]), bar.x + 8, bar.y));
      ctx.restore();
    },
  };
  const barras = (id, labels, data, cores, onClick, espessura) =>
    new Chart(document.getElementById(id), {
      type: 'bar',
      data: { labels, datasets: [{ data, backgroundColor: cores, hoverBackgroundColor: cores, borderRadius: 4, borderSkipped: 'start', maxBarThickness: espessura, categoryPercentage: 0.78, barPercentage: 0.9 }] },
      options: {
        indexAxis: 'y',
        maintainAspectRatio: false,
        animation: { duration: 350 },
        layout: { padding: { right: 44 } },
        plugins: { legend: { display: false }, tooltip },
        scales: {
          x: { beginAtZero: true, grid: { color: grade }, border: { display: false }, ticks: { precision: 0, color: css('--texto-3') } },
          y: { grid: { display: false }, border: { color: css('--borda-forte') }, ticks: { color: css('--texto'), font: { weight: '500' } } },
        },
        onClick,
        onHover: (e, els) => onClick && (e.native.target.style.cursor = els.length ? 'pointer' : 'default'),
      },
      plugins: [rotuloValor],
    });

  const coresTipo = ['--grafico-1', '--grafico-2', '--grafico-3', '--grafico-4'].map(css);
  const tipos = Object.keys(porCat);
  graficos.push(
    barras('g-tipo', tipos, Object.values(porCat), coresTipo, (_e, els) => {
      if (els.length) location.hash = '#/logradouros?tipo=' + encodeURIComponent(tipos[els[0].index]);
    }, 28)
  );
  const mar = css('--grafico-1');
  const cinza = css('--lei-pendente-marca');
  graficos.push(
    barras(
      'g-bairro',
      bairrosOrd.map((b) => b[0]),
      bairrosOrd.map((b) => b[1]),
      bairrosOrd.map((b) => (b[0] === NAO_INFORMADO ? cinza : mar)),
      (_e, els) => {
        if (!els.length) return;
        const b = bairrosOrd[els[0].index][0];
        location.hash = '#/logradouros?bairro=' + encodeURIComponent(b === NAO_INFORMADO ? '__ni' : b);
      },
      18
    )
  );
}

function tabelaDados(cab, linhas) {
  return `<details class="tabela-dados"><summary>Ver dados em tabela</summary>
    <table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead>
    <tbody>${linhas.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="num">${fmtNum(b)}</td></tr>`).join('')}</tbody></table></details>`;
}
