// Utilitários compartilhados da interface.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const ic = (nome, extra = '') => `<svg class="icone ${extra}" aria-hidden="true"><use href="img/icones.svg#i-${nome}"/></svg>`;

/** Remove acentos, caixa e pontuação (ponto, aspas, apóstrofo, crase) para buscas: "1.253" = "1253", "D'Aquino" = "D`Aquino". */
export const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/["'`´“”‘’.]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Abre uma tela pelo endereço; se já estiver nela, redesenha. */
export function irPara(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

export const NAO_INFORMADO = 'Não informado';
export const ni = (v) => (v ? esc(v) : `<span class="nao-informado">${NAO_INFORMADO}</span>`);
export const fmtNum = (n) => Number(n).toLocaleString('pt-BR');
export const fmtBytes = (n) => (n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
export const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

export class ErroApi extends Error {
  constructor(msg, status, dados) {
    super(msg);
    this.status = status;
    this.dados = dados;
  }
}

export async function api(url, { method = 'GET', body, form } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (form) opts.body = form;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ErroApi('Não foi possível conectar ao servidor.', 0);
  }
  const dados = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && url !== '/api/login') document.dispatchEvent(new CustomEvent('sessao-expirada'));
    throw new ErroApi(dados.erro || 'Erro inesperado.', res.status, dados);
  }
  return dados;
}

export function toast(msg, tipo = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + tipo;
  el.innerHTML = ic(tipo === 'erro' ? 'alerta' : 'ok') + '<span></span>';
  el.lastChild.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), tipo === 'erro' ? 6000 : 3500);
}

// Janelas abertas, na ordem em que foram abertas.
const abertos = [];
/** Fecha todas as janelas (ao mudar de tela, ex.: botão Voltar do navegador). */
export const fecharModais = () => [...abertos].reverse().forEach((fechar) => fechar());
/** Tira as janelas da página sem fechá-las (sessão expirada). Devolve a função que as põe de volta. */
export function guardarModais() {
  const raiz = document.getElementById('modais');
  const nos = [...raiz.children];
  if (!nos.length) return null;
  nos.forEach((n) => n.remove());
  return () => {
    nos.forEach((n) => raiz.appendChild(n));
    document.body.style.overflow = 'hidden';
  };
}

/**
 * Abre um modal. `render(corpo, fechar)` preenche o conteúdo.
 * Retorna a função de fechar.
 */
export function abrirModal({ titulo, classe = '', html, rodape = '', aoAbrir, aoFechar }) {
  const raiz = document.getElementById('modais');
  const anterior = document.activeElement;
  const fundo = document.createElement('div');
  fundo.className = 'modal-fundo';
  fundo.innerHTML = `
    <div class="modal ${classe}" role="dialog" aria-modal="true" aria-labelledby="mt">
      <div class="modal-cab"><h2 id="mt">${esc(titulo)}</h2>
        <button class="icone-btn" data-fechar aria-label="Fechar">${ic('fechar')}</button></div>
      <div class="modal-corpo">${html}</div>
      ${rodape ? `<div class="modal-rodape">${rodape}</div>` : ''}
    </div>`;
  raiz.appendChild(fundo);
  document.body.style.overflow = 'hidden';
  const fechar = () => {
    if (!abertos.includes(fechar)) return;
    abertos.splice(abertos.indexOf(fechar), 1);
    fundo.remove();
    document.removeEventListener('keydown', onKey);
    if (!raiz.children.length) document.body.style.overflow = '';
    aoFechar?.();
    anterior?.focus?.();
  };
  const onKey = (e) => {
    if (raiz.lastElementChild !== fundo) return;
    if (e.key === 'Escape') return fechar();
    // Mantém o foco do teclado dentro da janela aberta.
    if (e.key === 'Tab') {
      const foco = [...fundo.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select, textarea, iframe, [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null || el.tagName === 'IFRAME');
      if (!foco.length) return;
      const [primeiro, ultimo] = [foco[0], foco[foco.length - 1]];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
      else if (!fundo.contains(document.activeElement)) { e.preventDefault(); primeiro.focus(); }
    }
  };
  abertos.push(fechar);
  document.addEventListener('keydown', onKey);
  fundo.addEventListener('mousedown', (e) => {
    if (e.target === fundo) fundo.dataset.clicouFora = '1';
  });
  fundo.addEventListener('click', (e) => {
    if (e.target === fundo && fundo.dataset.clicouFora) fechar();
    delete fundo.dataset.clicouFora;
    if (e.target.closest('[data-fechar]')) fechar();
  });
  const modal = fundo.querySelector('.modal');
  aoAbrir?.(modal, fechar);
  (modal.querySelector('[autofocus]') || modal.querySelector('input, select, textarea, button:not([data-fechar])'))?.focus();
  return fechar;
}

/** Diálogo de confirmação. Resolve true/false. */
export function confirmar({ titulo, mensagem, botao = 'Confirmar', perigo = false }) {
  return new Promise((resolve) => {
    let ok = false;
    abrirModal({
      titulo,
      html: `<p style="margin:0">${mensagem}</p>`,
      rodape: `<button class="btn" data-fechar>Cancelar</button>
               <button class="btn ${perigo ? 'btn-perigo-cheio' : 'btn-primario'}" data-ok>${esc(botao)}</button>`,
      aoAbrir: (m, fechar) => {
        const b = m.querySelector('[data-ok]');
        b.addEventListener('click', () => {
          ok = true;
          fechar();
        });
        setTimeout(() => b.focus());
      },
      aoFechar: () => resolve(ok),
    });
  });
}

/** Mostra erros de validação em um formulário. */
export function mostrarErro(form, msg) {
  let box = form.querySelector('.alerta.erro');
  if (!msg) return box?.remove();
  if (!box) {
    box = document.createElement('div');
    box.className = 'alerta erro';
    box.setAttribute('role', 'alert');
    form.prepend(box);
  }
  box.innerHTML = ic('alerta') + '<span></span>';
  box.lastChild.textContent = msg;
}

export function ocupado(botao, sim, texto = 'Salvando…') {
  if (sim) {
    botao.dataset.txt = botao.innerHTML;
    botao.disabled = true;
    botao.textContent = texto;
  } else {
    botao.disabled = false;
    if (botao.dataset.txt) botao.innerHTML = botao.dataset.txt;
  }
}
