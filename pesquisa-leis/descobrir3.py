#!/usr/bin/env python3
"""Descoberta, parte 3: campos da busca avançada e requisições que ela faz. Salva descobrir3.json."""
import json
from pathlib import Path
from DrissionPage import Chromium, ChromiumOptions
from descobrir import passar, abrir_com_ajuda, BASE

CAMPOS_JS = """
return [...document.querySelectorAll('input, select, textarea, button')].map(e => ({
  tag: e.tagName, tipo: e.type, nome: e.name, id: e.id, ph: e.placeholder || '', txt: (e.innerText || '').trim().slice(0, 40),
  vis: !!(e.offsetWidth || e.offsetHeight), opcoes: e.tagName === 'SELECT' ? [...e.options].map(o => o.value + '=' + o.text).slice(0, 30) : undefined
}));"""


def main():
    co = ChromiumOptions()
    co.set_browser_path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    co.set_user_data_path(str(Path("perfil-leis").resolve()))
    co.set_argument("--window-size=1366,900")
    browser = Chromium(co)
    tab = browser.latest_tab
    d = {}
    try:
        if not abrir_com_ajuda(tab, BASE + "/busca"):
            raise SystemExit("challenge não passou")
        tab.wait(3)
        d["campos"] = tab.run_js(CAMPOS_JS)
        tab.listen.start(targets=True, res_type=("XHR", "Fetch", "Document"))
        campo = tab.ele("css:input[name=searchField]", timeout=5)
        d["campo_usado"] = campo.attrs if campo else None
        if campo:
            campo.input("1323")
            tab.wait(1)
            campo.input("\n")
            tab.wait(5)
        reqs = []
        for p in tab.listen.steps(timeout=3):
            corpo = p.response.body if p.response else None
            reqs.append({
                "url": p.url, "metodo": p.method, "tipo": p.resourceType,
                "post": p.request.postData if p.request else None,
                "status": p.response.status if p.response else None,
                "amostra": (json.dumps(corpo, ensure_ascii=False) if isinstance(corpo, (dict, list)) else str(corpo))[:1500],
            })
        tab.listen.stop()
        d["requisicoes"] = reqs
        d["url_depois"] = tab.url
        d["texto_depois"] = (tab.run_js("return document.querySelector('main')?.innerText || document.body.innerText") or "")[:1500]
        Path("descobrir3.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        print("Salvo em descobrir3.json.", len(reqs), "requisições")
    finally:
        browser.quit()


if __name__ == "__main__":
    main()
