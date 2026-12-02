import { api, fold, collator, NAO_INFORMADO } from './util.js';

export const estado = {
  usuario: null,
  precisaConfigurar: false,
  logradouros: null,
  tipos: [],
};

/** O usuário pode fazer isto? (O servidor confere de novo em cada pedido.) */
export const pode = (permissao) => !!estado.usuario && (estado.usuario.admin || (estado.usuario.permissoes || []).includes(permissao));

const ouvintes = new Set();
export const aoMudar = (fn) => (ouvintes.add(fn), () => ouvintes.delete(fn));
export const notificar = () => ouvintes.forEach((fn) => fn());

export async function carregarSessao() {
  const s = await api('/api/sessao');
  estado.usuario = s.usuario;
  estado.precisaConfigurar = s.precisaConfigurar;
}

export async function carregarDados() {
  const [lista, tipos] = await Promise.all([api('/api/logradouros'), estado.tipos.length ? estado.tipos : api('/api/tipos')]);
  estado.tipos = tipos;
  estado.logradouros = lista.map(preparar);
  ordenar();
  return estado.logradouros;
}

/** Categoria usada no dashboard: Rua, Avenida, Servidão ou Outros. */
export const categoria = (t) => (t === 'Rua' || t === 'Avenida' || t === 'Servidão' ? t : 'Outros');
export const temLei = (l) => l.leis.length > 0;
/** Lei marcada para conferência: observação começa com "ATENÇÃO — conferir". Some ao editar a observação da lei. */
export const leiAConferir = (lei) => /ATEN[ÇC][ÃA]O\s*[—-]\s*conferir/i.test(lei.observacoes || '');
export const aConferir = (l) => l.leis.some(leiAConferir);
/** Logradouro cuja lei só tem a transcrição gerada pelo Portal, sem o PDF original. */
export const soTranscricao = (l) => l.leis.some((x) => x.transcricao);
export const nomeBairro = (l) => l.bairro || NAO_INFORMADO;

function preparar(l) {
  const leis = l.leis.flatMap((x) => [`${x.numero}/${x.ano}`, x.numero, `lei ${x.numero}`, String(x.ano)]);
  const cepDig = (l.cep || '').replace(/\D/g, '');
  l._busca = fold([l.nome, l.tipo, l.bairro || NAO_INFORMADO, l.cep, cepDig, l.lei_planilha, l.lei_planilha && `lei ${l.lei_planilha}`, ...leis].join(' | '));
  l._cep = cepDig;
  return l;
}

export function ordenar() {
  // Por bairro e, dentro de cada bairro, em ordem alfabética ("Não informado" ao final).
  estado.logradouros.sort((a, b) => {
    if (!a.bairro !== !b.bairro) return a.bairro ? -1 : 1;
    return collator.compare(a.bairro || '', b.bairro || '') || collator.compare(a.nome, b.nome);
  });
}

export function atualizarLocal(registro) {
  const i = estado.logradouros.findIndex((x) => x.id === registro.id);
  if (i >= 0) estado.logradouros[i] = preparar(registro);
  else estado.logradouros.push(preparar(registro));
  ordenar();
  notificar();
}

export function removerLocal(id) {
  estado.logradouros = estado.logradouros.filter((x) => x.id !== id);
  notificar();
}

export function bairros() {
  const set = new Set(estado.logradouros.filter((l) => l.bairro).map((l) => l.bairro));
  return [...set].sort(collator.compare);
}
