import re
import sqlite3
from pathlib import Path

import pytest

import app as impact

ROOT = Path(__file__).parent.parent


def error(response):
    return response.status_code, response.json["error"]


NEW = {"name": "Nadia Bruni", "email": "nadia@example.org", "password": "a-long-password"}


def test_private_pages_need_an_account(app):
    client = app.test_client()
    for path in ("/api/home", "/api/explore", "/api/insights", "/api/profile", "/api/org", "/api/org/insights", "/api/org/register.csv"):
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


def test_only_json_is_accepted(sign_in):
    client = sign_in("sara")
    assert error(client.post("/api/org/insurer-told", data={"a": "b"})) == (400, "bad_request")


def test_from_sign_up_to_confirmed_hours(app, sign_in):
    nadia, sara = app.test_client(), sign_in("sara")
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
    assert nadia.get("/api/insights").json["totals"]["hours"] == 2.5
    assert profile["memberships"][0]["cover"] == "starts_tonight"


@pytest.mark.parametrize("change, code", [
    ({"hours": 0}, "bad_hours"), ({"hours": 13}, "bad_hours"), ({"hours": 1.3}, "bad_hours"), ({"hours": "2"}, "bad_hours"),
    ({"done_on": "2999-01-01"}, "future_date"), ({"done_on": "yesterday"}, "bad_date"),
    ({"done_on": "2001-01-01"}, "before_start"), ({"title": "  "}, "missing_field"), ({"title": "x" * 121}, "too_long"),
])
def test_hours_are_checked(change, code, sign_in):
    shift = {"org_id": 1, "title": "Kitchen", "area": "Ostiense", "done_on": impact.today(), "hours": 2, **change}
    assert sign_in("sara").post("/api/activities", json=shift).json["error"] == code


def test_feed_hides_full_names_and_other_peoples_waiting_hours(sign_in):
    activities = sign_in("anjali").get("/api/home").json["feed"]
    assert activities
    assert all(re.fullmatch(r"\S+ \S\.", a["who"]) for a in activities)
    assert all(a["status"] == "confirmed" for a in activities)


def test_thanks_can_be_given_and_taken_back(sign_in):
    client = sign_in("sara")
    pick = lambda: next(a for a in client.get("/api/home").json["feed"] if not a["mine"] and not a["thanked"])
    chosen = pick()
    again = lambda: next(a for a in client.get("/api/home").json["feed"] if a["id"] == chosen["id"])
    for _ in range(2):  # pressing twice still counts once
        client.post(f"/api/activities/{chosen['id']}/thanks", json={"thanks": True})
    assert again()["thanks"] == chosen["thanks"] + 1 and again()["thanked"]
    client.post(f"/api/activities/{chosen['id']}/thanks", json={"thanks": False})
    assert again()["thanks"] == chosen["thanks"]
    own = next(a for a in client.get("/api/home").json["feed"] if a["mine"])
    assert error(client.post(f"/api/activities/{own['id']}/thanks", json={"thanks": True})) == (400, "own_activity")


def test_staff_cannot_touch_another_organisation(db, sign_in):
    lucia = sign_in("lucia")  # she runs organisation 4
    request = db.execute("SELECT id FROM memberships WHERE org_id = 1 AND status = 'requested'").fetchone()[0]
    member = db.execute("SELECT id FROM memberships WHERE org_id = 1 AND status = 'active'").fetchone()[0]
    hours = db.execute("SELECT id FROM activities WHERE org_id = 1 AND status = 'waiting'").fetchone()[0]
    assert error(lucia.post(f"/api/org/requests/{request}", json={"accept": True})) == (404, "not_found")
    assert error(lucia.post(f"/api/org/volunteers/{member}/end", json={})) == (404, "not_found")
    assert error(lucia.post(f"/api/org/activities/{hours}", json={"confirm": True})) == (404, "not_found")
    assert error(sign_in("marco").get("/api/org")) == (403, "staff_only")


