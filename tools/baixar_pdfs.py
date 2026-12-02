#!/usr/bin/env python3
"""Baixa PDFs das leis de analise-leis/leis-faltantes.csv de um portal que permita acesso automático.

Pedidos HTTP comuns: sem navegador, sem cookies e sem tentar passar por verificação. Respeita o robots.txt,
faz uma lei por vez com pausa fixa e só segue links do mesmo endereço do portal.
Para no PRIMEIRO bloqueio (401, 403, 429, 503, desafio ou robots.txt): saída 2. Nesse caso, não insista: peça o acervo.

Uso (na pasta do projeto): python tools/baixar_pdfs.py --url-template "https://PORTAL/busca?q={q}"
     marcadores: {q} = "lei NUMERO ANO", {numero}, {ano}
Saída: 0 todas as leis pedidas baixadas | 1 faltou alguma | 2 o portal bloqueou | 4 uso incorreto
Pode ser rodado de novo: pula só o que já foi baixado e tenta outra vez o que falhou.
"""
import argparse, json, re, shutil, subprocess, sys, time
from html.parser import HTMLParser
from pathlib import Path
from urllib import error, request, robotparser
from urllib.parse import quote_plus, unquote, urljoin, urlsplit, urlunsplit, quote

AGENTE = "baixar-pdfs/1.0 (robo)"
MAX_PDF = 25 * 1024 * 1024  # mesmo limite da importação em lote
MAX_HTML = 5 * 1024 * 1024
BLOQUEIO = {401, 403, 429, 503}
DESAFIO = re.compile(rb"<title>\s*(?:Just a moment|Um momento)|challenge-platform|cf[-_]chl", re.I)
# Mesma regra de server/lote.js (lerNome).
NOME = re.compile(r"(?:^|\D)(\d{1,2}\.?\d{3}|\d{1,4})\s*(?:[-_/ ]|\s*de\s*|\s*-\s*)\s*((?:19|20)\d{2})(?!\d)", re.I)


class Bloqueado(Exception):
    pass


