import re
import sqlite3
from pathlib import Path

import pytest

import app as impact
import rules
from build_demo import build
from seed import SAMPLE_PASSWORD, fill

ROOT = Path(__file__).parent.parent


@pytest.fixture
def app(tmp_path):
    path = tmp_path / "test.db"
    made = impact.create_app({"DATABASE": str(path), "TESTING": True})
    db = impact.connect(path)
    fill(db)
    db.commit()
    db.close()
    return made


@pytest.fixture
def db(app):
    db = impact.connect(app.config["DATABASE"])
    yield db
    db.close()


def sign_in(app, name):
    client = app.test_client()
    assert client.post("/api/login", json={"email": f"{name}@example.org", "password": SAMPLE_PASSWORD}).status_code == 200
    return client


def error(response):
    return response.status_code, response.json["error"]


NEW = {"name": "Nadia Bruni", "email": "nadia@example.org", "password": "a-long-password"}


def test_private_pages_need_an_account(app):
    client = app.test_client()
    for path in ("/api/feed", "/api/profile", "/api/org", "/api/org/register.csv"):
        assert error(client.get(path)) == (401, "sign_in_first")


def test_sign_up_rules(app, db):
    client = app.test_client()
    assert error(client.post("/api/signup", json={**NEW, "password": "short"})) == (400, "short_password")
    assert error(client.post("/api/signup", json={**NEW, "email": "nope"})) == (400, "bad_email")
    assert client.post("/api/signup", json=NEW).status_code == 201
    assert error(client.post("/api/signup", json=NEW)) == (409, "email_taken")
    stored = db.execute("SELECT password_hash FROM people WHERE email = ?", (NEW["email"],)).fetchone()[0]
    assert NEW["password"] not in stored


def test_wrong_password(app):
    client = app.test_client()
    for email in ("sara@example.org", "nobody@example.org"):
        assert error(client.post("/api/login", json={"email": email, "password": "wrong"})) == (401, "wrong_login")


def test_only_json_is_accepted(app):
    client = sign_in(app, "sara")
    assert error(client.post("/api/org/insurer-told", data={"a": "b"})) == (400, "bad_request")


def test_from_sign_up_to_confirmed_hours(app):
    nadia, sara = app.test_client(), sign_in(app, "sara")
    nadia.post("/api/signup", json=NEW)
    assert error(nadia.post("/api/organisations/1/join", json={})) == (400, "details_first")
    assert error(nadia.post("/api/details", json={"residence": "Prati, Rome"})) == (400, "need_identity")
    assert nadia.post("/api/details", json={"residence": "Prati, Rome", "birth_date": "1995-05-05", "birth_place": "Rome"}).status_code == 200
    assert nadia.post("/api/organisations/1/join", json={}).status_code == 201
    assert error(nadia.post("/api/organisations/1/join", json={})) == (409, "already_joined")

    shift = {"org_id": 1, "title": "Kitchen", "area": "Ostiense", "done_on": impact.today(), "hours": 2.5}
    assert error(nadia.post("/api/activities", json=shift)) == (403, "not_a_member")

    request = next(r for r in sara.get("/api/org").json["requests"] if r["name"] == NEW["name"])
    assert sara.post(f"/api/org/requests/{request['id']}", json={"accept": True}).status_code == 200
    assert nadia.post("/api/activities", json=shift).status_code == 201

    waiting = next(h for h in sara.get("/api/org").json["waiting"] if h["name"] == NEW["name"])
    assert waiting["covered"] is False  # registered today, so cover starts at midnight
    assert sara.post(f"/api/org/activities/{waiting['id']}", json={"confirm": True}).status_code == 200
    profile = nadia.get("/api/profile").json
    assert profile["total"] == 2.5
    assert profile["memberships"][0]["cover"] == "starts_tonight"


@pytest.mark.parametrize("change, code", [
    ({"hours": 0}, "bad_hours"), ({"hours": 13}, "bad_hours"), ({"hours": 1.3}, "bad_hours"), ({"hours": "2"}, "bad_hours"),
    ({"done_on": "2999-01-01"}, "future_date"), ({"done_on": "yesterday"}, "bad_date"),
    ({"done_on": "2001-01-01"}, "before_start"), ({"title": "  "}, "missing_field"), ({"title": "x" * 121}, "too_long"),
])
def test_hours_are_checked(app, change, code):
    shift = {"org_id": 1, "title": "Kitchen", "area": "Ostiense", "done_on": impact.today(), "hours": 2, **change}
    assert sign_in(app, "sara").post("/api/activities", json=shift).json["error"] == code


def test_feed_hides_full_names_and_other_peoples_waiting_hours(app):
    activities = sign_in(app, "anjali").get("/api/feed").json["activities"]
    assert activities
    assert all(re.fullmatch(r"\S+ \S\.", a["who"]) for a in activities)
    assert all(a["status"] == "confirmed" for a in activities)


def test_thanks_can_be_given_and_taken_back(app):
    client = sign_in(app, "sara")
    pick = lambda: next(a for a in client.get("/api/feed").json["activities"] if not a["mine"] and a["title"] == "Reading corner")
    before = pick()
    client.post(f"/api/activities/{before['id']}/thanks", json={})
    assert pick()["thanks"] == before["thanks"] + 1
    client.post(f"/api/activities/{before['id']}/thanks", json={})
    assert pick()["thanks"] == before["thanks"]
    own = next(a for a in client.get("/api/feed").json["activities"] if a["mine"])
    assert error(client.post(f"/api/activities/{own['id']}/thanks", json={})) == (400, "own_activity")


