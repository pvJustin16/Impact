"""Packs the page, the sample data and the in-browser server into one file: docs/index.html.

GitHub Pages serves the docs folder, so this file is the public demo.

    python build_demo.py
"""
import base64
import json
from pathlib import Path

HERE = Path(__file__).parent
SEARCH = ("Impact is a demo web app for volunteering. People log volunteer hours in a social feed and send thanks; "
          "organisations confirm hours, keep a volunteer register and track insurance cover. A mosaic fills with one tile "
          "per hour. Works in English and Italian with invented sample data. Like Strava for volunteers.")


def read(path):
    return (HERE / path).read_text(encoding="utf-8")


def build():
    font = base64.b64encode((HERE / "static/red-hat-display.woff2").read_bytes()).decode()
    css = read("static/style.css").replace("url(red-hat-display.woff2)", f"url(data:font/woff2;base64,{font})")
    sample = json.dumps(json.loads(read("sample_data.json")), ensure_ascii=False).replace("<", "\\u003c")
    page = read("static/index.html")
    swaps = {
        "<title>Impact</title>": f'<title>Impact</title>\n<meta name="claude:search" content="{SEARCH}">',
        '<link rel="stylesheet" href="style.css">': f"<style>\n{css}</style>",
        '<script src="words.js"></script>': f"<script>\n{read('static/words.js')}</script>",
        '<script src="app.js"></script>': f"<script>window.IMPACT_SAMPLE = {sample};</script>\n<script>\n{read('demo/demo.js')}</script>\n<script>\n{read('static/app.js')}</script>",
    }
    for old, new in swaps.items():
        if page.count(old) != 1:
            raise SystemExit(f"index.html should contain this line once: {old}")
        page = page.replace(old, new)
    return page


if __name__ == "__main__":
    (HERE / "docs").mkdir(exist_ok=True)
    (HERE / "docs/index.html").write_text(build(), encoding="utf-8")
    print("Wrote docs/index.html")
