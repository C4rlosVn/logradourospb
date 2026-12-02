import { api, esc, ic, abrirModal, fecharModais, guardarModais, mostrarErro, ocupado, toast } from './util.js';
import { natalLogin } from './natal.js';
import { estado } from './estado.js';

/* ------------------------------------------------------------------ */
/* Página de login (todo o sistema exige autenticação)                 */
/* ------------------------------------------------------------------ */

const telaLogin = document.getElementById('tela-login');
const app = document.getElementById('app');
let aoEntrar = () => {};
let guardado = null; // formulários abertos quando a sessão expirou: { usuarioId, restaurar }

/** Define o que fazer depois de um login bem-sucedido (carregar dados e abrir o sistema). */
export const definirAoEntrar = (fn) => (aoEntrar = fn);

/** Mostra a página de login no lugar do sistema. `aviso` aparece acima do formulário (ex.: sessão expirada). */
export function mostrarLogin(aviso = '') {
  const inicial = estado.precisaConfigurar;
  if (!guardado) fecharModais();
  document.body.style.overflow = '';
  app.hidden = true;
  // Não deixa dados da sessão anterior no HTML escondido.
  document.getElementById('pagina').innerHTML = '';
  document.getElementById('area-usuario').innerHTML = '';
  telaLogin.hidden = false;
  document.title = 'Entrar — Portal de Logradouros';
  telaLogin.innerHTML = `
    <section class="login-marca">
      ${natalLogin()}
      <img class="login-governo" src="img/governo-porto-belo-branco.png" alt="Governo de Porto Belo">
      <div class="login-sistema">
        <span class="login-selo">Prefeitura Municipal de Porto Belo</span>
        <strong>Portal de Logradouros</strong>
        <p>Consulta e gestão dos nomes de ruas, bairros, CEPs e leis de denominação do município.</p>
      </div>
      <div class="login-cena" aria-hidden="true">
        <img class="ilu ilu-sol" src="img/ilustra-sol.svg" alt="">
        <img class="ilu ilu-tucano" src="img/ilustra-tucano.svg" alt="">
        <img class="ilu ilu-igreja" src="img/ilustra-igreja.svg" alt="">
        <img class="ilu ilu-barco" src="img/ilustra-barco.svg" alt="">
        <img class="ilu ilu-camarao" src="img/ilustra-camarao.svg" alt="">
        <img class="login-ondas" src="img/ondas.svg" alt="">
      </div>
    </section>
    <section class="login-area">
      <form class="login-cartao" id="f-login" novalidate>
        <img class="login-logo" src="img/porto-belo.svg" alt="Porto Belo">
        <h1>${inicial ? 'Configuração inicial' : 'Acesse o portal'}</h1>
        <p class="login-sub">${inicial ? 'Nenhum usuário cadastrado. Crie a conta do administrador.' : 'Entre com seu usuário e senha para continuar.'}</p>
        <div class="login-msg"></div>
        ${aviso ? `<div class="alerta aviso" role="status">${ic('info')}<span>${esc(aviso)}</span></div>` : ''}
        ${inicial ? `<div class="campo-bloco"><label class="rotulo" for="l-nome">Nome completo</label>
          <div class="campo-icone">${ic('usuario')}<input class="campo" id="l-nome" name="nome" required maxlength="100" autocomplete="name"></div></div>` : ''}
        <div class="campo-bloco"><label class="rotulo" for="l-usuario">Usuário</label>
          <div class="campo-icone">${ic('usuario')}<input class="campo" id="l-usuario" name="usuario" required autocomplete="username" autocapitalize="off" spellcheck="false" autofocus></div></div>
        <div class="campo-bloco"><label class="rotulo" for="l-senha">Senha</label>
          <div class="campo-icone campo-senha">${ic('chave')}
            <input class="campo" id="l-senha" name="senha" type="password" required autocomplete="${inicial ? 'new-password' : 'current-password'}">
            <button type="button" class="icone-btn" id="l-ver" aria-label="Mostrar senha" title="Mostrar senha">${ic('olho')}</button>
          </div>
          <div class="ajuda" id="l-caps" hidden>${ic('alerta', 'icone-sm')} Caps Lock está ativado.</div>
          ${inicial ? '<div class="ajuda">Mínimo de 8 caracteres.</div>' : ''}</div>
        ${inicial ? `<div class="campo-bloco"><label class="rotulo" for="l-senha2">Confirmar senha</label>
          <div class="campo-icone">${ic('chave')}<input class="campo" id="l-senha2" name="senha2" type="password" required autocomplete="new-password"></div></div>` : ''}
        <button class="btn btn-primario login-botao" id="l-ok" type="submit">${inicial ? 'Criar conta e entrar' : 'Entrar'}${ic('proximo')}</button>
        ${inicial ? '' : `<p class="login-ajuda">${ic('info', 'icone-sm')}Esqueceu a senha? Peça ao administrador do sistema para redefini-la.</p>`}
      </form>
      <p class="login-rodape">Prefeitura Municipal de Porto Belo · Santa Catarina</p>
    </section>`;

  const form = telaLogin.querySelector('#f-login');
  const btn = telaLogin.querySelector('#l-ok');
  const senha = telaLogin.querySelector('#l-senha');
  telaLogin.querySelector('#l-ver').addEventListener('click', (e) => {
    const ver = senha.type === 'password';
    senha.type = ver ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha');
    e.currentTarget.title = ver ? 'Ocultar senha' : 'Mostrar senha';
  });
  const caps = telaLogin.querySelector('#l-caps');
  ['keydown', 'keyup'].forEach((ev) => senha.addEventListener(ev, (e) => (caps.hidden = !e.getModifierState?.('CapsLock'))));
  senha.addEventListener('blur', () => (caps.hidden = true));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
    const d = Object.fromEntries(new FormData(form));
    const invalido = (id, msg) => {
      const c = form.querySelector(id);
      c.setAttribute('aria-invalid', 'true');
      c.focus();
      form.querySelector('.alerta.aviso')?.remove();
      mostrarErro(form.querySelector('.login-msg'), msg);
    };
    if (inicial && !d.nome?.trim()) return invalido('#l-nome', 'Informe o nome completo.');
    if (!d.usuario?.trim()) return invalido('#l-usuario', 'Informe o usuário.');
    if (!d.senha) return invalido('#l-senha', 'Informe a senha.');
    if (inicial && d.senha.length < 8) return invalido('#l-senha', 'A senha deve ter pelo menos 8 caracteres.');
    if (inicial && d.senha !== d.senha2) return invalido('#l-senha2', 'As senhas não conferem.');
    ocupado(btn, true, 'Entrando…');
    try {
      if (inicial) await api('/api/configuracao-inicial', { method: 'POST', body: d });
      else await api('/api/login', { method: 'POST', body: { usuario: d.usuario.trim(), senha: d.senha } });
      const s = await api('/api/sessao');
      estado.usuario = s.usuario;
      estado.precisaConfigurar = s.precisaConfigurar;
      if (s.usuario.trocarSenha) {
        guardado = null;
        return mostrarTrocaSenha(d.senha);
      }
      telaLogin.hidden = true;
      telaLogin.innerHTML = '';
      app.hidden = false;
      await aoEntrar();
      // Mesmo usuário de volta: devolve o formulário que estava aberto, com o que foi digitado.
      if (guardado) {
        const g = guardado;
        guardado = null;
        g.restaurar();
        if (g.usuarioId !== estado.usuario.id) fecharModais();
      }
      toast(`Bem-vindo(a), ${estado.usuario.nome}.`);
    } catch (err) {
      ocupado(btn, false);
      senha.value = '';
      invalido('#l-senha', err.message);
    }
  });
}

