'use strict';
// Gera planilha-inicial/imoveis-matriculas.json a partir do relatório de matrículas (HTML) e das vias do OpenStreetMap.
// - Seção 1 (com coordenadas): converte o vértice UTM (SIRGAS 2000, fuso 22S) em latitude/longitude.
// - Seção 2 (logradouro identificado): posição aproximada sobre o traçado da via no OpenStreetMap.
// - Via não encontrada no OpenStreetMap: centro do bairro citado (muito impreciso, para corrigir à mão).
// - Referências genéricas e "somente localidade" não são importadas. Matrículas repetidas entram uma vez.
// Uso: node scripts/gerar-imoveis.js <relatorio.html> <vias-osm.json>
const fs = require('node:fs');
const path = require('node:path');
const { fold } = require('../server/normalize');
const { utmParaLatLng, lerUtm, dentroDePortoBelo } = require('../server/utm');

const [arqHtml, arqVias] = process.argv.slice(2);
const html = fs.readFileSync(arqHtml, 'utf8');
const ent = (s) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/<[^>]+>/g, '').trim();

/** Linhas da tabela de uma seção (pelo título h2). */
function secao(titulo) {
  const i = html.indexOf(titulo);
  const tb = html.slice(html.indexOf('<tbody>', i), html.indexOf('</tbody>', i));
  return [...tb.matchAll(/<tr>(.*?)<\/tr>/gs)].map(([, tr]) => {
    const tds = [...tr.matchAll(/<td>(.*?)<\/td>/gs)].map((m) => m[1]);
    const link = /href="([^"]+)"/.exec(tds[0]);
    return { matricula: ent(tds[0].split('<br>')[0]), doc: link ? link[1] : null, ref: ent(tds[1]), coord: ent(tds[2]), obs: ent(tds[3]).replace(/^—$/, '') };
  });
}

// ---------- vias do OpenStreetMap ----------
const PART = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
const TIPO = /^(rua|r|avenida|av|servidao|travessa|rodovia|estrada|alameda|praca|via|marginal)\s+/;
const ABREV = { dr: 'doutor', cap: 'capitao', ver: 'vereador', gov: 'governador', sen: 'senador', pe: 'padre', prof: 'professor', profa: 'professora' };
const fon = (w) => w.replace(/th/g, 't').replace(/y/g, 'i').replace(/z/g, 's').replace(/w/g, 'v').replace(/(.)\1/g, '$1');
const chave = (s) =>
  fold(String(s).replace(/[^\p{L}\p{N}\s]/gu, ' ')).replace(TIPO, '').split(' ').map((p) => ABREV[p] || p).filter((p) => p && !PART.has(p)).map(fon).join(' ');
const vias = new Map();
for (const w of JSON.parse(fs.readFileSync(arqVias, 'utf8')).elements) {
  if (!w.tags?.name || !w.geometry) continue;
  const k = chave(w.tags.name);
  if (!vias.has(k)) vias.set(k, { nome: w.tags.name, ways: [] });
  vias.get(k).ways.push(w);
}
/** Ponto sobre a via: meio do maior trecho (fica em cima da rua). */
function pontoDaVia(v) {
  const comp = (g) => g.slice(1).reduce((s, p, i) => s + Math.hypot(p.lat - g[i].lat, p.lon - g[i].lon), 0);
  const w = v.ways.reduce((a, b) => (comp(b.geometry) > comp(a.geometry) ? b : a));
  const g = w.geometry;
  let alvo = comp(g) / 2;
  for (let i = 1; i < g.length; i++) {
    const d = Math.hypot(g[i].lat - g[i - 1].lat, g[i].lon - g[i - 1].lon);
    if (alvo <= d) {
      const t = d ? alvo / d : 0;
      return { lat: +(g[i - 1].lat + t * (g[i].lat - g[i - 1].lat)).toFixed(6), lng: +(g[i - 1].lon + t * (g[i].lon - g[i - 1].lon)).toFixed(6), osm: 'way/' + w.id };
    }
    alvo -= d;
  }
  return { lat: g[0].lat, lng: g[0].lon, osm: 'way/' + w.id };
}
/** Primeira via citada na referência ("Rua X (antiga Rua A), 101 — Bairro"). */
const viaPrincipal = (ref) =>
  ref.split(' — ')[0].split(/\s\/\s|,\s*esquina/)[0].replace(/\(.*?\)/g, '').replace(/,\s*(\d+|s\/n).*$/i, '').trim();

