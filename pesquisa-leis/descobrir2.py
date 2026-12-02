#!/usr/bin/env python3
"""Descoberta, parte 2: onde ficam as listagens com os links completos (com slug). Salva descobrir2.json."""
import json, re
from pathlib import Path
from DrissionPage import Chromium, ChromiumOptions
from descobrir import passar, abrir_com_ajuda, BASE

CANDIDATOS = [
    BASE + "/lei/lei-ordinaria/2004/",
    BASE + "/lei/lei-ordinaria/2004",
    BASE + "/lei/lei-ordinaria/",
    BASE + "/lei/",
    BASE + "/leis/",
    BASE + "/lei-ordinaria/2004/",
    BASE + "/?ano=2004",
    BASE + "/busca?q=1323",
    BASE + "/pesquisa?q=1323",
]

LINKS_JS = """
return [...document.querySelectorAll('a[href]')].map(a => ({h: a.href, t: a.innerText.trim().slice(0, 120)}))
  .filter(x => x.h.includes('/porto-belo'));"""


def resumo(tab):
    links = tab.run_js(LINKS_JS) or []
    leis = [l for l in links if re.search(r"/lei/[^/]+/\d{4}/\d+/[^/]+", l["h"])]
    return {
        "url_final": tab.url,
        "titulo": tab.title,
        "total_links": len(links),
        "links_de_lei": len(leis),
        "amostra_leis": leis[:8],
        "outros_links": sorted({l["h"] for l in links if l not in leis})[:60],
        "texto": (tab.run_js("return document.querySelector('main')?.innerText || ''") or "")[:800],
    }


def main():
    co = ChromiumOptions()
    co.set_browser_path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    co.set_user_data_path(str(Path("perfil-leis").resolve()))
    co.set_argument("--window-size=1366,900")
    browser = Chromium(co)
    tab = browser.latest_tab
    d = {}
    try:
        if not abrir_com_ajuda(tab, BASE):
            raise SystemExit("challenge não passou")
        tab.wait(2)
        d["base"] = resumo(tab)
        for url in CANDIDATOS:
            tab.get(url)
            passar(tab, 5)
            tab.wait(2)
            d[url] = resumo(tab)
            print(f"{d[url]['links_de_lei']:4} leis  {d[url]['titulo'][:60]}  <- {url}", flush=True)
        Path("descobrir2.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        print("\nSalvo em descobrir2.json.")
    finally:
        browser.quit()


if __name__ == "__main__":
    main()