def test_ending_adds_an_entry_and_keeps_the_old_one(db, sign_in):
    sara = sign_in("sara")
    count = lambda: db.execute("SELECT COUNT(*) FROM register_entries WHERE org_id = 1").fetchone()[0]
    before = count()
    marco = next(r for r in sara.get("/api/org").json["register"] if r["name"] == "Marco Riva")
    assert sara.post(f"/api/org/volunteers/{marco['membership_id']}/end", json={}).status_code == 200
    assert count() == before + 1
    after = next(r for r in sara.get("/api/org").json["register"] if r["name"] == "Marco Riva")
    assert (after["end"], after["cover"], after["insurer_told"]) == (impact.today(), "ends_tonight", False)


def test_register_refuses_changes(db):
    for sql in ("UPDATE register_entries SET name = 'X'", "DELETE FROM register_entries"):
        with pytest.raises(sqlite3.IntegrityError):
            db.execute(sql)


def test_check_finds_a_change_made_behind_the_scenes(db, sign_in):
    sara = sign_in("sara")
    good = sara.get("/api/org/check").json
    assert good["broken_at"] is None and good["entries"] == 10
    db.execute("DROP TRIGGER register_no_update")
    db.execute("UPDATE register_entries SET day = '2020-01-01' WHERE org_id = 1 AND number = 3")
    db.commit()
    assert sara.get("/api/org/check").json["broken_at"] == 3


def test_to_do_list(sign_in):
    sara = sign_in("sara")
    data = sara.get("/api/org").json
    assert data["policy_in_force"] and data["policy_days_left"] == 24
    assert {r["name"] for r in data["register"] if not r["insurer_told"]} == {"Tommaso Galli", "Omar Haddad"}
    assert [h["name"] for h in data["uncovered"]] == ["Tommaso Galli"]  # worked on the day he was registered
    sara.post("/api/org/insurer-told", json={})
    assert all(r["insurer_told"] for r in sara.get("/api/org").json["register"])


def test_policy(sign_in):
    sara = sign_in("sara")
    policy = {"insurer": "New", "number": "1", "starts_on": "2026-01-02", "ends_on": "2026-01-01"}
    assert error(sara.post("/api/org/policy", json=policy)) == (400, "bad_period")


def test_csv_cannot_run_formulas(app, sign_in):
    client = app.test_client()
    client.post("/api/signup", json={**NEW, "name": "=1+1"})
    client.post("/api/details", json={"residence": "Rome", "tax_code": "a" * 16})
    client.post("/api/organisations/1/join", json={})
    sara = sign_in("sara")
    request = next(r for r in sara.get("/api/org").json["requests"] if r["name"] == "=1+1")
    sara.post(f"/api/org/requests/{request['id']}", json={"accept": True})
    assert ",'=1+1," in sara.get("/api/org/register.csv").text


def test_new_organisation(sign_in):
    marco = sign_in("marco")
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


def shifts_of(client, **wanted):
    return [s for s in client.get("/api/explore").json["shifts"] if all(s[k] == v for k, v in wanted.items())]


def test_booking_needs_membership_cover_and_a_free_place(sign_in):
    sara, marco = sign_in("sara"), sign_in("marco")
    outside = shifts_of(sara, member=False)[0]
    assert error(sara.post(f"/api/shifts/{outside['id']}/book", json={"book": True})) == (403, "not_a_member")
    after_policy = shifts_of(sara, org_id=1, insured=False)[0]
    assert error(sara.post(f"/api/shifts/{after_policy['id']}/book", json={"book": True})) == (400, "not_insured_then")
    full = next(s for s in shifts_of(sara, org_id=1) if s["taken"] == s["places"])
    assert error(marco.post(f"/api/shifts/{full['id']}/book", json={"book": True})) == (409, "shift_full")

    free = next(s for s in shifts_of(sara, booked=False, insured=True) if s["taken"] < s["places"])
    for _ in range(2):
        assert sara.post(f"/api/shifts/{free['id']}/book", json={"book": True}).status_code == 200
    booked = next(s for s in shifts_of(sara) if s["id"] == free["id"])
    assert booked["booked"] and booked["taken"] == free["taken"] + 1
    sara.post(f"/api/shifts/{free['id']}/book", json={"book": False})
    assert next(s for s in shifts_of(sara) if s["id"] == free["id"])["taken"] == free["taken"]


