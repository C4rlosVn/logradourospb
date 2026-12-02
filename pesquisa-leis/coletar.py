#!/usr/bin/env python3
"""Levanta no leis.org as leis de denominação que faltam (analise-leis/leis-faltantes.csv).

Para cada lei: usa a busca do próprio site (busca?termo=NÚMERO), acha a Lei Ordinária com o mesmo
número e ano, abre a página da lei, lê o texto e confere se o nome de cada logradouro aparece nele.
Grava uma linha por lei em coleta.jsonl e retoma de onde parou se for rodado de novo.
Nada é gravado no sistema: o cadastro das leis continua manual.

Uso: python coletar.py [--limite N] [--pausa SEGUNDOS]
"""
import argparse, csv, json, re, time, unicodedata
from difflib import SequenceMatcher
from pathlib import Path
from DrissionPage import Chromium, ChromiumOptions
from descobrir import passar, abrir_com_ajuda, BASE

AQUI = Path(__file__).parent
ENTRADA = AQUI.parent / "analise-leis" / "leis-faltantes.csv"
SAIDA = AQUI / "coleta.jsonl"
TIPOS = re.compile(r"^(rua|avenida|servidao|travessa|rodovia|estrada|alameda|praca|beco|caminho|via|largo)\s+", re.I)


