# tools/conferir_texto.py — roda depois do download, antes de qualquer importação
# Rodar na pasta do projeto: python tools/conferir_texto.py
import json, re, unicodedata
from collections import Counter
from pathlib import Path

def fold(s):
    s = unicodedata.normalize("NFD", str(s))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"\s+", " ", re.sub(r"[\"'“”‘’.,]", "", s)).strip()

PART = {"de", "da", "do", "dos", "das", "e"}
TIPO = re.compile(r"^(rua|avenida|av|servidao|travessa|rodovia|estrada|alameda|praca|calcadao|via|beco)\s+")

def toks(s):
    return [t for t in TIPO.sub("", fold(s)).split() if t and t not in PART]

def presenca(nome, texto):
    N, T = toks(nome), toks(texto)
    if not N or not T: return 0.0
    usados, m = set(), 0
    for n in N:
        j = next((k for k, t in enumerate(T) if k not in usados and (n == t or (len(n) > 3 and n[:4] == t[:4]))), None)
        if j is not None: usados.add(j); m += 1
    return m / len(N)

# Epígrafe: "LEI Nº 467/86" ou "LEI Nº 2435, DE 13 DE SETEMBRO DE 2016", no começo de uma linha.
EPIGRAFE = re.compile(
    r"^\W*LEI\s+(?:MUNICIPAL\s+|ORDIN[AÁ]RIA\s+|COMPLEMENTAR\s+)*(?:N[º°o.]*|N[UÚ]MERO)?\s*(\d[\d.]*)"
    r"(?:\s*/\s*(\d{4}|\d{2})\b|\s*,?\s*DE\s+\d{1,2}\s*[º°]?\s+DE\s+[A-ZÇ]+\s+DE\s+(\d{4}))", re.I | re.M)

def epigrafe_confere(chave, texto):
    """O número/ano da epígrafe (primeira ocorrência nos 1500 caracteres iniciais) é o da chave?"""
    numero, _, ano = chave.partition("/")
    m = EPIGRAFE.search(texto[:1500])
    if not m: return False
    n, a = re.sub(r"\D", "", m.group(1)), m.group(2) or m.group(3)
    return n.lstrip("0") == re.sub(r"\D", "", numero).lstrip("0") and (a == ano if len(a) == 4 else ano.endswith(a))

def conferir(chave, ruas, texto):
    if not texto.strip(): return {"veredito": "revisar", "motivo": "sem_texto"}
    if not epigrafe_confere(chave, texto): return {"veredito": "revisar", "motivo": "cabecalho"}
    # Lei de várias ruas: vale a rua menos citada
    if min((presenca(r, texto) for r in ruas), default=0.0) < 0.6: return {"veredito": "revisar", "motivo": "grafia"}
    return {"veredito": "ok", "motivo": None}

def main():
    dir_ = Path("download-leis")
    caminho = dir_ / "manifest.json"
    if not caminho.exists():
        raise SystemExit("Não há download-leis/manifest.json: nada para conferir.")
    man = json.loads(caminho.read_text(encoding="utf-8"))
    csv = Path("analise-leis/leis-faltantes.csv").read_text(encoding="utf-8-sig").splitlines()[1:]
    ruas = {}
    for l in csv:
        c = l.split(";")
        if len(c) > 2 and c[0].isdigit(): ruas[f"{c[0]}/{c[1]}"] = [r.strip() for r in c[2].split("|")]
    for chave, sinais in man.items():
        txt = dir_ / sinais["texto"] if sinais.get("texto") else None
        texto = txt.read_text(encoding="utf-8", errors="ignore") if txt and txt.is_file() else ""
        sinais["conferencia"] = conferir(chave, ruas.get(chave, []), texto)
    # Só acrescenta "conferencia": os demais campos ficam como estavam. Troca atômica, para não perder o arquivo numa falha.
    tmp = caminho.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(caminho)
    total = Counter(v["conferencia"]["motivo"] or "ok" for v in man.values())
    print(f"{len(man)} leis: " + ", ".join(f"{k} {n}" for k, n in total.most_common()))
    for k, v in man.items():
        if v["conferencia"]["veredito"] != "ok": print("  ", v["conferencia"]["motivo"], k, " | ".join(ruas.get(k, ["?"])))

if __name__ == "__main__":
    main()