/** Primeiro acesso com senha provisória: só entra depois de escolher a própria senha. */
export function mostrarTrocaSenha(atual = '') {
  app.hidden = true;
  telaLogin.hidden = false;
  document.title = 'Nova senha — Portal de Logradouros';
  telaLogin.innerHTML = `<section class="login-area">
      <form class="login-cartao" id="f-troca" novalidate>
        <img class="login-logo" src="img/porto-belo.svg" alt="Porto Belo">
        <h1>Escolha a sua senha</h1>
        <p class="login-sub">A senha atual é provisória. Troque-a para entrar no sistema.</p>
        <div class="login-msg"></div>
        ${atual ? '' : '<div class="campo-bloco"><label class="rotulo" for="t-atual">Senha provisória</label><input class="campo" id="t-atual" type="password" autocomplete="current-password"></div>'}
        <div class="campo-bloco"><label class="rotulo" for="t-nova">Nova senha</label><input class="campo" id="t-nova" type="password" autocomplete="new-password"><div class="ajuda">Mínimo de 8 caracteres.</div></div>
        <div class="campo-bloco"><label class="rotulo" for="t-nova2">Confirmar nova senha</label><input class="campo" id="t-nova2" type="password" autocomplete="new-password"></div>
        <button class="btn btn-primario login-botao" id="t-ok" type="submit">Salvar e entrar${ic('proximo')}</button>
        <button class="btn btn-fantasma login-botao" id="t-sair" type="button">Sair</button>
      </form></section>`;
  const form = telaLogin.querySelector('#f-troca');
  const $ = (s) => form.querySelector(s);
  form.querySelector('input').focus();
  $('#t-sair').onclick = sair;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erro = (msg) => mostrarErro($('.login-msg'), msg);
    const nova = $('#t-nova').value;
    if (nova.length < 8) return erro('A nova senha deve ter pelo menos 8 caracteres.');
    if (nova !== $('#t-nova2').value) return erro('As senhas não conferem.');
    ocupado($('#t-ok'), true);
    try {
      await api('/api/senha', { method: 'POST', body: { atual: atual || $('#t-atual').value, nova } });
      estado.usuario = (await api('/api/sessao')).usuario;
      telaLogin.hidden = true;
      telaLogin.innerHTML = '';
      await aoEntrar();
      toast('Senha definida. Bem-vindo(a)!');
    } catch (err) {
      erro(err.message);
      if ($('#t-ok')) ocupado($('#t-ok'), false);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Área do usuário no menu lateral                                     */
/* ------------------------------------------------------------------ */

export function renderUsuario() {
  const area = document.getElementById('area-usuario');
  if (!estado.usuario) {
    area.innerHTML = '';
    return;
  }
  const iniciais = estado.usuario.nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  area.innerHTML = `
    <div class="usuario">
      <div class="usuario-avatar" aria-hidden="true">${esc(iniciais)}</div>
      <div class="usuario-dados">
        <div class="usuario-nome" title="${esc(estado.usuario.nome)}">${esc(estado.usuario.nome)}</div>
        <div class="usuario-papel">${esc(estado.usuario.usuario)}${estado.usuario.admin ? ' · Administrador' : ''}</div>
      </div>
      <div class="usuario-acoes">
        <button class="icone-btn" id="btn-senha" title="Alterar senha" aria-label="Alterar senha">${ic('chave')}</button>
        <button class="icone-btn" id="btn-sair" title="Sair" aria-label="Sair">${ic('sair')}</button>
      </div>
    </div>`;
  area.querySelector('#btn-sair').onclick = sair;
  area.querySelector('#btn-senha').onclick = trocarSenha;
}

/** Ações de edição: com o sistema todo protegido, o usuário já está autenticado. */
export async function exigirLogin() {
  if (estado.usuario) return true;
  mostrarLogin('Sua sessão expirou. Entre novamente.');
  return false;
}

async function sair() {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  guardado = null;
  fecharModais();
  estado.usuario = null;
  estado.logradouros = [];
  location.hash = '';
  mostrarLogin('Você saiu do sistema.');
}

function trocarSenha() {
  abrirModal({
    titulo: 'Alterar senha',
    html: `<form id="f-senha" novalidate>
      <div class="campo-bloco"><label class="rotulo" for="s-atual">Senha atual</label>
        <input class="campo" id="s-atual" name="atual" type="password" autocomplete="current-password" required></div>
      <div class="campo-bloco"><label class="rotulo" for="s-nova">Nova senha</label>
        <input class="campo" id="s-nova" name="nova" type="password" autocomplete="new-password" required>
        <div class="ajuda">Mínimo de 8 caracteres.</div></div>
      <div class="campo-bloco"><label class="rotulo" for="s-nova2">Confirmar nova senha</label>
        <input class="campo" id="s-nova2" name="nova2" type="password" autocomplete="new-password" required></div>
      <button type="submit" hidden></button></form>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="s-ok">Alterar senha</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#s-ok');
      const enviar = async (e) => {
        e?.preventDefault();
        const d = Object.fromEntries(new FormData(form));
        if ((d.nova || '').length < 8) return mostrarErro(form, 'A nova senha deve ter pelo menos 8 caracteres.');
        if (d.nova !== d.nova2) return mostrarErro(form, 'As senhas não conferem.');
        ocupado(btn, true);
        try {
          await api('/api/senha', { method: 'POST', body: { atual: d.atual, nova: d.nova } });
          fechar();
          toast('Senha alterada.');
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

// Qualquer resposta 401 da API (sessão expirada ou encerrada) leva à página de login.
document.addEventListener('sessao-expirada', () => {
  if (!telaLogin.hidden) return;
  const restaurar = guardarModais();
  guardado = restaurar && estado.usuario ? { usuarioId: estado.usuario.id, restaurar } : null;
  estado.usuario = null;
  mostrarLogin('Sua sessão expirou. Entre novamente.');
});