def test_staff_cannot_touch_another_organisation(app, db):
    lucia = sign_in(app, "lucia")  # she runs organisation 4
    request = db.execute("SELECT id FROM memberships WHERE org_id = 1 AND status = 'requested'").fetchone()[0]
    member = db.execute("SELECT id FROM memberships WHERE org_id = 1 AND status = 'active'").fetchone()[0]
    hours = db.execute("SELECT id FROM activities WHERE org_id = 1 AND status = 'waiting'").fetchone()[0]
    assert error(lucia.post(f"/api/org/requests/{request}", json={"accept": True})) == (404, "not_found")
    assert error(lucia.post(f"/api/org/volunteers/{member}/end", json={})) == (404, "not_found")
    assert error(lucia.post(f"/api/org/activities/{hours}", json={"confirm": True})) == (404, "not_found")
    assert error(sign_in(app, "marco").get("/api/org")) == (403, "staff_only")


def test_ending_adds_an_entry_and_keeps_the_old_one(app, db):
    sara = sign_in(app, "sara")
    count = lambda: db.execute("SELECT COUNT(*) FROM register_entries WHERE org_id = 1").fetchone()[0]
    before = count()
    marco = next(r for r in sara.get("/api/org").json["register"] if r["name"] == "Marco Riva")
    assert sara.post(f"/api/org/volunteers/{marco['membership_id']}/end", json={}).status_code == 200
    assert count() == before + 1
    after = next(r for r in sara.get("/api/org").json["register"] if r["name"] == "Marco Riva")
    assert (after["end"], after["cover"], after["insurer_told"]) == (impact.today(), "ends_tonight", 0)


def test_register_refuses_changes(db):
    for sql in ("UPDATE register_entries SET name = 'X'", "DELETE FROM register_entries"):
        with pytest.raises(sqlite3.IntegrityError):
            db.execute(sql)


def test_check_finds_a_change_made_behind_the_scenes(app, db):
    sara = sign_in(app, "sara")
    good = sara.get("/api/org/check").json
    assert good["broken_at"] is None and good["entries"] == 8
    db.execute("DROP TRIGGER register_no_update")
    db.execute("UPDATE register_entries SET day = '2020-01-01' WHERE org_id = 1 AND number = 3")
    db.commit()
    assert sara.get("/api/org/check").json["broken_at"] == 3


def test_to_do_list(app):
    sara = sign_in(app, "sara")
    data = sara.get("/api/org").json
    assert data["policy_in_force"] and data["policy_days_left"] == 24
    assert {r["name"] for r in data["register"] if not r["insurer_told"]} == {"Tommaso Galli", "Omar Haddad"}
    assert [h["name"] for h in data["uncovered"]] == ["Tommaso Galli"]  # worked on the day he was registered
    sara.post("/api/org/insurer-told", json={})
    assert all(r["insurer_told"] for r in sara.get("/api/org").json["register"])


def test_policy(app):
    sara = sign_in(app, "sara")
    policy = {"insurer": "New", "number": "1", "starts_on": "2026-01-02", "ends_on": "2026-01-01"}
    assert error(sara.post("/api/org/policy", json=policy)) == (400, "bad_period")


def test_csv_cannot_run_formulas(app):
    client = app.test_client()
    client.post("/api/signup", json={**NEW, "name": "=1+1"})
    client.post("/api/details", json={"residence": "Rome", "tax_code": "a" * 16})
    client.post("/api/organisations/1/join", json={})
    sara = sign_in(app, "sara")
    request = next(r for r in sara.get("/api/org").json["requests"] if r["name"] == "=1+1")
    sara.post(f"/api/org/requests/{request['id']}", json={"accept": True})
    assert ",'=1+1," in sara.get("/api/org/register.csv").text


def test_new_organisation(app):
    marco = sign_in(app, "marco")
    org = {"name": "Biblio Tram", "area": "Prenestino", "cause": "learning", "about": ""}
    assert marco.post("/api/organisations", json=org).status_code == 201
    data = marco.get("/api/org").json
    assert data["org"]["name"] == "Biblio Tram" and data["policy"] is None and not data["policy_in_force"]
    assert error(marco.post("/api/organisations", json={**org, "name": "Second"})) == (409, "org_exists")


def test_practice_queries_run(db):
    text = (ROOT / "sql/practice.sql").read_text(encoding="utf-8")
    queries = [q for q in text.split(";") if re.search(r"^\s*(SELECT|WITH)", q, re.M)]
    assert len(queries) == 10
    for query in queries:
        assert db.execute(query).fetchall(), query


def test_demo_page_is_up_to_date():
    assert (ROOT / "docs/index.html").read_text(encoding="utf-8") == build(), "Run: python build_demo.py"


def test_every_word_exists_in_both_languages():
    text = (ROOT / "static/words.js").read_text(encoding="utf-8")
    english, italian = text.split("\n  it: {")
    keys = lambda part: re.findall(r"(?:^|[{,]) *([a-zA-Z_]+): (?=['\"{(])", part, re.M)
    assert len(keys(english)) > 100
    assert keys(english)[1 if keys(english)[0] == "en" else 0:] == keys(italian)
    codes = set(re.findall(r'Problem\("(\w+)"', (ROOT / "app.py").read_text(encoding="utf-8"))) - {"not_found", "staff_only", "bad_request"}
    assert codes <= set(keys(italian))
