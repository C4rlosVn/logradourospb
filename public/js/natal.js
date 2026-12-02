// Clima de Natal: neve, luzinhas e mensagem, de 1º de dezembro a 6 de janeiro. Cada pessoa pode desligar no menu.
// Usa só as cores institucionais e não altera o logotipo nem as ondas.
import { ic } from './util.js';

const CHAVE = 'natal-desligado';
const naEpoca = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
const desligado = () => { try { return localStorage.getItem(CHAVE) === '1'; } catch { return false; } };
const ligado = () => naEpoca() && !desligado();

// Varal de luzes: um trecho em curva, repetido até preencher a largura.
const LAMPADAS = [[10, 8], [32, 17], [60, 21], [88, 17], [110, 8]];
const trecho = (k) => `<svg viewBox="0 0 120 36"><path d="M0 2 Q60 36 120 2" fill="none" stroke="#003d66" stroke-opacity=".6" stroke-width="2"/>${LAMPADAS.map(([x, y], n) =>
  `<g class="natal-l natal-l${(k * 5 + n) % 4}"><rect x="${x - 2}" y="${y - 3}" width="4" height="4" rx="1" fill="#003d66"/><ellipse cx="${x}" cy="${y + 6}" rx="4" ry="6"/></g>`).join('')}</svg>`;
const luzes = (n = 16) => `<div class="natal-luzes" aria-hidden="true">${Array.from({ length: n }, (_, k) => trecho(k)).join('')}</div>`;

// Neve: pontos e alguns flocos. Posições fixas por conta (sem sorteio), para não "pular" quando a tela é redesenhada.
const neve = (n) => `<div class="natal-neve" aria-hidden="true">${Array.from({ length: n }, (_, i) => {
  const floco = i % 4 === 0;
  return `<i class="${floco ? 'floco' : ''}" style="left:${(i * 37 + 4) % 98}%;--t:${floco ? 11 + (i % 3) * 3 : 3 + (i % 3)}px;--d:${10 + ((i * 5) % 9)}s;--a:-${(i * 7) % 19}s">${floco ? ic('floco') : ''}</i>`;
}).join('')}</div>`;

// Pinheiro com presentes, sobre as ondas da faixa de boas-vindas.
const BOLAS = [[84, 52, 'f15a30'], [104, 46, 'ffcb04'], [76, 82, '00bfd7'], [98, 80, 'f15a30'], [116, 84, 'ffcb04'], [64, 112, 'ffcb04'], [86, 113, 'f15a30'], [108, 110, '00bfd7'], [125, 115, 'f15a30']];
const cena = (classe = 'natal-cena') => `<svg class="${classe}" viewBox="0 0 190 150" aria-hidden="true">
  <ellipse cx="95" cy="142" rx="92" ry="8" fill="#003d66" opacity=".18"/>
  <rect x="86" y="118" width="16" height="24" rx="2" fill="#7a4d0b"/>
  <path d="M94 62 L142 122 Q94 134 46 122 Z" fill="#008463"/><path d="M94 40 L132 92 Q94 103 56 92 Z" fill="#00966f"/><path d="M94 20 L122 63 Q94 72 66 63 Z" fill="#00a77e"/>
  <path d="M68 62 Q94 72 120 62 M58 91 Q94 104 130 91 M49 121 Q94 134 139 121" fill="none" stroke="#fff0d9" stroke-width="3" stroke-linecap="round"/>
  <path class="natal-estrela" d="M94 3 l4.6 9.6 10.6 1.4 -7.8 7.3 2 10.5 -9.4 -5.2 -9.4 5.2 2 -10.5 -7.8 -7.3 10.6 -1.4 z" fill="#ffcb04"/>
  ${BOLAS.map(([x, y, c], n) => `<circle class="natal-bola" style="--a:-${((n * 4) % 9) / 4}s" cx="${x}" cy="${y}" r="4.6" fill="#${c}"/>`).join('')}
  <rect x="22" y="114" width="36" height="28" rx="3" fill="#f15a30"/><rect x="36" y="114" width="8" height="28" fill="#ffcb04"/><path d="M40 114 q-16 -16 -14 -3 q2 5 14 3 q16 -16 14 -3 q-2 5 -14 3" fill="#ffcb04"/>
  <rect x="128" y="120" width="44" height="22" rx="3" fill="#0072bc" stroke="#fff" stroke-opacity=".35"/><rect x="145" y="120" width="9" height="22" fill="#00bfd7"/><path d="M149 120 q-15 -14 -13 -2 q2 4 13 2 q15 -14 13 -2 q-2 4 -13 2" fill="#00bfd7"/>
  <rect x="58" y="126" width="22" height="16" rx="2" fill="#ffcb04"/><rect x="67" y="126" width="5" height="16" fill="#f15a30"/>
</svg>`;