def fold(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def nome_sem_tipo(nome):
    return TIPOS.sub("", fold(nome)).strip()


def confere(nome, texto):
    """'exato' se o nome inteiro aparece; 'parcial' se todas as palavras significativas aparecem; senão 'nao'."""
    alvo, t = nome_sem_tipo(nome), fold(texto)
    if not alvo:
        return "nao"
    if re.search(r"\b" + re.escape(alvo) + r"\b", t):
        return "exato"
    palavras = [p for p in alvo.split() if len(p) > 2 and p not in ("dos", "das", "de", "da", "do")]
    if palavras and all(re.search(r"\b" + re.escape(p) + r"\b", t) for p in palavras):
        return "parcial"
    # Grafia parecida (ex.: Walendowski x Walendoski): cada palavra tem uma quase igual no texto.
    vocab = set(t.split())
    parecida = lambda p: p in vocab or any(abs(len(p) - len(w)) <= 2 and SequenceMatcher(None, p, w).ratio() >= 0.85 for w in vocab)
    if palavras and all(parecida(p) for p in palavras):
        return "parcial"
    return "nao"


MESES = r"(?:janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)"
CABECALHO = re.compile(
    r"(?<![A-Za-z])LEI\s+(?:MUNICIPAL\s+|ORDIN[AÁ]RIA\s+|COMPLEMENTAR\s+)?(?:N[º°o.]*|NUMERO|NÚMERO)?\s*([\d.]+)"
    r"(?:\s*/\s*(\d{2,4})|,?\s*DE\s+\d{1,2}\s*(?:º|°)?\s+DE\s+" + MESES + r"\s+DE\s+(\d{4}))", re.I)
NOTAS = re.compile(r"\((?:Reda[cç][aã]o dada|Revogad[oa]|Alterad[oa]|Acrescid[oa]|Inclu[ií]d[oa])[^()]{0,120}\)", re.I)


def cabecalho(texto, numero, ano):
    """Número/ano escritos no cabeçalho do texto (ex.: 'LEI Nº 467/86' ou 'LEI Nº 2435, DE 13 DE SETEMBRO DE 2016')."""
    m = CABECALHO.search((texto or "")[:600])
    if not m:
        return None, None
    n, a = m.group(1).replace(".", "").rstrip("."), m.group(2) or m.group(3)
    ano_ok = a == str(ano) if len(a) == 4 else str(ano).endswith(a)
    return f"{n}/{a}", (n.lstrip("0") == str(numero).lstrip("0") and ano_ok)


def notas_alteracao(texto):
    """Notas do texto consolidado, como '(Redação dada pela Lei nº 2931/2020)' ou '(Revogado pela Lei ...)'."""
    vistas = []
    for m in NOTAS.finditer(texto or ""):
        if m.group(0) not in vistas:
            vistas.append(m.group(0))
    return vistas


def buscar(tab, numero, ano):
    """Abre a busca do site e lê a resposta que a própria página recebe."""
    tab.listen.start("normas/_search")
    tab.get(f"{BASE}/busca?termo={numero}")
    passar(tab, 5)
    pacote = tab.listen.wait(timeout=20)
    tab.listen.stop()
    corpo = pacote.response.body if pacote and pacote.response else None
    dados = (corpo or {}).get("data", []) if isinstance(corpo, dict) else []
    mesmas = [n for n in dados if n.get("tipo_slug") == "lei-ordinaria" and str(n.get("numero")) == str(numero)]
    for n in mesmas:
        if str(n.get("ano")) == str(ano):
            return n, mesmas
    return None, mesmas


def ler_lei(tab, slug):
    url = "https://leis.org/municipais/" + slug
    tab.get(url)
    passar(tab, 5)
    tab.wait(2)
    texto = tab.run_js("return document.querySelector('main')?.innerText || document.body.innerText") or ""
    pdfs = tab.run_js("return [...document.querySelectorAll(\"a[href*='.pdf' i], a[href*='pdf' i]\")].map(a => a.href)") or []
    return url, tab.title, texto, sorted(set(pdfs))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limite", type=int, default=0)
    ap.add_argument("--pausa", type=float, default=3.0)
    ap.add_argument("--refazer", default="", help="situações a consultar de novo, ex.: nao_encontrada,erro")
    a = ap.parse_args()
    refazer = set(filter(None, a.refazer.split(",")))
    if refazer and SAIDA.exists():
        manter = [x for x in SAIDA.read_text(encoding="utf-8").splitlines() if json.loads(x)["situacao"] not in refazer]
        SAIDA.write_text("".join(x + "\n" for x in manter), encoding="utf-8")

    with open(ENTRADA, encoding="utf-8-sig", newline="") as f:
        leis = list(csv.DictReader(f, delimiter=";"))
    feitas = set()
    if SAIDA.exists():
        for linha in SAIDA.read_text(encoding="utf-8").splitlines():
            r = json.loads(linha)
            feitas.add((r["numero"], r["ano"]))
    pendentes = [l for l in leis if (l["lei"], l["ano"]) not in feitas]
    if a.limite:
        pendentes = pendentes[: a.limite]
    print(f"{len(leis)} leis na lista, {len(feitas)} já coletadas, {len(pendentes)} nesta rodada.", flush=True)

    co = ChromiumOptions()
    co.set_browser_path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    co.set_user_data_path(str((AQUI / "perfil-leis").resolve()))
    co.set_argument("--window-size=1366,900")
    browser = Chromium(co)
    tab = browser.latest_tab
    try:
        if not abrir_com_ajuda(tab, BASE):
            raise SystemExit("challenge não passou")
        for i, l in enumerate(pendentes, 1):
            nomes = [n.strip() for n in l["logradouros"].split("|")]
            ids = l["ids"].split()
            r = {"numero": l["lei"], "ano": l["ano"], "logradouros": nomes, "ids": ids,
                 "consulta": time.strftime("%Y-%m-%d %H:%M")}
            try:
                norma, mesmas = buscar(tab, l["lei"], l["ano"])
                # Mesmo número em outro ano: guarda as opções para conferência (não escolhe sozinho).
                r["mesmo_numero_outro_ano"] = [
                    {"ano": n.get("ano"), "ementa": n.get("ementa"), "url": "https://leis.org/municipais/" + n["slug"]}
                    for n in mesmas if n is not norma]
                if not norma:
                    r["situacao"] = "nao_encontrada"
                else:
                    time.sleep(a.pausa)
                    url, titulo, texto, pdfs = ler_lei(tab, norma["slug"])
                    if not texto.startswith("Porto Belo/SC"):
                        raise RuntimeError("página da lei veio sem o texto")
                    if "Just a moment" in titulo or "Um momento" in titulo:
                        print("\nVerificação do site apareceu de novo; parando para não forçar.", flush=True)
                        break
                    r.update({"url": url, "ementa": norma.get("ementa"), "data": norma.get("data"),
                              "status": norma.get("status_consolidacao_titulo"), "pdfs": pdfs,
                              "texto": texto[:6000]})
                    r["cabecalho"], r["cabecalho_confere"] = cabecalho(texto, l["lei"], l["ano"])
                    r["conferencia"] = {n: confere(n, texto) for n in nomes}
                    v = set(r["conferencia"].values())
                    r["situacao"] = "confirmada" if v == {"exato"} else "conferir" if v & {"exato", "parcial"} else "nome_nao_encontrado"
            except Exception as e:  # registra e segue para a próxima
                r["situacao"] = "erro"
                r["erro"] = repr(e)[:300]
            with open(SAIDA, "a", encoding="utf-8") as f:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
            print(f"[{i}/{len(pendentes)}] {l['lei']}/{l['ano']}: {r['situacao']}  {nomes[0][:50]}", flush=True)
            time.sleep(a.pausa)
    finally:
        browser.quit()


if __name__ == "__main__":
    main()