class MesmoHost(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl).netloc != urlsplit(req.full_url).netloc:
            raise ValueError(f"redirecionou para outro endereço: {urlsplit(newurl).netloc}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


ABRIR = request.build_opener(MesmoHost)


def baixar(url, limite):
    p = urlsplit(url)  # acentos e espaços do link precisam ir codificados
    url = urlunsplit((p.scheme, p.netloc, quote(p.path, safe="/%:@!$&'()*+,;=~-._"), quote(p.query, safe="=&%/+?:@,;~-._"), ""))
    try:
        with ABRIR.open(request.Request(url, headers={"User-Agent": AGENTE}), timeout=60) as r:
            corpo, cab = r.read(limite + 1), r.headers
    except error.HTTPError as e:
        corpo = e.read(65536)
        if e.code in BLOQUEIO or e.headers.get("cf-mitigated") or DESAFIO.search(corpo):
            raise Bloqueado(f"HTTP {e.code} em {url}") from None
        raise ValueError(f"HTTP {e.code}") from None
    if cab.get("cf-mitigated") or (not corpo.startswith(b"%PDF-") and DESAFIO.search(corpo[:65536])):
        raise Bloqueado(f"desafio em {url}")
    if len(corpo) > limite:
        raise ValueError(f"maior que {limite // 1048576} MB")
    return corpo, cab


def ler_robots(base):
    rp = robotparser.RobotFileParser()
    try:
        corpo, _ = baixar(urljoin(base, "/robots.txt"), 512 * 1024)
        rp.parse(corpo.decode("utf-8", "ignore").splitlines())
    except ValueError as e:
        if not str(e).startswith("HTTP 4"):  # 404: não há regras; erro do servidor: não dá para saber
            raise
        rp.parse([])
    return rp


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.href = [], None

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href, self.texto = dict(attrs).get("href"), ""

    def handle_data(self, data):
        if self.href:
            self.texto += data

    def handle_endtag(self, tag):
        if tag == "a" and self.href:
            self.links.append((self.href.strip(), " ".join(self.texto.split())))
            self.href = None


def achar_pdf(html, url, numero, ano):
    """Link de PDF do mesmo portal cujo nome do arquivo (ou texto do link) traz o número e o ano da lei."""
    p = Links()
    p.feed(html)
    vistos = []
    for href, texto in p.links:
        alvo = urljoin(url, href)
        u = urlsplit(alvo)
        if u.scheme not in ("http", "https") or not re.search(r"\.pdf($|[?&#])", alvo, re.I):
            continue
        vistos.append(alvo)
        for s in (unquote(u.path.rsplit("/", 1)[-1]), texto):
            m = NOME.search(s)
            if m and int(m.group(1).replace(".", "")) == int(numero) and m.group(2) == ano:
                if u.netloc != urlsplit(url).netloc:
                    raise ValueError(f"PDF em outro endereço: {u.netloc}")
                return alvo, vistos
    return None, vistos


def extrair_texto(pdf, txt):
    """Texto para o conferir_texto.py. Sem pdftotext ou PDF digitalizado: None (vai para revisão)."""
    exe = shutil.which("pdftotext")
    if not exe:
        return False
    txt.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run([exe, "-enc", "UTF-8", str(pdf), str(txt)], capture_output=True, timeout=60)
    if r.returncode == 0 and txt.exists() and txt.read_text(encoding="utf-8", errors="ignore").strip():
        return True
    txt.unlink(missing_ok=True)
    return False


def ler_lote(csv):
    out = []
    for l in Path(csv).read_text(encoding="utf-8-sig").splitlines()[1:]:
        c = l.split(";")
        if len(c) > 1 and c[0].isdigit() and re.fullmatch(r"\d{4}", c[1]):
            out.append({"numero": c[0].lstrip("0") or "0", "ano": c[1], "rua": c[2] if len(c) > 2 else ""})
    return out


def eh_pdf(p):
    if not p.is_file():
        return False
    with p.open("rb") as f:
        return f.read(5) == b"%PDF-"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url-template", required=True, help='ex.: "https://PORTAL/busca?q={q}"')
    ap.add_argument("--lote", default="analise-leis/leis-faltantes.csv")
    ap.add_argument("--saida", default="download-leis")
    ap.add_argument("--pausa", type=float, default=5, help="segundos entre pedidos (mínimo 2)")
    ap.add_argument("--limite", type=int, default=0)
    ap.add_argument("--dry", action="store_true", help="só mostra os links achados; não grava nada")
    try:
        a = ap.parse_args()
        u = urlsplit(a.url_template)
        if u.scheme not in ("http", "https") or not u.netloc or "{" in u.netloc:
            raise ValueError("a URL deve começar com http:// ou https://")
        monta = lambda it: a.url_template.format(q=quote_plus(f"lei {it['numero']} {it['ano']}"), numero=it["numero"], ano=it["ano"])
        if monta({"numero": "1", "ano": "2000"}) == monta({"numero": "2", "ano": "2001"}):
            raise ValueError("use {q} ou {numero} e {ano} na URL")
        lote = ler_lote(a.lote)
        if not lote:
            raise ValueError(f"nenhuma lei em {a.lote}")
    except SystemExit as e:
        return 4 if e.code else 0
    except (ValueError, KeyError, IndexError, OSError) as e:
        print(f"Uso incorreto: {e}", file=sys.stderr)
        return 4

    saida = Path(a.saida)
    man_p = saida / "manifest.json"
    man = json.loads(man_p.read_text(encoding="utf-8")) if man_p.exists() else {}

    def salvar():
        if a.dry:
            return
        saida.mkdir(parents=True, exist_ok=True)
        tmp = man_p.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(man_p)

    nome = lambda it: f"{it['numero']}-{it['ano']}"
    chave = lambda it: f"{it['numero']}/{it['ano']}"
    feita = lambda it: bool(man.get(chave(it), {}).get("arquivo")) and eh_pdf(saida / f"{nome(it)}.pdf")
    fila = [it for it in lote if not feita(it)]
    if a.limite:
        fila = fila[: a.limite]
    print(f"{len(lote)} leis na lista, {sum(map(feita, lote))} já baixadas, {len(fila)} nesta rodada.", flush=True)

    ok = erros = 0
    bloqueio = None
    try:
        rp = ler_robots(a.url_template) if fila else None
        pausa = max(2, a.pausa, float((rp and rp.crawl_delay(AGENTE)) or 0))

        def pedir(url, limite):
            if not rp.can_fetch(AGENTE, url):
                raise Bloqueado(f"robots.txt não permite {url}")
            time.sleep(pausa)
            return baixar(url, limite)

        for i, it in enumerate(fila, 1):
            k, reg = chave(it), {"arquivo": None, "texto": None, "rua": it["rua"]}
            try:
                url = monta(it)
                corpo, cab = pedir(url, MAX_HTML)
                link, vistos = achar_pdf(corpo.decode(cab.get_content_charset() or "utf-8", "ignore"), url, it["numero"], it["ano"])
                if not link:
                    raise ValueError(f"PDF não localizado ({len(vistos)} PDFs na página)")
                reg["url"] = link
                if not a.dry:
                    pdf, _ = pedir(link, MAX_PDF)
                    if not pdf.startswith(b"%PDF-"):
                        raise ValueError("o arquivo não é PDF")
                    saida.mkdir(parents=True, exist_ok=True)
                    alvo = saida / f"{nome(it)}.pdf"
                    tmp = alvo.with_suffix(".pdf.tmp")
                    tmp.write_bytes(pdf)
                    tmp.replace(alvo)
                    reg.update(arquivo=alvo.name, bytes=len(pdf))
                    if extrair_texto(alvo, saida / "textos" / f"{nome(it)}.txt"):
                        reg["texto"] = f"textos/{nome(it)}.txt"
                ok += 1
                print(f"[{i}/{len(fila)}] {k} ok  {link if a.dry else reg['bytes']}", flush=True)
            except Bloqueado:
                raise
            except (ValueError, OSError, subprocess.SubprocessError) as e:
                erros += 1
                reg["erro"] = str(e)[:300]
                print(f"[{i}/{len(fila)}] {k} FALHOU: {e}", file=sys.stderr, flush=True)
            man[k] = reg
            salvar()
    except Bloqueado as e:
        bloqueio = str(e)
        print(f"\nPARADO: o portal bloqueou o acesso automático ({e}). Não insista.", file=sys.stderr)
    except (ValueError, OSError) as e:
        erros += 1
        print(f"\nFALHOU antes de começar (robots.txt): {e}", file=sys.stderr)
    except KeyboardInterrupt:
        print("\nInterrompido; rode de novo para continuar.", file=sys.stderr)

    faltam = len(fila) - ok
    resumo = {"pedidas": len(fila), "baixadas" if not a.dry else "links_achados": ok, "falhas": erros, "faltam": faltam, "bloqueio": bloqueio}
    print(json.dumps(resumo, ensure_ascii=False))
    return 2 if bloqueio else 1 if faltam else 0


if __name__ == "__main__":
    sys.exit(main())
