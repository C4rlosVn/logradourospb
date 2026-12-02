'use strict';

/** Remove acentos, caixa e espaços extras — usado em comparações e buscas. */
function fold(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/["'“”‘’.,]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Valores que na planilha significam "sem informação". */
function clean(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  if (s === '' || s === '-' || s === '--' || s === '—') return null;
  return s;
}

const TIPOS = {
  rua: 'Rua',
  avenida: 'Avenida',
  av: 'Avenida',
  servidao: 'Servidão',
  travessa: 'Travessa',
  rodovia: 'Rodovia',
  estrada: 'Estrada',
  alameda: 'Alameda',
  praca: 'Praça',
  beco: 'Beco',
  ladeira: 'Ladeira',
  largo: 'Largo',
  via: 'Via',
};
const TIPOS_LISTA = ['Rua', 'Avenida', 'Servidão', 'Travessa', 'Rodovia', 'Estrada', 'Alameda', 'Praça', 'Beco', 'Ladeira', 'Largo', 'Via', 'Outro'];

function tipoCanonico(t) {
  const f = fold(t);
  if (!f) return null;
  if (TIPOS[f]) return TIPOS[f];
  const hit = TIPOS_LISTA.find((x) => fold(x) === f);
  return hit || null;
}

/** Deduz o tipo a partir da primeira palavra do nome (ex.: "Servidão Berto Costa"). */
function tipoDoNome(nome) {
  const first = String(nome || '').trim().split(/\s+/)[0] || '';
  return TIPOS[fold(first)] || 'Outro';
}

/** CEP: formata quando houver 8 dígitos; caso contrário devolve null (inválido). */
function formatCep(v) {
  const s = clean(v);
  if (!s) return null;
  const d = s.replace(/\D/g, '');
  if (d.length !== 8) return undefined; // sinaliza inválido
  return d.slice(0, 5) + '-' + d.slice(5);
}

/** PDF de transcrição gerado pelo Portal (scripts/anexar-transcricoes-leisorg.js), a ser trocado pelo original. */
const ehTranscricao = (lei) => / - transcricao\.pdf$/i.test(lei.pdf_nome || '') && /PDF: transcri/i.test(lei.observacoes || '');

module.exports = { ehTranscricao, fold, clean, tipoCanonico, tipoDoNome, formatCep, TIPOS_LISTA };
