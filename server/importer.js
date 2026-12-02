'use strict';
const XLSX = require('xlsx');
const { db, tx } = require('./db');
const { fold, clean, tipoCanonico, tipoDoNome, formatCep } = require('./normalize');
const auditoria = require('./auditoria');

// Cabeçalhos aceitos (comparados sem acento/caixa/pontuação).
const ALIASES = {
  nome: ['nome_logradouro', 'logradouro', 'nome', 'nome do logradouro', 'denominacao', 'endereco'],
  tipo: ['tipo', 'tipo_logradouro', 'tipo de logradouro', 'tipo logradouro'],
  bairro: ['bairro', 'nome_bairro', 'bairro_logradouro', 'localidade'],
  cep: ['cep', 'cep_logradouro', 'codigo postal'],
  lei: ['lei_logradouro', 'lei', 'leis', 'legislacao', 'lei municipal', 'lei de denominacao', 'numero da lei'],
  codigo: ['codigo_logradouro', 'codigo', 'cod', 'cod_logradouro', 'id'],
  metragem: ['metragem', 'extensao', 'comprimento'],
  inscricao: ['inscricao_fim', 'inscricao', 'inscricao cadastral', 'inscricao_cadastral'],
  observacoes: ['observacoes', 'observacao', 'obs'],
};
const headerKey = (h) => fold(h).replace(/[^a-z0-9]+/g, ' ').trim();
const ALIAS_MAP = {};
for (const [campo, list] of Object.entries(ALIASES)) for (const a of list) ALIAS_MAP[headerKey(a)] = campo;

const CAMPOS_ATUALIZAVEIS = ['codigo', 'tipo', 'bairro', 'cep', 'lei_planilha', 'metragem', 'inscricao'];

function decodeCsv(buf) {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  // Se houver caracteres de substituição, a planilha provavelmente está em Latin-1 (Excel/Windows).
  return utf8.includes('�') ? new TextDecoder('latin1').decode(buf) : utf8;
}

/** Lê XLSX/XLS/CSV e devolve { linhas, colunas, aba, avisos }. */
function lerPlanilha(buffer, nomeArquivo) {
  const ext = String(nomeArquivo || '').toLowerCase().split('.').pop();
  let wb;
  if (ext === 'csv' || ext === 'txt') {
    wb = XLSX.read(decodeCsv(buffer).replace(/^﻿/, ''), { type: 'string', raw: true });
  } else if (['xlsx', 'xls', 'xlsm', 'ods'].includes(ext)) {
    wb = XLSX.read(buffer, { type: 'buffer' });
  } else {
    throw new Error('Formato não suportado. Envie um arquivo .xlsx, .xls ou .csv.');
  }

  // Procura a primeira aba que tenha uma coluna de nome de logradouro.
  for (const aba of wb.SheetNames) {
    const ws = wb.Sheets[aba];
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const matriz = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: true });
    for (let h = 0; h < Math.min(matriz.length, 15); h++) {
      const mapa = {};
      matriz[h].forEach((cab, idx) => {
        const campo = ALIAS_MAP[headerKey(cab)];
        if (campo && mapa[campo] === undefined) mapa[campo] = idx;
      });
      if (mapa.nome === undefined) continue;
      const linhas = [];
      for (let i = h + 1; i < matriz.length; i++) {
        const r = matriz[i];
        const get = (c) => (mapa[c] === undefined ? null : clean(r[mapa[c]]));
        const nome = get('nome');
        if (!nome) continue;
        linhas.push({
          linha: range.s.r + i + 1,
          nome,
          tipoInformado: get('tipo'),
          bairro: get('bairro'),
          cepBruto: get('cep'),
          lei_planilha: get('lei'),
          codigo: get('codigo'),
          metragem: get('metragem'),
          inscricao: get('inscricao'),
          observacoes: get('observacoes'),
        });
      }
      const colunas = Object.keys(mapa);
      return { linhas, colunas, aba };
    }
  }
  throw new Error('Não foi encontrada uma coluna com o nome do logradouro (ex.: "nome_logradouro" ou "Logradouro").');
}

/** Converte linha lida em registro normalizado + avisos. */
function normalizarLinha(l) {
  const avisos = [];
  let tipo = l.tipoInformado ? tipoCanonico(l.tipoInformado) : null;
  if (l.tipoInformado && !tipo) {
    tipo = 'Outro';
    avisos.push(`Tipo "${l.tipoInformado}" não reconhecido; classificado como Outro.`);
  }
  if (!tipo) tipo = tipoDoNome(l.nome);
  let cep = formatCep(l.cepBruto);
  if (cep === undefined) {
    avisos.push(`CEP "${l.cepBruto}" inválido (não possui 8 dígitos); não importado.`);
    cep = null;
  }
  return {
    linha: l.linha,
    nome: l.nome,
    tipo,
    tipoInformado: !!l.tipoInformado,
    bairro: l.bairro,
    cep,
    lei_planilha: l.lei_planilha,
    codigo: l.codigo,
    metragem: l.metragem,
    inscricao: l.inscricao,
    observacoes: l.observacoes,
    avisos,
  };
}

