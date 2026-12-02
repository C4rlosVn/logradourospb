// Usuários e permissões (só o administrador).
import { esc, ic, api, toast, abrirModal, mostrarErro, ocupado } from './util.js';

// Conjuntos prontos, para não marcar uma a uma.
const MODELOS = {
  'Só consulta': [],
  'Edição': ['logradouros', 'leis', 'mapa', 'imoveis', 'exportar', 'historico'],
  'Tudo': null,
};
let dados = { permissoes: {}, usuarios: [] };

export async function renderUsuarios(el) {
  el.innerHTML = `<div class="cabecalho"><div><h1>Usuários</h1><p>Quem entra no sistema e o que cada pessoa pode fazer. Só você, administrador, vê esta tela.</p></div>
      <div class="cabecalho-acoes"><button class="btn btn-primario" id="u-novo">${ic('mais')}Adicionar usuário</button></div></div>
    <div class="cartao"><div class="us-lista" id="u-lista"><div class="carregando">Carregando…</div></div></div>`;
  const lista = el.querySelector('#u-lista');
  el.querySelector('#u-novo').onclick = () => formulario(null, atualizar);
  lista.addEventListener('click', (e) => {
    const b = e.target.closest('[data-us]');
    const u = b && dados.usuarios.find((x) => x.id === Number(b.dataset.us));
    if (!u) return;
    if (b.dataset.acao === 'editar') formulario(u, atualizar);
    else formSenha(u, atualizar);
  });
  async function atualizar() {
    try {
      dados = await api('/api/usuarios');
    } catch (err) {
      if (lista.isConnected) lista.innerHTML = `<div class="sem-resultados">${esc(err.message)}</div>`;
      return;
    }
    if (lista.isConnected) lista.innerHTML = dados.usuarios.map(htmlUsuario).join('');
  }
  atualizar();
}

function htmlUsuario(u) {
  const perm = u.admin ? 'Pode tudo' : u.permissoes.map((p) => dados.permissoes[p]).join(' · ') || 'Só consulta';
  return `<div class="us-item ${u.ativo ? '' : 'inativo'}">
    <div class="us-txt"><strong>${esc(u.nome)}${u.admin ? '<span class="selo ok">Administrador</span>' : ''}${u.ativo ? '' : '<span class="selo pendente">Desativado</span>'}${u.trocarSenha ? '<span class="selo conferir">Senha provisória</span>' : ''}</strong>
      <small>${esc(u.usuario)} — ${esc(perm)}</small></div>
    ${u.admin ? '' : `<div class="us-acoes"><button class="btn btn-pequeno" data-us="${u.id}" data-acao="editar">${ic('editar')}Permissões</button>
      <button class="btn btn-pequeno" data-us="${u.id}" data-acao="senha">${ic('chave')}Redefinir senha</button></div>`}
  </div>`;
}

const camposSenha = `<div><label class="rotulo" for="u-senha">Senha provisória</label><input class="campo" id="u-senha" type="password" autocomplete="new-password"><div class="ajuda">Mínimo de 8 caracteres. A pessoa troca no primeiro acesso.</div></div>
  <div><label class="rotulo" for="u-senha2">Confirmar senha</label><input class="campo" id="u-senha2" type="password" autocomplete="new-password"></div>`;
function lerSenha(m) {
  const senha = m.querySelector('#u-senha').value;
  if (senha.length < 8) throw new Error('A senha deve ter pelo menos 8 caracteres.');
  if (senha !== m.querySelector('#u-senha2').value) throw new Error('As senhas não conferem.');
  return senha;
}

function janela({ titulo, html, botao, aoAbrir, enviar, pronto }) {
  abrirModal({
    titulo,
    classe: 'largo',
    html: `<form novalidate>${html}<button type="submit" hidden></button></form>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="u-ok">${botao}</button>`,
    aoAbrir: (m, fechar) => {
      const form = m.querySelector('form');
      const btn = m.querySelector('#u-ok');
      aoAbrir?.(m);
      const mandar = async (e) => {
        e?.preventDefault();
        if (btn.disabled) return;
        ocupado(btn, true);
        try {
          const msg = await enviar(m);
          fechar();
          toast(msg);
          pronto();
        } catch (err) {
          mostrarErro(form, err.message);
          ocupado(btn, false);
        }
      };
      form.addEventListener('submit', mandar);
      btn.addEventListener('click', mandar);
    },
  });
}

function formulario(u, pronto) {
  janela({
    titulo: u ? `Usuário ${u.usuario}` : 'Adicionar usuário',
    botao: u ? 'Salvar' : 'Adicionar',
    pronto,
    html: `<div class="form-grid">
        <div><label class="rotulo" for="u-nome">Nome completo</label><input class="campo" id="u-nome" maxlength="100" value="${esc(u?.nome)}" autocomplete="off"></div>
        ${u ? `<div><span class="rotulo">Acesso</span><label class="check"><input type="checkbox" id="u-ativo" ${u.ativo ? 'checked' : ''}> Ativo (pode entrar no sistema)</label></div>`
          : `<div><label class="rotulo" for="u-usuario">Usuário (para entrar)</label><input class="campo" id="u-usuario" maxlength="40" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="Ex.: maria.silva"></div>${camposSenha}`}
        <div class="inteiro"><span class="rotulo">Permissões <span class="opcional">(consultar é liberado para todos)</span></span>
          <div class="us-modelos">${Object.keys(MODELOS).map((m) => `<button type="button" class="btn btn-pequeno btn-fantasma" data-modelo="${m}">${m}</button>`).join('')}</div>
          <div class="us-perm">${Object.entries(dados.permissoes).map(([k, n]) => `<label class="check"><input type="checkbox" name="perm" value="${k}" ${u?.permissoes.includes(k) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</div></div>
      </div>`,
    aoAbrir: (m) => m.querySelector('.us-modelos').addEventListener('click', (e) => {
      const b = e.target.closest('[data-modelo]');
      if (!b) return;
      const marcar = MODELOS[b.dataset.modelo];
      m.querySelectorAll('[name=perm]').forEach((c) => (c.checked = !marcar || marcar.includes(c.value)));
    }),
    enviar: async (m) => {
      const body = { nome: m.querySelector('#u-nome').value.trim(), permissoes: [...m.querySelectorAll('[name=perm]:checked')].map((c) => c.value) };
      if (!body.nome) throw new Error('Informe o nome.');
      if (u) await api('/api/usuarios/' + u.id, { method: 'PUT', body: { ...body, ativo: m.querySelector('#u-ativo').checked } });
      else await api('/api/usuarios', { method: 'POST', body: { ...body, usuario: m.querySelector('#u-usuario').value.trim(), senha: lerSenha(m) } });
      return u ? 'Usuário atualizado.' : 'Usuário criado.';
    },
  });
}

function formSenha(u, pronto) {
  janela({
    titulo: `Redefinir senha de ${u.nome}`,
    botao: 'Redefinir',
    pronto,
    html: `<div class="alerta info">${ic('info')}<span>A pessoa sai do sistema em todos os computadores e troca a senha no próximo acesso.</span></div><div class="form-grid">${camposSenha}</div>`,
    enviar: async (m) => {
      await api(`/api/usuarios/${u.id}/senha`, { method: 'POST', body: { senha: lerSenha(m) } });
      return 'Senha redefinida.';
    },
  });
}
