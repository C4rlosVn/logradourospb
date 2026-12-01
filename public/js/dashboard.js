import { esc, ic, fmtNum, collator, NAO_INFORMADO } from './util.js';
import { estado, categoria, temLei, aConferir, nomeBairro } from './estado.js';

let graficos = [];
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export function destruirDashboard() {
  graficos.forEach((g) => g.destroy());
  graficos = [];
}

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
  const semCep = L.filter((l) => !l.cep).length;
  const cepGeral = L.filter((l) => l.cep === '88210-000').length;

  const card = (rot, val, icone, sub = '', classe = '') => `
    <div class="cartao indicador ${classe}">
      <div class="indicador-topo"><span class="indicador-rotulo">${rot}</span><span class="indicador-icone">${ic(icone)}</span></div>
      <div class="indicador-valor">${fmtNum(val)}</div>
      <div class="indicador-sub">${sub || '&nbsp;'}</div>
    </div>`;

  el.innerHTML = `
    <div class="cabecalho">
      <div><h1>Visão geral</h1><p>Gestão dos logradouros municipais de Porto Belo</p></div>
    </div>
    <section class="indicadores" aria-label="Indicadores">
      ${card('Total de logradouros', total, 'total', `${fmtNum(porBairro.size - (porBairro.has(NAO_INFORMADO) ? 1 : 0))} bairros identificados`, 'principal')}
      ${card('Ruas', porCat.Rua, 'ruas', pct(porCat.Rua) + '% do total')}
      ${card('Avenidas', porCat.Avenida, 'avenida', pct(porCat.Avenida) + '% do total')}
      ${card('Servidões', porCat['Servidão'], 'servidao', pct(porCat['Servidão']) + '% do total')}
      ${card('Outros', porCat.Outros, 'outros', outrosTipos.length ? esc(outrosTipos.join(', ')) : 'Nenhum')}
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
              ${conferir ? `<a href="#/logradouros?lei=conferir" class="selo conferir" style="margin:0;text-decoration:none">${ic('alerta')}${fmtNum(conferir)} a conferir</a>` : ''}
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="graficos">
      <div class="cartao">
        <div class="cartao-cab"><div><h2>Distribuição por tipo</h2><p>Quantidade de logradouros por tipo</p></div></div>
        <div class="cartao-corpo"><div class="grafico-area" style="height:${4 * 48 + 40}px"><canvas id="g-tipo" role="img" aria-label="Gráfico de barras: logradouros por tipo"></canvas></div>
          ${tabelaDados(['Tipo', 'Quantidade'], Object.entries(porCat))}</div>
      </div>
      <div class="cartao">
        <div class="cartao-cab"><div><h2>Logradouros por bairro</h2><p>Clique em uma barra para ver os logradouros do bairro</p></div></div>
        <div class="cartao-corpo"><div class="grafico-area" style="height:${Math.max(120, bairrosOrd.length * 30 + 40)}px"><canvas id="g-bairro" role="img" aria-label="Gráfico de barras: logradouros por bairro"></canvas></div>
          ${tabelaDados(['Bairro', 'Quantidade'], bairrosOrd)}</div>
      </div>
    </section>
    ${
      semBairro || semCep || cepGeral
        ? `<div class="nota-dados" role="note">${ic('info')}<div><strong>Dados a completar:</strong>
            ${semBairro ? `${fmtNum(semBairro)} logradouro(s) sem bairro informado.` : ''}
            ${semCep ? `${fmtNum(semCep)} sem CEP.` : ''}
            ${cepGeral ? `${fmtNum(cepGeral)} com o CEP geral 88210-000 (não constam na base dos Correios).` : ''}
            <a href="#/logradouros?cad=incompleto">Ver logradouros com dados incompletos</a></div></div>`
        : ''
    }`;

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
  graficos.push(barras('g-tipo', Object.keys(porCat), Object.values(porCat), coresTipo, null, 28));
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
