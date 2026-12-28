"""The public demo has its own copy of the server, in JavaScript. These tests keep the two equal."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

import app as impact
from build_demo import build

ROOT = Path(__file__).parent.parent


def ahead(days):
    return impact.days_from(impact.today(), days)


EVERYTHING = [["GET", p, None] for p in
              ("/api/me", "/api/home", "/api/explore", "/api/insights", "/api/profile", "/api/org", "/api/org/insights", "/api/org/check")]


@pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")
def test_demo_and_server_give_the_same_answers(app, sign_in, db):
    find = lambda sql: db.execute(sql).fetchone()[0]
    request = find("SELECT id FROM memberships WHERE org_id = 1 AND status = 'requested'")
    waiting = find("SELECT id FROM activities WHERE org_id = 1 AND status = 'waiting'")
    marco = find("SELECT id FROM memberships WHERE org_id = 1 AND person_id = 2")
    shift = find("SELECT id FROM shifts WHERE org_id = 1 AND title = 'Evening kitchen shift' AND day > date('now', '+4 days')")
    after_policy = find("SELECT id FROM shifts ORDER BY day DESC LIMIT 1")
    full = find("SELECT id FROM shifts s WHERE places = (SELECT COUNT(*) FROM bookings WHERE shift_id = s.id)")
    done = {"org_id": 1, "shift_id": 1, "title": "Evening kitchen shift", "area": "Ostiense", "done_on": ahead(-1), "hours": 3.5, "result": 40, "result_kind": "meals"}

    steps = [
        *EVERYTHING,
        ["POST", "/api/activities", done], ["POST", "/api/activities", done],                 # the second one is refused
        ["POST", "/api/activities", {**done, "shift_id": None, "hours": 1.3}],
        ["POST", "/api/activities", {**done, "shift_id": None, "done_on": ahead(1)}],
        ["POST", f"/api/shifts/{shift}/book", {"book": True}], ["POST", f"/api/shifts/{full}/book", {"book": True}],
        ["POST", f"/api/shifts/{after_policy}/book", {"book": True}],
        ["POST", "/api/goal", {"goal": 6.5}], ["POST", "/api/goal", {"goal": 0}],
        ["POST", f"/api/org/requests/{request}", {"accept": True}], ["POST", f"/api/org/activities/{waiting}", {"confirm": True}],
        ["POST", "/api/org/insurer-told", {}], ["POST", f"/api/org/volunteers/{marco}/end", {}],
        ["POST", "/api/org/shifts", {"title": "Extra", "area": "Ostiense", "day": ahead(3), "starts": "09:00", "ends": "11:00", "places": 4, "weeks": 3}],
        ["POST", "/api/org/shifts", {"title": "Extra", "area": "Ostiense", "day": ahead(3), "starts": "11:00", "ends": "09:00", "places": 4, "weeks": 1}],
        *EVERYTHING,
        ["POST", "/api/org/policy", {"insurer": "New", "number": "2", "starts_on": ahead(25), "ends_on": ahead(389)}],
        ["POST", f"/api/shifts/{after_policy}/book", {"book": True}],                          # now it is allowed
        ["POST", f"/api/org/shifts/{shift}/cancel", {}],
        ["POST", "/api/organisations/3/join", {}], ["POST", "/api/organisations/3/join", {}],
        *EVERYTHING,
    ]
    run = subprocess.run(["node", str(ROOT / "tests/run_demo.mjs")], input=json.dumps(steps), capture_output=True, text=True, check=True)
    client = sign_in("sara")
    for (method, path, data), demo in zip(steps, json.loads(run.stdout), strict=True):
        real = client.get(path) if method == "GET" else client.post(path, json=data)
        assert demo == real.json, f"{method} {path}"


def test_demo_page_is_up_to_date():
    assert (ROOT / "docs/index.html").read_text(encoding="utf-8") == build(), "Run: python build_demo.py"


def test_every_word_exists_in_both_languages():
    text = (ROOT / "static/words.js").read_text(encoding="utf-8")
    english, italian = text.split("\n  it: {")
    keys = lambda part: re.findall(r"(?:^\s*|[{,] )([a-zA-Z_]\w*): (?=['\"{(])", part, re.M)
    assert len(keys(italian)) > 200
    assert [k for k in keys(english) if k != "en"] == keys(italian)
    codes = set(re.findall(r'Problem\("(\w+)"', (ROOT / "app.py").read_text(encoding="utf-8")))
    assert codes - {"not_found", "staff_only", "bad_request"} <= set(keys(italian))


def test_every_word_and_icon_used_on_the_page_exists():
    code = "".join((ROOT / f"static/{name}.js").read_text(encoding="utf-8") for name in ("core", "parts", "views", "site", "app"))
    words = (ROOT / "static/words.js").read_text(encoding="utf-8")
    missing = [w for w in set(re.findall(r"\bt\('(\w+)'", code)) if not re.search(rf"\b{w}: ", words)]
    icons = (ROOT / "static/icons.js").read_text(encoding="utf-8")
    missing += [i for i in set(re.findall(r"\b(?:icon|tile|empty|task)\('([\w-]+)'|before: '([\w-]+)'", code)) for i in i if i and f"'{i}':" not in icons]
    assert not missing
