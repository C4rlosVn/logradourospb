'use strict';
// Gera public/img/icones.svg (sprite) a partir dos ícones Lucide usados na interface.
// Uso: node scripts/gerar-icones.js
const fs = require('node:fs');
const path = require('node:path');
const MAPA = {
  painel: 'layout-dashboard', placa: 'signpost', busca: 'search', mais: 'plus', upload: 'upload',
  editar: 'pencil', lixo: 'trash-2', olho: 'eye', doc: 'file-text', baixar: 'download',
  externo: 'external-link', entrar: 'log-in', sair: 'log-out', fechar: 'x', voltar: 'arrow-left',
  chave: 'key-round', menu: 'menu', alerta: 'circle-alert', lei: 'scale', pin: 'map-pin',
  ok: 'circle-check', pendente: 'circle-dashed', info: 'info', 'arquivo-up': 'file-up',
  anterior: 'chevron-left', proximo: 'chevron-right', usuario: 'user-round', notas: 'notebook-pen',
  planilha: 'file-spreadsheet', ruas: 'route', avenida: 'milestone', servidao: 'footprints',
  outros: 'shapes', total: 'map', link: 'link', limpar: 'rotate-ccw', mapa: 'map-pinned', 'seta-cima': 'chevron-up', 'seta-baixo': 'chevron-down', 'seta-ambas': 'chevrons-up-down',
  'mapa-municipal': 'map', 'eq-administracao': 'landmark', 'eq-educacao': 'graduation-cap', 'eq-infantil': 'baby', 'eq-saude': 'heart-pulse',
  'eq-social': 'hand-heart', 'eq-cultura': 'palette', 'eq-turismo': 'map', 'eq-seguranca': 'shield', 'eq-fundacoes': 'building-2', 'eq-outros': 'map-pin',
  mira: 'crosshair', mover: 'move', imovel: 'land-plot', casa: 'house', camadas: 'layers', novidades: 'megaphone', historico: 'history', natal: 'tree-pine', floco: 'snowflake', conferir: 'clipboard-check',
};
const dir = path.join(path.dirname(require.resolve('lucide-static/package.json')), 'icons');
let out = '<svg xmlns="http://www.w3.org/2000/svg">\n<!-- Ícones Lucide (lucide.dev) — licença ISC -->\n';
for (const [nome, arq] of Object.entries(MAPA)) {
  const svg = fs.readFileSync(path.join(dir, arq + '.svg'), 'utf8');
  const corpo = svg.replace(/<!--.*?-->/s, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim();
  out += `<symbol id="i-${nome}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${corpo.replace(/\s+/g, ' ')}</symbol>\n`;
}
out += '</svg>\n';
fs.writeFileSync(path.join(__dirname, '..', 'public', 'img', 'icones.svg'), out);
console.log(Object.keys(MAPA).length + ' ícones');