// Centro de cada bairro: mediana dos pontos das vias do OpenStreetMap que a lista municipal de
// logradouros atribui ao bairro (calculado em 02/12/2026). Usado só quando a via não foi encontrada.
const CENTRO_BAIRRO = {
  Centro: { lat: -27.158733, lng: -48.54041 },
  'Vila Nova': { lat: -27.160764, lng: -48.564533 },
  'Balneário Perequê': { lat: -27.155312, lng: -48.577251 },
};
/** Bairro citado depois do travessão ("… — Eldorado, Vila Nova"). */
function bairroDaReferencia(ref) {
  const t = fold(ref.split(' — ')[1] || '');
  if (/vila nova/.test(t)) return { bairro: 'Vila Nova' };
  if (/perequ/.test(t)) return { bairro: 'Balneário Perequê', nota: 'o relatório cita "Perequê"' };
  if (/centro/.test(t)) return { bairro: 'Centro' };
  if (/^porto belo$/.test(t.trim())) return { bairro: 'Centro', nota: 'o relatório cita só o município' };
  return null;
}
/** Afasta alfinetes do mesmo bairro (~35 m em círculo) para não ficarem um em cima do outro. */
const porBairro = {};
function espalhar(c, n) {
  if (n === 1) return { ...c };
  const a = ((n - 2) * 2 * Math.PI) / 6;
  return { lat: +(c.lat + 0.00032 * Math.cos(a)).toFixed(6), lng: +(c.lng + 0.00036 * Math.sin(a)).toFixed(6) };
}

const imoveis = new Map();
const rel = { coordenadas: 0, coordenadaInconsistente: [], endereco: 0, viaNaoEncontrada: [] };
const comCoord = secao('1. Matrículas com coordenadas');

for (const r of comCoord) {
  if (imoveis.has(r.matricula)) continue;
  const utm = lerUtm(r.coord);
  const p = utm && utmParaLatLng(utm.E, utm.N);
  if (!p || !dentroDePortoBelo(p)) {
    rel.coordenadaInconsistente.push(r.matricula);
    continue; // tenta pelo endereço abaixo
  }
  imoveis.set(r.matricula, {
    matricula: r.matricula, referencia: r.ref, documento: r.doc, obs_relatorio: r.obs, coordenada_registrada: r.coord,
    metodo: 'coordenadas', lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6),
  });
  rel.coordenadas++;
}
for (const r of [...comCoord.filter((x) => rel.coordenadaInconsistente.includes(x.matricula)), ...secao('2. Logradouro identificado')]) {
  if (imoveis.has(r.matricula)) continue;
  const nome = viaPrincipal(r.ref);
  let v = vias.get(chave(nome));
  let aproximado = false;
  if (!v) {
    // Nome parcial ("Vereador José Manoel Serpa" × "José Manoel Serpa"): aceita só se houver UM candidato.
    const A = chave(nome).split(' ');
    const lev = (a, b) => {
      const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
      for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      return d[a.length][b.length];
    };
    const igual = (x, y) => x === y || (Math.min(x.length, y.length) >= 6 && lev(x, y) <= 1);
    const contem = (maior, menor) => menor.length >= 2 && menor.every((t) => maior.some((m) => igual(t, m)));
    const cands = [...vias.entries()].filter(([k]) => {
      const B = k.split(' ');
      // Mesmo número de palavras: exige a mesma ordem (evita trocar "Manoel João" por "João Manoel").
      return A.length === B.length ? A.every((t, i) => igual(t, B[i])) : contem(B, A) || contem(A, B);
    });
    if (cands.length === 1) {
      v = cands[0][1];
      aproximado = true;
    }
  }
  if (!v) {
    // Via não encontrada no mapa: posição muito aproximada no centro do bairro citado (para corrigir à mão).
    rel.viaNaoEncontrada.push(`${r.matricula}: ${nome}`);
    const b = bairroDaReferencia(r.ref);
    const p = b && espalhar(CENTRO_BAIRRO[b.bairro], porBairro[b.bairro] = (porBairro[b.bairro] || 0) + 1);
    imoveis.set(r.matricula, {
      matricula: r.matricula, referencia: r.ref, documento: r.doc, obs_relatorio: r.obs,
      coordenada_registrada: r.coord && !/Não identificadas/.test(r.coord) ? r.coord : null,
      metodo: p ? 'bairro' : 'sem_localizacao', lat: p ? p.lat : null, lng: p ? p.lng : null,
      via_osm: p ? `centro do bairro ${b.bairro}${b.nota ? ' (' + b.nota + ')' : ''}` : null,
    });
    continue;
  }
  const p = pontoDaVia(v);
  imoveis.set(r.matricula, {
    matricula: r.matricula, referencia: r.ref, documento: r.doc, obs_relatorio: r.obs,
    coordenada_registrada: r.coord && !/Não identificadas/.test(r.coord) ? r.coord : null,
    metodo: 'endereco', lat: p.lat, lng: p.lng, via_osm: `${v.nome} (${p.osm})${aproximado ? ' — nome com grafia diferente do relatório, conferir' : ''}`,
  });
  rel.endereco++;
}

fs.writeFileSync(path.join(__dirname, '..', 'planilha-inicial', 'imoveis-matriculas.json'), JSON.stringify({
  fonte: 'Relatório "Levantamento de matrículas imobiliárias" (01/12/2026); vias: OpenStreetMap (© colaboradores do OpenStreetMap, ODbL)',
  imoveis: [...imoveis.values()],
}, null, 1));
console.log(JSON.stringify(rel, null, 1));
console.log('Total importável:', imoveis.size);