def test_past_shifts_wait_to_be_logged_once(sign_in):
    sara = sign_in("sara")
    before = sara.get("/api/home").json
    shift = before["to_log"][0]
    log = {"org_id": shift["org_id"], "shift_id": shift["id"], "title": shift["title"], "area": shift["area"], "done_on": shift["day"], "hours": 3.5}
    assert sara.post("/api/activities", json=log).status_code == 201
    assert error(sara.post("/api/activities", json=log)) == (409, "already_logged")
    assert sara.get("/api/home").json["to_log"] == []


def test_ending_someone_frees_their_places(sign_in, db):
    sara = sign_in("sara")
    booked = lambda: db.execute("SELECT COUNT(*) FROM bookings b JOIN shifts s ON s.id = b.shift_id "
                                "WHERE b.person_id = 2 AND s.day > ?", (impact.today(),)).fetchone()[0]
    marco = next(r for r in sara.get("/api/org").json["register"] if r["name"] == "Marco Riva")
    assert booked() > 0
    sara.post(f"/api/org/volunteers/{marco['membership_id']}/end", json={})
    assert booked() == 0


def test_shifts_can_repeat_and_be_cancelled(sign_in):
    sara = sign_in("sara")
    count = lambda: len(sara.get("/api/org").json["shifts"])
    start = count()
    new = {"title": "Extra", "area": "Ostiense", "day": impact.days_from(impact.today(), 3), "starts": "09:00", "ends": "11:00", "places": 4, "weeks": 3}
    assert sara.post("/api/org/shifts", json=new).status_code == 201
    assert count() == start + 3
    extra = next(s for s in sara.get("/api/org").json["shifts"] if s["title"] == "Extra")
    assert error(sign_in("lucia").post(f"/api/org/shifts/{extra['id']}/cancel", json={})) == (404, "not_found")
    assert sara.post(f"/api/org/shifts/{extra['id']}/cancel", json={}).status_code == 200
    assert count() == start + 2
    for change, code in (({"ends": "08:00"}, "bad_time"), ({"day": "2020-01-01"}, "past_date"), ({"places": 0}, "bad_places"), ({"weeks": 13}, "bad_weeks")):
        assert sara.post("/api/org/shifts", json={**new, **change}).json["error"] == code


def test_analytics_agree_with_the_raw_data(sign_in, db):
    data = sign_in("sara").get("/api/org/insights").json
    done = [dict(r) for r in db.execute("SELECT * FROM activities WHERE org_id = 1 AND status = 'confirmed'")]
    last30, before30 = impact.days_from(impact.today(), -29), impact.days_from(impact.today(), -59)
    recent = [a for a in done if a["done_on"] >= last30]
    earlier = [a for a in done if before30 <= a["done_on"] < last30]
    people = lambda found: {a["person_id"] for a in found}
    assert data["hours_now"] == sum(a["hours"] for a in recent)
    assert data["hours_before"] == sum(a["hours"] for a in earlier)
    assert data["returned"] == len(people(recent) & people(earlier))
    assert len(data["weeks"]) == 12
    assert data["recent_hours"] - data["insured_hours"] == sum(h["hours"] for h in sign_in("sara").get("/api/org").json["uncovered"])


def test_weekly_goal(sign_in):
    sara = sign_in("sara")
    assert sara.post("/api/goal", json={"goal": 7.5}).status_code == 200
    assert sara.get("/api/home").json["goal"] == 7.5
    assert error(sara.post("/api/goal", json={"goal": 41})) == (400, "bad_hours")