// Enfeites pendurados (login).
const PENDENTES = [['f15a30', 96, 'bola'], ['ffcb04', 150, 'estrela'], ['00bfd7', 74, 'bola'], ['00a77e', 186, 'bola'], ['ffcb04', 118, 'bola']];
const desenho = { estrela: (c) => `<path d="M20 6 l5 10.4 11.4 1.6 -8.3 7.9 2 11.3 -10.1 -5.4 -10.1 5.4 2 -11.3 -8.3 -7.9 11.4 -1.6 z" fill="#${c}"/>`,
  bola: (c) => `<rect x="16" y="4" width="8" height="6" rx="1.5" fill="#fff0d9"/><circle cx="20" cy="26" r="16" fill="#${c}"/><path d="M5 24 q15 8 30 0 M6 31 q14 7 28 0" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2"/><ellipse cx="14" cy="19" rx="3.5" ry="5" fill="#fff" opacity=".4"/>` };
const pendentes = () => `<div class="natal-pendentes" aria-hidden="true">${PENDENTES.map(([c, h, t], k) => `<span style="--h:${h}px;--a:-${k * 0.9}s"><svg viewBox="0 0 40 48">${desenho[t](c)}</svg></span>`).join('')}</div>`;

function mensagem(d = new Date()) {
  if (d.getMonth() === 0) return 'Feliz Ano Novo!';
  const faltam = 25 - d.getDate();
  if (faltam > 1) return `Faltam ${faltam} dias para o Natal`;
  if (faltam === 1) return 'Amanhã é Natal!';
  return faltam === 0 ? 'Feliz Natal!' : 'Boas festas e feliz Ano Novo!';
}

/** Enfeites da faixa de boas-vindas (vazio fora da época ou desligado). */
export const natalFaixa = () => (ligado() ? luzes() + neve(22) + cena() : '');
export const natalMensagem = () => (ligado() ? `<span class="natal-msg">${ic('natal')}${mensagem()}</span>` : '');
/** Enfeites da página de login. */
export const natalLogin = () => (ligado() ? luzes() + pendentes() + neve(36) : '');

/** Liga os enfeites do menu e o botão de ligar e desligar. `aoTrocar` redesenha a tela atual. */
export function iniciarNatal(aoTrocar) {
  const lateral = document.querySelector('.lateral');
  const botao = document.getElementById('menu-natal');
  const aplicar = () => {
    lateral.querySelectorAll(':scope > .natal-luzes, :scope > .natal-neve, :scope > .natal-menu').forEach((e) => e.remove());
    if (ligado()) {
      lateral.insertAdjacentHTML('afterbegin', luzes(4) + neve(16));
      document.getElementById('area-usuario').insertAdjacentHTML('beforebegin', cena('natal-menu'));
    }
    botao.hidden = !naEpoca();
    botao.setAttribute('aria-pressed', String(ligado()));
    botao.querySelector('span').textContent = ligado() ? 'Desligar o clima de Natal' : 'Ligar o clima de Natal';
  };
  botao.onclick = () => {
    try { desligado() ? localStorage.removeItem(CHAVE) : localStorage.setItem(CHAVE, '1'); } catch {}
    aplicar();
    aoTrocar();
  };
  aplicar();
}
