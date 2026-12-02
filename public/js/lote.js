// Importação de PDFs de leis em lote: arrastar vários PDFs (ou uma pasta), ver a prévia e confirmar.
import { esc, ic, api, toast, abrirModal, mostrarErro, ocupado, fmtNum, fmtBytes } from './util.js';
import { carregarDados, notificar } from './estado.js';
import { exigirLogin } from './sessao.js';

/** Lê arquivos soltos, inclusive o conteúdo de pastas arrastadas. */
async function arquivosDoDrop(dt) {
  const itens = [...(dt.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!itens.length) return [...dt.files];
  const out = [];
  const ler = (entrada) =>
    new Promise((resolve) => {
      if (entrada.isFile) entrada.file((f) => (out.push(f), resolve()), () => resolve());
      else if (entrada.isDirectory) {
        const leitor = entrada.createReader();
        const lote = () =>
          leitor.readEntries(async (ents) => {
            if (!ents.length) return resolve();
            for (const e of ents) await ler(e);
            lote();
          }, () => resolve());
        lote();
      } else resolve();
    });
  for (const e of itens) await ler(e);
  return out;
}

/** Envio com barra de progresso (arquivos grandes). */
function enviar(url, form, aoProgresso) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && aoProgresso(e.loaded / e.total);
    xhr.onload = () => {
      let d = {};
      try { d = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(d);
      else reject(new Error(d.erro || 'Falha no envio.'));
    };
    xhr.onerror = () => reject(new Error('Não foi possível conectar ao servidor.'));
    xhr.send(form);
  });
}

export async function importarPdfsLote() {
  if (!(await exigirLogin())) return;
  let arquivos = [];
  let previa = null;
  abrirModal({
    titulo: 'Importar PDFs de leis em lote',
    classe: 'largo',
    html: `<div id="lt">
      <ul class="dicas">
        <li>Arraste vários PDFs ou uma pasta inteira. Cada arquivo deve ter o <strong>número e o ano da lei no nome</strong>, ex.: <code>1323-2004.pdf</code> ou <code>Lei 1.323 de 2004.pdf</code>.</li>
        <li>Cada PDF é anexado às ruas cuja <strong>lei indicada na planilha</strong> tem o mesmo número/ano. Uma lei de várias ruas é anexada a todas.</li>
        <li>Nada é gravado antes da sua confirmação. Leis já anexadas a uma rua não são duplicadas; se a lei só tem link ou a transcrição do Portal, o PDF enviado entra no lugar.</li>
      </ul>
      <div class="dropzone" id="lt-zona">
        <span class="dropzone-icone">${ic('arquivo-up')}</span>
        <strong>Arraste os PDFs ou a pasta aqui ou <span>clique para selecionar</span></strong>
        <small>Somente PDF · até 25 MB por arquivo · até 600 arquivos</small>
        <input type="file" id="lt-arq" multiple accept="application/pdf,.pdf" aria-label="Selecionar PDFs das leis">
      </div>
      <div id="lt-sel" class="ajuda" style="margin-top:10px"></div>
      <div class="barra" id="lt-prog" style="margin-top:12px" hidden><span style="width:0%"></span></div>
    </div>`,
    rodape: `<button class="btn" data-fechar>Cancelar</button><button class="btn btn-primario" id="lt-ok" disabled>Gerar prévia</button>`,
    aoFechar: () => {
      if (previa && !previa.concluido) api(`/api/leis-lote/${previa.token}`, { method: 'DELETE' }).catch(() => {});
    },
    aoAbrir: (m, fechar) => {
      const corpo = m.querySelector('#lt');
      const btn = m.querySelector('#lt-ok');
      const zona = m.querySelector('#lt-zona');
      const definir = (lista) => {
        arquivos = lista.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
        const outros = lista.length - arquivos.length;
        const total = arquivos.reduce((s, f) => s + f.size, 0);
        m.querySelector('#lt-sel').innerHTML = arquivos.length
          ? `<strong>${fmtNum(arquivos.length)} PDF(s)</strong> selecionado(s) · ${fmtBytes(total)}${outros ? ` · ${outros} arquivo(s) que não são PDF ignorado(s)` : ''}`
          : outros ? 'Nenhum PDF entre os arquivos selecionados.' : '';
        btn.disabled = !arquivos.length;
      };
      m.querySelector('#lt-arq').addEventListener('change', (e) => definir([...e.target.files]));
      ['dragenter', 'dragover'].forEach((ev) => zona.addEventListener(ev, (e) => (e.preventDefault(), zona.classList.add('ativo'))));
      ['dragleave', 'drop'].forEach((ev) => zona.addEventListener(ev, () => zona.classList.remove('ativo')));
      zona.addEventListener('drop', async (e) => {
        e.preventDefault();
        definir(await arquivosDoDrop(e.dataTransfer));
      });

      const ajustes = () => {
        const o = {};
        corpo.querySelectorAll('input[data-ajuste]').forEach((i) => i.value.trim() && (o[i.dataset.ajuste] = i.value.trim()));
        return o;
      };
      const desenhar = () => {
        corpo.innerHTML = htmlPrevia(previa);
        corpo.querySelector('#lt-recalc')?.addEventListener('click', async (e) => {
          ocupado(e.currentTarget, true, 'Atualizando…');
          try {
            Object.assign(previa, await api(`/api/leis-lote/${previa.token}/ajustar`, { method: 'POST', body: { ajustes: ajustes() } }));
            desenhar();
          } catch (err) {
            mostrarErro(corpo, err.message);
          }
        });
        const vinc = previa.arquivos.reduce((s, a) => s + a.ruas.length + a.substituir.length, 0);
        btn.disabled = !vinc;
        btn.textContent = vinc ? `Anexar ${fmtNum(vinc)} PDF(s)` : 'Nada a anexar';
      };

      btn.addEventListener('click', async () => {
        if (!previa) {
          const fd = new FormData();
          arquivos.forEach((f) => fd.append('pdfs', f, f.name));
          const prog = m.querySelector('#lt-prog');
          prog.hidden = false;
          ocupado(btn, true, 'Enviando…');
          try {
            previa = await enviar('/api/leis-lote/previa', fd, (p) => (prog.firstElementChild.style.width = Math.round(p * 100) + '%'));
            ocupado(btn, false);
            desenhar();
          } catch (err) {
            ocupado(btn, false);
            prog.hidden = true;
            mostrarErro(corpo, err.message);
          }
          return;
        }
        ocupado(btn, true, 'Anexando…');
        try {
          const r = await api(`/api/leis-lote/${previa.token}/confirmar`, { method: 'POST', body: { ajustes: ajustes() } });
          previa.concluido = true;
          fechar();
          await carregarDados();
          notificar();
          toast(`${fmtNum(r.vinculos)} lei(s) nova(s) e ${fmtNum(r.substituidas)} PDF(s) incluído(s) em leis já cadastradas.`);
        } catch (err) {
          ocupado(btn, false);
          mostrarErro(corpo, err.message);
        }
      });
    },
  });
}

