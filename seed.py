"""Fills a new database with invented people and organisations, so there is something to look at.

    python seed.py
"""
import json
from datetime import date, timedelta
from pathlib import Path

from werkzeug.security import generate_password_hash

from app import today
from store import HERE, add_register_entry, connect, create_tables

SAMPLE_PASSWORD = "impact-sample"


def fill(db):
    data = json.loads((HERE / "sample_data.json").read_text(encoding="utf-8"))
    now = date.fromisoformat(today())

    def ago(days):
        return (now - timedelta(days=days)).isoformat()

    password = generate_password_hash(SAMPLE_PASSWORD)
    for p in data["people"]:
        db.execute("INSERT INTO people (id, name, email, password_hash, birth_date, birth_place, residence, weekly_goal, created_at) "
                   "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                   (p["id"], p["name"], p["email"], password, p["birth_date"], p["birth_place"], p["residence"], p["weekly_goal"], ago(220)))
    for o in data["organisations"]:
        db.execute("INSERT INTO organisations VALUES (:id, :name, :area, :cause, :about)", o)
    for s in data["staff"]:
        db.execute("INSERT INTO staff VALUES (?, ?)", (s["person"], s["org"]))
    for p in data["policies"]:
        db.execute("INSERT INTO policies (org_id, insurer, number, starts_on, ends_on) VALUES (?, ?, ?, ?, ?)",
                   (p["org"], p["insurer"], p["number"], ago(p["started_ago"]), ago(-p["ends_in"])))

    # The register is written in time order, because each entry is chained to the one before it.
    events = []
    for m in data["memberships"]:
        ended = "ended_ago" in m
        member_id = db.execute("INSERT INTO memberships (person_id, org_id, status, requested_on) VALUES (?, ?, ?, ?)",
                               (m["person"], m["org"], "ended" if ended else "active", ago(m["ago"] + 1))).lastrowid
        events.append((m["ago"], member_id, "registered", m["told"]))
        if ended:
            events.append((m["ended_ago"], member_id, "removed", m["told"]))
    for days, member_id, action, told in sorted(events, key=lambda e: -e[0]):
        entry_id = add_register_entry(db, member_id, action, ago(days), ago(days) + "T08:00:00+00:00")
        if told:
            db.execute("INSERT INTO insurer_notices VALUES (?, ?)", (entry_id, ago(days)))

    for r in data["requests"]:
        db.execute("INSERT INTO memberships (person_id, org_id, status, requested_on) VALUES (?, ?, 'requested', ?)",
                   (r["person"], r["org"], ago(r["ago"])))
    for s in data["shifts"]:
        shift_id = db.execute("INSERT INTO shifts (org_id, title, area, day, starts, ends, places) VALUES (?, ?, ?, ?, ?, ?, ?)",
                              (s["org"], s["title"], s["area"], ago(-s["in"]), s["starts"], s["ends"], s["places"])).lastrowid
        db.executemany("INSERT INTO bookings VALUES (?, ?)", [(shift_id, p) for p in s["booked"]])
    for a in data["activities"]:
        activity_id = db.execute(
            "INSERT INTO activities (person_id, org_id, title, area, done_on, hours, result, result_kind, status) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (a["person"], a["org"], a["title"], a["area"], ago(a["ago"]), a["hours"], a.get("result"), a.get("result_kind"),
             a["status"])).lastrowid
        db.executemany("INSERT INTO thanks VALUES (?, ?)", [(activity_id, p) for p in a["thanks"]])


if __name__ == "__main__":
    path = Path(HERE / "impact.db")
    if path.exists():
        raise SystemExit("impact.db already exists. Delete it first if you want to start again.")
    db = connect(path)
    create_tables(db)
    fill(db)
    db.commit()
    db.close()
    print(f"Ready. Sign in as sara@example.org with the password {SAMPLE_PASSWORD}")
