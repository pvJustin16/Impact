"""Packs the page, the sample data and the in-browser server into one file: docs/index.html.

GitHub Pages serves the docs folder, so this file is the public demo.

    python build_demo.py
"""
import base64
import json
from pathlib import Path

HERE = Path(__file__).parent
SEARCH = ("Impact is a demo app for volunteering. People book shifts, log hours, thank each other and see their impact in "
          "charts. Organisations plan shifts, confirm hours, keep a volunteer register and track insurance cover. A blue "
          "progress ring shows the weekly goal. English and Italian, with invented sample data. Like Strava for volunteers.")
SCRIPTS = ["words", "icons", "core", "parts", "views", "app"]


def read(path):
    return (HERE / path).read_text(encoding="utf-8")


def build():
    font = base64.b64encode((HERE / "static/geist.woff2").read_bytes()).decode()
    css = read("static/style.css").replace("url(geist.woff2)", f"url(data:font/woff2;base64,{font})")
    sample = json.dumps(json.loads(read("sample_data.json")), ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    page = read("static/index.html")
    swaps = {
        "<title>Impact</title>": f'<title>Impact</title>\n<meta name="claude:search" content="{SEARCH}">',
        '<link rel="stylesheet" href="style.css">': f"<style>\n{css}</style>",
    }
    for name in SCRIPTS:
        swaps[f'<script src="{name}.js"></script>'] = f"<script>\n{read(f'static/{name}.js')}</script>"
    # The in-browser server has to be there before app.js starts.
    swaps['<script src="app.js"></script>'] = (f"<script>window.IMPACT_SAMPLE = {sample};</script>\n"
                                               f"<script>\n{read('demo/demo.js')}</script>\n" + swaps['<script src="app.js"></script>'])
    for old, new in swaps.items():
        if page.count(old) != 1:
            raise SystemExit(f"index.html should contain this line once: {old}")
        page = page.replace(old, new)
    return page


if __name__ == "__main__":
    (HERE / "docs").mkdir(exist_ok=True)
    (HERE / "docs/index.html").write_text(build(), encoding="utf-8")
    print("Wrote docs/index.html")
