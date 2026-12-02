// Clima de Natal: neve, luzinhas e mensagem, de 1º de dezembro a 6 de janeiro. Cada pessoa pode desligar no menu.
// Usa só as cores institucionais e não altera o logotipo nem as ondas.
import { ic } from './util.js';

const CHAVE = 'natal-desligado';
const naEpoca = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
const desligado = () => { try { return localStorage.getItem(CHAVE) === '1'; } catch { return false; } };
const ligado = () => naEpoca() && !desligado();

const luzes = () => `<div class="natal-luzes" aria-hidden="true">${'<i></i>'.repeat(24)}</div>`;
// Posições fixas por conta (sem sorteio): a neve não "pula" quando a tela é redesenhada.
const neve = (n) => `<div class="natal-neve" aria-hidden="true">${Array.from({ length: n }, (_, i) =>
  `<i style="left:${(i * 37) % 100}%;--t:${3 + (i % 3)}px;--d:${9 + ((i * 5) % 8)}s;--a:-${(i * 7) % 17}s"></i>`).join('')}</div>`;

function mensagem(d = new Date()) {
  if (d.getMonth() === 0) return 'Feliz Ano Novo!';
  const faltam = 25 - d.getDate();
  if (faltam > 1) return `Faltam ${faltam} dias para o Natal`;
  if (faltam === 1) return 'Amanhã é Natal!';
  return faltam === 0 ? 'Feliz Natal!' : 'Boas festas e feliz Ano Novo!';
}

/** Enfeites da faixa de boas-vindas (vazio fora da época ou desligado). */
export const natalFaixa = () => (ligado() ? luzes() + neve(18) : '');
export const natalMensagem = () => (ligado() ? `<span class="natal-msg">${ic('natal')}${mensagem()}</span>` : '');
/** Enfeites da página de login. */
export const natalLogin = () => (ligado() ? luzes() + neve(30) : '');

/** Liga os enfeites do menu e o botão de ligar e desligar. `aoTrocar` redesenha a tela atual. */
export function iniciarNatal(aoTrocar) {
  const lateral = document.querySelector('.lateral');
  const botao = document.getElementById('menu-natal');
  const aplicar = () => {
    lateral.querySelectorAll(':scope > .natal-luzes, :scope > .natal-neve').forEach((e) => e.remove());
    if (ligado()) lateral.insertAdjacentHTML('afterbegin', luzes() + neve(16));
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
