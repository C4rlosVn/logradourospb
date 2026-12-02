'use strict';
// Conversão UTM (SIRGAS 2000 ≈ WGS84, hemisfério sul) -> latitude/longitude. Porto Belo fica no fuso 22 (meridiano central −51°).

function utmParaLatLng(E, N, fuso = 22) {
  const a = 6378137;
  const f = 1 / 298.257222101;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const x = E - 500000;
  const y = N - 10000000;
  const lon0 = (((fuso - 1) * 6 - 180 + 3) * Math.PI) / 180;
  const mu = y / k0 / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(p1) ** 2;
  const T1 = Math.tan(p1) ** 2;
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2);
  const R1 = (a * (1 - e2)) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5;
  const D = x / (N1 * k0);
  const lat = p1 - ((N1 * Math.tan(p1)) / R1) * (D ** 2 / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24
    + ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lon = lon0 + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5) / 120) / Math.cos(p1);
  return { lat: (lat * 180) / Math.PI, lng: (lon * 180) / Math.PI };
}

/** Número no formato brasileiro (6.993.949,277) ou internacional (6996081.8901). */
function num(s) {
  s = String(s).trim();
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  if ((s.match(/\./g) || []).length > 1) return Number(s.replace(/\./g, ''));
  return Number(s);
}

/** Lê um par E/N (ou X/Y) de um texto como "E 741.370,689 / N 6.993.949,277". */
function lerUtm(txt) {
  const v = {};
  for (const m of String(txt).matchAll(/\b([ENXY])\s*:?\s*([\d.,]*\d)/g)) {
    const k = m[1] === 'X' ? 'E' : m[1] === 'Y' ? 'N' : m[1];
    if (!v[k]) v[k] = num(m[2]);
  }
  return v.E && v.N ? v : null;
}

/** Lista de vértices, um por linha: "E N" (ex.: "741370,689 6993949,277") ou com rótulos E/N. */
function lerVertices(texto) {
  const pts = [];
  for (const linha of String(texto || '').split(/\r?\n/)) {
    if (!linha.trim()) continue;
    let v = lerUtm(linha);
    if (!v) {
      const nums = linha.match(/\d[\d.,]*\d/g);
      if (nums && nums.length >= 2) v = { E: num(nums[0]), N: num(nums[1]) };
    }
    if (!v) return { erro: `Linha não reconhecida: "${linha.trim()}"` };
    if (v.E > v.N) [v.E, v.N] = [v.N, v.E]; // aceita a ordem N E
    const p = utmParaLatLng(v.E, v.N);
    if (!dentroDePortoBelo(p)) return { erro: `Vértice fora de Porto Belo: "${linha.trim()}". Confira o fuso (22S) e o datum (SIRGAS 2000).` };
    pts.push([+p.lat.toFixed(7), +p.lng.toFixed(7)]);
  }
  return { pontos: pts };
}

// Região de Porto Belo (com folga).
const dentroDePortoBelo = (p) => p.lat > -27.3 && p.lat < -27.05 && p.lng > -48.75 && p.lng < -48.45;

module.exports = { utmParaLatLng, lerUtm, lerVertices, dentroDePortoBelo };
