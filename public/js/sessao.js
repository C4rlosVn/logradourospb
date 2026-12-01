import { api, esc, ic, abrirModal, mostrarErro, ocupado, toast } from './util.js';
import { estado, notificar } from './estado.js';

export function renderUsuario() {
  const area = document.getElementById('area-usuario');
  if (estado.usuario) {
    const iniciais = estado.usuario.nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
    area.innerHTML = `
      <div class="usuario">
        <div class="usuario-avatar" aria-hidden="true">${esc(iniciais)}</div>
        <div class="usuario-dados">
          <div class="usuario-nome" title="${esc(estado.usuario.nome)}">${esc(estado.usuario.nome)}</div>
          <div class="usuario-papel">Edição habilitada</div>
        </div>
        <div class="usuario-acoes">
          <button class="icone-btn" id="btn-senha" title="Alterar senha" aria-label="Alterar senha">${ic('chave')}</button>
          <button class="icone-btn" id="btn-sair" title="Sair" aria-label="Sair">${ic('sair')}</button>
        </div>
      </div>`;
    area.querySelector('#btn-sair').onclick = sair;
    area.querySelector('#btn-senha').onclick = trocarSenha;
  } else {
    area.innerHTML = `
      <p class="convite">Consulta livre. Entre para cadastrar e editar.</p>
      <button class="btn btn-menu" id="btn-entrar">${ic('entrar')}Entrar</button>`;
    area.querySelector('#btn-entrar').onclick = () => pedirLogin();
  }
}

/** Abre o login (ou a configuração inicial). Resolve true se autenticou. */
export function pedirLogin() {
  return new Promise((resolve) => {
    let ok = false;
    const inicial = estado.precisaConfigurar;
    abrirModal({
      titulo: inicial ? 'Configuração inicial — criar administrador' : 'Entrar',
      html: `
        <form id="f-login" novalidate>
          <div class="modal-marca"><img src="img/porto-belo.svg" alt="Porto Belo"></div>
          ${inicial ? `<div class="alerta info">Nenhum usuário cadastrado. Crie a conta do administrador para habilitar o cadastro e a edição.</div>
            <div style="margin-bottom:12px"><label class="rotulo" for="l-nome">Nome completo</label>
            <input class="campo" id="l-nome" name="nome" required maxlength="100" autocomplete="name"></div>` : ''}
          <div style="margin-bottom:12px"><label class="rotulo" for="l-usuario">Usuário</label>
            <input class="campo" id="l-usuario" name="usuario" required autocomplete="username" autocapitalize="off" spellcheck="false"></div>
          <div><label class="rotulo" for="l-senha">Senha</label>
            <input class="campo" id="l-senha" name="senha" type="password" required autocomplete="${inicial ? 'new-password' : 'current-password'}">
            ${inicial ? '<div class="ajuda">Mínimo de 8 caracteres.</div>' : ''}</div>
          ${inicial ? `<div style="margin-top:12px"><label class="rotulo" for="l-senha2">Confirmar senha</label>
            <input class="campo" id="l-senha2" name="senha2" type="password" required autocomplete="new-password"></div>` : ''}
          <button type="submit" hidden></button>
        </form>`,
      rodape: `<button class="btn" data-fechar>Cancelar</button>
               <button class="btn btn-primario" id="l-ok">${inicial ? 'Criar e entrar' : 'Entrar'}</button>`,
      aoAbrir: (m, fechar) => {
        const form = m.querySelector('#f-login');
        const btn = m.querySelector('#l-ok');
        const enviar = async (e) => {
          e?.preventDefault();
          const d = Object.fromEntries(new FormData(form));
          if (inicial) {
            if (!d.nome?.trim() || !d.usuario?.trim()) return mostrarErro(form, 'Preencha nome e usuário.');
            if ((d.senha || '').length < 8) return mostrarErro(form, 'A senha deve ter pelo menos 8 caracteres.');
            if (d.senha !== d.senha2) return mostrarErro(form, 'As senhas não conferem.');
          } else if (!d.usuario || !d.senha) return mostrarErro(form, 'Informe usuário e senha.');
          ocupado(btn, true, 'Entrando…');
          try {
            if (inicial) await api('/api/configuracao-inicial', { method: 'POST', body: d });
            else await api('/api/login', { method: 'POST', body: { usuario: d.usuario, senha: d.senha } });
            const s = await api('/api/sessao');
            estado.usuario = s.usuario;
            estado.precisaConfigurar = s.precisaConfigurar;
            ok = true;
            fechar();
            renderUsuario();
            notificar();
            toast(`Bem-vindo(a), ${estado.usuario.nome}.`);
          } catch (err) {
            mostrarErro(form, err.message);
            ocupado(btn, false);
          }
        };
        form.addEventListener('submit', enviar);
        btn.addEventListener('click', enviar);
      },
      aoFechar: () => resolve(ok),
    });
  });
}

/** Garante sessão antes de uma ação de edição. */
export async function exigirLogin() {
  if (estado.usuario) return true;
  return pedirLogin();
}

async function sair() {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  estado.usuario = null;
  renderUsuario();
  notificar();
  toast('Sessão encerrada.');
}

function trocarSenha() {
  abrirModal({
    titulo: 'Alterar senha',
    html: `<form id="f-senha" novalidate>
      <div style="margin-bottom:12px"><label class="rotulo" for="s-atual">Senha atual</label>
        <input class="campo" id="s-atual" name="atual" type="password" autocomplete="current-password" required></div>
      <div style="margin-bottom:12px"><label class="rotulo" for="s-nova">Nova senha</label>
        <input class="campo" id="s-nova" name="nova" type="password" autocomplete="new-password" required>
        <div class="ajuda">Mínimo de 8 caracteres.</div></div>
      <div><label class="rotulo" for="s-nova2">Confirmar nova senha</label>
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

document.addEventListener('sessao-expirada', () => {
  if (!estado.usuario) return;
  estado.usuario = null;
  renderUsuario();
  notificar();
  toast('Sua sessão expirou. Entre novamente.', 'erro');
});