const fingerprint = (r) =>
  ['nome', 'tipo', 'bairro', 'cep', 'lei_planilha', 'codigo', 'metragem', 'inscricao'].map((k) => fold(r[k])).join('|');

/**
 * Compara a planilha com a base atual. Nada é gravado aqui.
 * Retorna listas de novos, atualizados, inalterados e possíveis duplicidades.
 */
function gerarPrevia(lidas) {
  const existentes = db.prepare('SELECT * FROM logradouros').all();
  const porNome = new Map();
  const porCodigo = new Map();
  for (const e of existentes) {
    const k = fold(e.nome);
    if (!porNome.has(k)) porNome.set(k, []);
    porNome.get(k).push(e);
    if (e.codigo) {
      if (!porCodigo.has(e.codigo)) porCodigo.set(e.codigo, []);
      porCodigo.get(e.codigo).push(e);
    }
  }

  const registros = lidas.map(normalizarLinha);

  // 1) Linhas idênticas dentro da própria planilha: importa uma vez só.
  const vistos = new Map();
  const unicos = [];
  const repetidasNoArquivo = [];
  for (const r of registros) {
    const fp = fingerprint(r);
    if (vistos.has(fp)) {
      const orig = vistos.get(fp);
      orig.linhasRepetidas.push(r.linha);
      repetidasNoArquivo.push({ linha: r.linha, nome: r.nome, igualA: orig.linha });
    } else {
      r.linhasRepetidas = [];
      vistos.set(fp, r);
      unicos.push(r);
    }
  }

  // Mesmo nome + bairro + CEP dentro da planilha, mas com outros dados diferentes.
  const grupoArquivo = new Map();
  for (const r of unicos) {
    const k = [fold(r.nome), fold(r.bairro), fold(r.cep)].join('|');
    if (!grupoArquivo.has(k)) grupoArquivo.set(k, []);
    grupoArquivo.get(k).push(r);
  }

  const novos = [];
  const atualizados = [];
  const inalterados = [];
  const duplicidades = [];
  const usados = new Set();

  unicos.forEach((r, idx) => {
    r.chave = 'r' + idx;
    let cands = (porNome.get(fold(r.nome)) || []).filter((e) => !usados.has(e.id));
    // Registros com bairro ou CEP diferentes são logradouros legítimos distintos.
    if (r.bairro) cands = cands.filter((e) => !e.bairro || fold(e.bairro) === fold(r.bairro));
    if (r.cep) cands = cands.filter((e) => !e.cep || e.cep === r.cep);
    if (cands.length > 1 && r.codigo) {
      const porCod = cands.filter((e) => e.codigo === r.codigo);
      if (porCod.length >= 1) cands = [porCod[0]];
    }

    if (cands.length === 1) {
      const e = cands[0];
      usados.add(e.id);
      const mudancas = [];
      for (const campo of CAMPOS_ATUALIZAVEIS) {
        // Tipo deduzido do nome não sobrescreve um tipo corrigido manualmente; só a coluna "tipo" da planilha atualiza.
        if (campo === 'tipo' && !r.tipoInformado) continue;
        const novo = r[campo];
        if (novo && String(novo) !== String(e[campo] ?? '')) mudancas.push({ campo, de: e[campo], para: novo });
      }
      if (r.observacoes && !e.observacoes) mudancas.push({ campo: 'observacoes', de: null, para: r.observacoes });
      if (mudancas.length) atualizados.push({ chave: r.chave, id: e.id, nome: e.nome, linha: r.linha, mudancas, avisos: r.avisos });
      else inalterados.push({ id: e.id, nome: e.nome, linha: r.linha });
      return;
    }

    if (cands.length > 1) {
      duplicidades.push({
        chave: r.chave,
        tipo: 'ambiguo',
        registro: r,
        motivo: `Corresponde a ${cands.length} logradouros já cadastrados com o mesmo nome; não é possível saber qual atualizar.`,
        padraoIncluir: false,
      });
      return;
    }

    // Sem correspondência pelo nome.
    const mesmoNomeOutroLocal = porNome.get(fold(r.nome)) || [];
    const mesmoCodigo = r.codigo ? (porCodigo.get(r.codigo) || []).filter((e) => fold(e.nome) !== fold(r.nome)) : [];
    const irmaos = grupoArquivo.get([fold(r.nome), fold(r.bairro), fold(r.cep)].join('|'));

    if (mesmoCodigo.length === 1 && !mesmoNomeOutroLocal.length) {
      duplicidades.push({
        chave: r.chave,
        tipo: 'codigo',
        registro: r,
        motivo: `O código ${r.codigo} já pertence a "${mesmoCodigo[0].nome}". Pode ser o mesmo logradouro com nome alterado.`,
        padraoIncluir: false,
      });
      return;
    }

    const novo = { chave: r.chave, registro: r, alertas: [] };
    if (mesmoNomeOutroLocal.length) {
      novo.alertas.push(
        'Já existe logradouro com o mesmo nome em ' +
          mesmoNomeOutroLocal.map((e) => `${e.bairro || 'bairro não informado'}${e.cep ? ' / ' + e.cep : ''}`).join('; ') +
          '.'
      );
    }
    if (irmaos && irmaos.length > 1) {
      novo.alertas.push(
        'A planilha contém outras linhas com o mesmo nome, bairro e CEP (linhas ' +
          irmaos.filter((x) => x !== r).map((x) => x.linha).join(', ') +
          ').'
      );
    }
    if (r.linhasRepetidas.length) {
      novo.alertas.push(`Linha repetida de forma idêntica na planilha (linhas ${[r.linha, ...r.linhasRepetidas].join(', ')}); será importada uma única vez.`);
    }
    if (novo.alertas.length && (mesmoNomeOutroLocal.length || (irmaos && irmaos.length > 1))) {
      duplicidades.push({ chave: r.chave, tipo: 'possivel', registro: r, motivo: novo.alertas.join(' '), padraoIncluir: true });
    } else {
      novos.push(novo);
    }
  });

  return {
    totalLinhas: registros.length,
    novos,
    atualizados,
    inalterados,
    duplicidades,
    repetidasNoArquivo,
    avisos: registros.filter((r) => r.avisos.length).map((r) => ({ linha: r.linha, nome: r.nome, avisos: r.avisos })),
  };
}