function htmlPrevia(p) {
  const A = p.arquivos;
  const ok = A.filter((a) => !a.erro && a.ruas.length);
  const troca = A.filter((a) => !a.erro && a.substituir.length);
  const semRua = A.filter((a) => !a.erro && !a.ruas.length && !a.substituir.length);
  const erro = A.filter((a) => a.erro);
  const vinc = ok.reduce((s, a) => s + a.ruas.length, 0);
  const nTroca = troca.reduce((s, a) => s + a.substituir.length, 0);
  const ja = A.reduce((s, a) => s + a.jaVinculadas.length, 0);
  const item = (n, r) => `<div class="item"><div class="num">${fmtNum(n)}</div><div class="rot">${r}</div></div>`;
  const lei = (a) => `Lei ${esc(a.numero)}/${a.ano}`;
  const bloco = (t, n, html, aberto) => (n ? `<details class="lista-import" ${aberto ? 'open' : ''}><summary>${t} (${fmtNum(n)})</summary><div class="itens">${html}</div></details>` : '');
  return `
    <div class="resumo-import">
      ${item(A.length, 'PDFs enviados')}
      ${item(vinc, 'Vínculos a criar')}
      ${item(nTroca, 'PDFs em leis já cadastradas')}
      ${item(ja, 'Já anexadas')}
      ${item(semRua.length, 'Sem rua correspondente')}
      ${item(erro.length, 'Não reconhecidos')}
    </div>
    ${bloco('Não reconhecidos — informe número/ano e clique em "Atualizar prévia"', erro.length,
      erro.map((a) => `<div class="linha"><strong>${esc(a.nome)}</strong> <span class="det">${fmtBytes(a.tamanho)}</span>
        <div class="mud">${esc(a.erro)}</div>
        ${a.erro !== 'Não é um PDF válido.' ? `<input class="campo" style="height:32px;max-width:180px;margin-top:6px" data-ajuste="${a.id}" placeholder="ex.: 1323/2004" aria-label="Número/ano da lei de ${esc(a.nome)}">` : ''}</div>`).join('') +
      (erro.some((a) => a.erro !== 'Não é um PDF válido.') ? `<div class="linha"><button type="button" class="btn btn-pequeno" id="lt-recalc">${ic('limpar')}Atualizar prévia</button></div>` : ''), true)}
    ${bloco('Serão anexadas', ok.length, ok.map((a) => `<div class="linha"><strong>${lei(a)}</strong> <span class="det">· ${esc(a.nome)}</span>
        <div class="mud">→ ${a.ruas.map((r) => `${esc(r.nome)}${r.bairro ? ' (' + esc(r.bairro) + ')' : ''}`).join(', ')}</div>
        ${a.jaVinculadas.length ? `<div class="det">Já anexada em: ${a.jaVinculadas.map((r) => esc(r.nome)).join(', ')}</div>` : ''}</div>`).join(''), true)}
    ${bloco('Entram em leis já cadastradas (no lugar da transcrição ou em lei só com link)', troca.length, troca.map((a) => `<div class="linha"><strong>${lei(a)}</strong> <span class="det">· ${esc(a.nome)}</span>
        <div class="mud">→ ${a.substituir.map((r) => `${esc(r.nome)} (${r.transcricao ? 'substitui a transcrição' : 'só tinha link'})`).join(', ')}</div></div>`).join(''), true)}
    ${bloco('Sem rua correspondente (nenhuma rua indica esta lei, ou todas já a têm)', semRua.length, semRua.map((a) => `<div class="linha"><strong>${lei(a)}</strong> <span class="det">· ${esc(a.nome)}</span>
        ${a.jaVinculadas.length ? `<div class="det">Já anexada em: ${a.jaVinculadas.map((r) => esc(r.nome)).join(', ')}</div>` : '<div class="det">Nenhuma rua tem esta lei indicada na planilha. Use “Cadastrar lei” na rua desejada.</div>'}</div>`).join(''))}`;
}
