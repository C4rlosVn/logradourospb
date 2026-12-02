#!/usr/bin/env python3
"""Gera leis-leisorg.csv (uma linha por logradouro) e RELATORIO.md a partir de coleta.jsonl."""
import csv, json, re
from collections import Counter
from pathlib import Path
from coletar import fold, nome_sem_tipo, confere, cabecalho, notas_alteracao, SAIDA, AQUI

ROTULO = {
    "confirmada": "Confirmada: o nome aparece no texto da lei",
    "conferir": "Conferir: o nome aparece com diferença de grafia",
    "alterada": "Conferir: a lei foi alterada depois (ver as leis de alteração)",
    "cabecalho": "Conferir: o número/ano escrito na lei difere da planilha",
    "nome_nao_encontrado": "Conferir: a lei existe, mas o nome não aparece no texto",
    "nao_encontrada": "Não encontrada no leis.org",
    "sem_lei": "Planilha sem lei municipal indicada (não pesquisado)",
    "erro": "Erro na consulta",
}
POR_NOME = {"exato": "confirmada", "parcial": "conferir", "nao": "nome_nao_encontrado"}


def trecho(texto, nome):
    """O artigo (ou parágrafo) que cita o logradouro; senão, o Art. 1º."""
    paragrafos = [p.strip() for p in texto.split("\n") if p.strip()]
    alvo = nome_sem_tipo(nome).split()
    for p in paragrafos:
        fp = fold(p)
        if alvo and all(w in fp for w in alvo if len(w) > 2):
            return p[:400]
    for p in paragrafos:
        if re.match(r"art\.?\s*1", fold(p)):
            return p[:400]
    return ""


def main():
    registros = [json.loads(l) for l in SAIDA.read_text(encoding="utf-8").splitlines()]
    linhas = []
    for r in registros:
        for nome, id_ in zip(r["logradouros"], r["ids"]):
            conf = confere(nome, r["texto"]) if r.get("texto") else None
            sit = POR_NOME[conf] if conf else r["situacao"]
            cab, cab_ok = cabecalho(r.get("texto"), r["numero"], r["ano"]) if r.get("texto") else (None, None)
            notas = notas_alteracao(r.get("texto"))
            if cab_ok is False and sit == "confirmada":
                sit = "cabecalho"
            elif notas and sit == "confirmada":
                sit = "alterada"
            if not r["numero"].isdigit():
                sit = "sem_lei"
            outros = "; ".join(f"{o['ano']}: {o['ementa']} ({o['url']})" for o in r.get("mesmo_numero_outro_ano") or [])
            linhas.append({
                "id_logradouro": id_, "logradouro": nome, "lei": r["numero"], "ano": r["ano"],
                "numero_no_texto": cab or "", "numero_ano_conferem": {True: "sim", False: "NÃO", None: ""}[cab_ok],
                "situacao": ROTULO[sit], "ementa": r.get("ementa") or "", "data": r.get("data") or "",
                "vigencia": r.get("status") or "", "link": r.get("url") or "",
                "trecho_da_lei": trecho(r.get("texto") or "", nome), "alteracoes_no_texto": "; ".join(notas), "mesmo_numero_outro_ano": outros, "consulta": r["consulta"], "_sit": sit,
            })
    campos = [k for k in linhas[0] if not k.startswith("_")]
    with open(AQUI / "leis-leisorg.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=campos, delimiter=";", extrasaction="ignore")
        w.writeheader()
        w.writerows(sorted(linhas, key=lambda x: (list(ROTULO).index(x["_sit"]), int(x["ano"] or 0), int(re.sub(r"\D", "", x["lei"]) or 0))))

    ordem = list(ROTULO)
    pior = {}
    for x in linhas:  # a situação de uma lei é a do logradouro dela que mais precisa de atenção
        k = (x["lei"], x["ano"])
        pior[k] = max(pior.get(k, x["_sit"]), x["_sit"], key=ordem.index)
    c_leis = Counter(pior.values())
    c_logs = Counter(x["_sit"] for x in linhas)
    md = [f"# Leis de denominação no leis.org — consulta de {'/'.join(registros[-1]['consulta'][:10].split('-')[::-1])}", "",
          "Fonte: busca do portal leis.org (Porto Belo/SC), uma consulta por lei da lista `analise-leis/leis-faltantes.csv`.",
          "O texto de cada lei foi lido e conferido contra o nome do logradouro. **Nada foi cadastrado no sistema**: o vínculo continua manual,",
          "usando o link de cada linha em `leis-leisorg.csv` (campo \"Link externo\" da lei).", "",
          "| Situação | Leis | Logradouros |", "|---|---:|---:|"]
    for k, rot in ROTULO.items():
        if c_leis[k] or c_logs[k]:
            md.append(f"| {rot} | {c_leis[k]} | {c_logs[k]} |")
    md.append(f"| **Total** | **{len(registros)}** | **{len(linhas)}** |")
    md += ["", f"Número e ano: em {sum(1 for x in linhas if x['numero_ano_conferem'] == 'sim')} logradouros o cabeçalho do texto "
           "(ex.: \"LEI Nº 467/86\") confere com o número/ano da planilha; os que não conferem estão na seção própria."]
    for sit in ("alterada", "cabecalho", "conferir", "nome_nao_encontrado", "nao_encontrada", "erro", "sem_lei"):
        grupo = [x for x in linhas if x["_sit"] == sit]
        if not grupo:
            continue
        md += ["", f"## {ROTULO[sit]}", ""]
        if sit == "sem_lei":
            md.append(", ".join(f"{x['logradouro']} ({x['lei']})" if x["lei"] != "(sem lei indicada)" else x["logradouro"] for x in grupo) + ".")
            continue
        md += ["| Logradouro | Lei | Ementa / trecho |", "|---|---|---|"]
        for x in grupo:
            info = (x["trecho_da_lei"] or x["ementa"] or "—").replace("|", "/")
            if x["alteracoes_no_texto"]:
                info = f"Alterações: {x['alteracoes_no_texto']}. " + info
            if sit == "cabecalho":
                info = f"No texto: Lei nº {x['numero_no_texto']}. " + info
            if x["mesmo_numero_outro_ano"]:
                info += " · Mesmo número em outro ano: " + x["mesmo_numero_outro_ano"].replace("|", "/")
            lei = f"[{x['lei']}/{x['ano']}]({x['link']})" if x["link"] else f"{x['lei']}/{x['ano']}"
            md.append(f"| {x['logradouro']} | {lei} | {info[:400]} |")
    (AQUI / "RELATORIO.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print(dict(c_leis), dict(c_logs))


if __name__ == "__main__":
    main()