/** Aplica a prévia. Leis já cadastradas nunca são alteradas. */
function aplicarPrevia(previa, incluirDuplicidades, meta) {
  const incluir = new Set(incluirDuplicidades || []);
  const origem = `Importação de planilha: ${meta.arquivo}`;
  const ins = db.prepare(`INSERT INTO logradouros (codigo, tipo, nome, bairro, cep, lei_planilha, metragem, inscricao, observacoes)
                          VALUES (?,?,?,?,?,?,?,?,?)`);
  const inserir = (r) => {
    let obs = r.observacoes || null;
    if (r.linhasRepetidas && r.linhasRepetidas.length) {
      const nota = `Registro repetido de forma idêntica na planilha de origem (linhas ${[r.linha, ...r.linhasRepetidas].join(' e ')}); importado uma única vez.`;
      obs = obs ? obs + '\n' + nota : nota;
    }
    const { lastInsertRowid } = ins.run(r.codigo, r.tipo, r.nome, r.bairro, r.cep, r.lei_planilha, r.metragem, r.inscricao, obs);
    if (meta.quem) auditoria.criou(meta.quem, 'logradouro', Number(lastInsertRowid), origem); // a carga inicial não é registrada
  };
  return tx(() => {
    let novos = 0;
    let atualizados = 0;
    for (const n of previa.novos) {
      inserir(n.registro);
      novos++;
    }
    for (const d of previa.duplicidades) {
      if (incluir.has(d.chave)) {
        inserir(d.registro);
        novos++;
      }
    }
    for (const a of previa.atualizados) {
      const antes = auditoria.linha('logradouro', a.id);
      if (!antes) continue; // excluído depois da prévia
      const sets = a.mudancas.map((m) => `${m.campo} = ?`).join(', ');
      db.prepare(`UPDATE logradouros SET ${sets}, updated_at = datetime('now','localtime') WHERE id = ?`).run(
        ...a.mudancas.map((m) => m.para),
        a.id
      );
      if (meta.quem) auditoria.alterou(meta.quem, 'logradouro', antes, origem);
      atualizados++;
    }
    const ignorados = previa.duplicidades.filter((d) => !incluir.has(d.chave)).length + previa.repetidasNoArquivo.length;
    db.prepare('INSERT INTO importacoes (arquivo, usuario, novos, atualizados, inalterados, ignorados) VALUES (?,?,?,?,?,?)').run(
      meta.arquivo,
      meta.usuario,
      novos,
      atualizados,
      previa.inalterados.length,
      ignorados
    );
    return { novos, atualizados, inalterados: previa.inalterados.length, ignorados };
  });
}

module.exports = { lerPlanilha, gerarPrevia, aplicarPrevia };
