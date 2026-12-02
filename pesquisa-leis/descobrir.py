#!/usr/bin/env python3
"""Descoberta da estrutura do portal (uma vez). Salva descobrir.json."""
import argparse, json, re
from pathlib import Path
from DrissionPage import Chromium, ChromiumOptions

BASE = "https://leis.org/municipais/sc/porto-belo"
ALVO_TESTE = "https://leis.org/municipais/sc/porto-belo/lei/lei-ordinaria/2004/1323/"

def passar(tab, espera=10):
    for _ in range(espera):
        if "cf_clearance" in tab.cookies().as_dict():
            return True
        tab.wait(1)
    return False

def abrir_com_ajuda(tab, url):
    tab.get(url)
    if passar(tab, 6):
        return True
    print("\n>>> Resolva o Cloudflare no Chrome. Quando a página abrir, ENTER aqui.", flush=True)
    input()
    return passar(tab, 25)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", default="descobrir.json")
    a = ap.parse_args()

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
        d["url_base_final"] = tab.url
        d["titulo"] = tab.title

        # 1) A página de município tem busca? Onde ela vai parar?
        d["formularios"] = tab.run_js("""
        return [...document.querySelectorAll('form')].map(f => ({
          action: f.action, method: (f.method||'get').toLowerCase(),
          campos: [...f.elements].map(e => ({nome: e.name, tipo: e.type, valor: e.value})).filter(c => c.nome)
        }));""")
        d["inputs_soltos"] = tab.run_js("""
        return [...document.querySelectorAll("input[type=search],input[type=text]")]
          .map(e => ({nome: e.name, id: e.id, placeholder: e.placeholder})).slice(0, 10);""")

        # 2) A URL sem slug redireciona?
        tab.get(ALVO_TESTE)
        passar(tab, 10)
        d["teste_url_sem_slug"] = {
            "url_final": tab.url,
            "status_visual": tab.title,
            "tem_numero_1323": "1323" in (tab.html or ""),
            "links_pdf": tab.run_js(
                "return [...document.querySelectorAll(\"a[href*='pdf' i], a[href*='.pdf']\")]"
                ".map(a=>a.href).slice(0,10);"),
        }

        # 3) Onde fica o texto da lei nessa página?
        d["candidatos_texto"] = tab.run_js("""
        return ['#texto','.texto','article','.conteudo','main','.lei-texto','.materia']
          .map(s => { const e = document.querySelector(s);
            return e ? {sel: s, tam: e.innerText.length} : null; }).filter(Boolean);""")
        d["amostra_texto"] = (tab.run_js("return document.body.innerText") or "")[:1200]

        Path(a.saida).write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"\nSalvo em {a.saida}. Me manda esse arquivo que eu fecho o script.")
    finally:
        browser.quit()

if __name__ == "__main__":
    main()
