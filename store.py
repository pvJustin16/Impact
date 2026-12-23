"""Everything that touches the database and is shared by several routes."""
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from flask import current_app, g

import rules

HERE = Path(__file__).parent


def connect(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def create_tables(db):
    db.executescript((HERE / "schema.sql").read_text(encoding="utf-8"))


def get_db():
    if "db" not in g:
        g.db = connect(current_app.config["DATABASE"])
    return g.db


def rows(sql, *values, **named):
    return [dict(r) for r in get_db().execute(sql, named or values)]


def one(sql, *values, **named):
    row = get_db().execute(sql, named or values).fetchone()
    return dict(row) if row else None


# ---------- The register ----------

def add_register_entry(db, membership_id, action, on_day, recorded_at=None):
    """Adds one row to the register. This is the only place that writes to it."""
    m = dict(db.execute(
        "SELECT m.org_id, p.name, p.tax_code, p.birth_date, p.birth_place, p.residence "
        "FROM memberships m JOIN people p ON p.id = m.person_id WHERE m.id = ?",
        (membership_id,)).fetchone())
    last = db.execute(
        "SELECT number, hash FROM register_entries WHERE org_id = ? ORDER BY number DESC LIMIT 1",
        (m["org_id"],)).fetchone()
    entry = {
        **m, "membership_id": membership_id, "action": action, "day": on_day,
        "number": last["number"] + 1 if last else 1,
        "recorded_at": recorded_at or datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    previous = last["hash"] if last else rules.FIRST_HASH
    entry["previous_hash"] = previous
    entry["hash"] = rules.entry_hash(entry, previous)
    fields = ", ".join(entry)
    marks = ", ".join("?" for _ in entry)
    return db.execute(f"INSERT INTO register_entries ({fields}) VALUES ({marks})", tuple(entry.values())).lastrowid


def register_of(org_id, today):
    """One line per volunteer: when they started, when they stopped, and whether they are insured today."""
    policies = policies_of(org_id)
    lines = rows("""
        SELECT r.membership_id, r.number, r.name, r.tax_code, r.birth_date, r.birth_place, r.residence,
               r.day AS start, x.day AS "end",
               n.sent_on IS NOT NULL AND (x.id IS NULL OR xn.sent_on IS NOT NULL) AS insurer_told,
               (SELECT COALESCE(SUM(a.hours), 0) FROM activities a
                WHERE a.person_id = m.person_id AND a.org_id = m.org_id AND a.status = 'confirmed') AS hours
        FROM register_entries r
        JOIN memberships m ON m.id = r.membership_id
        LEFT JOIN register_entries x ON x.membership_id = r.membership_id AND x.action = 'removed'
        LEFT JOIN insurer_notices n  ON n.entry_id = r.id
        LEFT JOIN insurer_notices xn ON xn.entry_id = x.id
        WHERE r.org_id = ? AND r.action = 'registered'
        ORDER BY r.number
    """, org_id)
    for line in lines:
        line["insurer_told"] = bool(line["insurer_told"])
        line["cover"] = rules.cover_state(today, line["start"], line["end"], policies)
    return lines


def policies_of(org_id):
    return rows("SELECT insurer, number, starts_on, ends_on FROM policies "
                "WHERE org_id = ? ORDER BY ends_on DESC, id DESC", org_id)


def periods_of(person_id, org_id):
    """The periods in which a person was in the register of an organisation."""
    return rows("""
        SELECT r.day AS start, x.day AS "end" FROM memberships m
        JOIN register_entries r ON r.membership_id = m.id AND r.action = 'registered'
        LEFT JOIN register_entries x ON x.membership_id = m.id AND x.action = 'removed'
        WHERE m.person_id = ? AND m.org_id = ?
    """, person_id, org_id)


def insured_on(day, person_id, org_id):
    policies = policies_of(org_id)
    return any(rules.covered_on(day, p["start"], p["end"], policies) for p in periods_of(person_id, org_id))


def hours_with_cover(org_id):
    """Every waiting or confirmed activity of an organisation, with 'covered' added."""
    hours = rows("""
        SELECT a.id, a.person_id, p.name, a.title, a.area, a.done_on, a.hours, a.result, a.result_kind, a.status
        FROM activities a JOIN people p ON p.id = a.person_id
        WHERE a.org_id = ? AND a.status IN ('waiting', 'confirmed') ORDER BY a.done_on DESC, a.id DESC
    """, org_id)
    policies = policies_of(org_id)
    periods = {person: periods_of(person, org_id) for person in {h["person_id"] for h in hours}}
    for h in hours:
        h["covered"] = any(rules.covered_on(h["done_on"], p["start"], p["end"], policies) for p in periods[h["person_id"]])
    return hours


# ---------- Shifts ----------

SHIFT_FIELDS = """
    s.id, s.org_id, o.name AS org, o.cause, s.title, s.area, s.day, s.starts, s.ends, s.places,
    (SELECT COUNT(*) FROM bookings b WHERE b.shift_id = s.id) AS taken
"""


def upcoming_shifts(person_id, now_day, last_day):
    shifts = rows(f"""
        SELECT {SHIFT_FIELDS},
               EXISTS (SELECT 1 FROM bookings b WHERE b.shift_id = s.id AND b.person_id = :me) AS booked,
               EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = s.org_id AND m.person_id = :me
                       AND m.status = 'active') AS member
        FROM shifts s JOIN organisations o ON o.id = s.org_id
        WHERE s.day BETWEEN :first AND :last ORDER BY s.day, s.starts, s.id
    """, me=person_id, first=now_day, last=last_day)
    for s in shifts:
        s["booked"], s["member"] = bool(s["booked"]), bool(s["member"])
        s["insured"] = s["member"] and insured_on(s["day"], person_id, s["org_id"])
    return shifts
