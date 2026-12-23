"""Impact: volunteering hours for people, a volunteer register for organisations.

Flask serves one web page (static/index.html) and a small JSON API that the page uses.
Errors are sent as short codes. The page turns them into English or Italian.
"""
import csv
import io
import os
import re
import secrets
import sqlite3
from datetime import date, datetime, timedelta, timezone
from functools import wraps
from pathlib import Path
from zoneinfo import ZoneInfo

from flask import Flask, Response, current_app, g, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

import rules

HERE = Path(__file__).parent
CAUSES = ("food", "green", "learning", "care")
FEED_DAYS = 30
POLICY_WARNING_DAYS = 30
DUMMY_HASH = generate_password_hash("used when an email is unknown")


class Problem(Exception):
    """Something the person can fix. Sent to the page as an error code."""

    def __init__(self, code, status=400):
        super().__init__(code)
        self.code, self.status = code, status


# ---------- Database ----------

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


def one(sql, *values):
    row = get_db().execute(sql, values).fetchone()
    return dict(row) if row else None


# ---------- Small helpers ----------

def today():
    return datetime.now(ZoneInfo("Europe/Rome")).date().isoformat()


def text(data, field, longest=120, required=True):
    value = data.get(field)
    value = value.strip() if isinstance(value, str) else ""
    if required and not value:
        raise Problem("missing_field")
    if len(value) > longest:
        raise Problem("too_long")
    return value


def day(data, field):
    try:
        return date.fromisoformat(text(data, field)).isoformat()
    except ValueError:
        raise Problem("bad_date") from None


def body():
    # Only JSON is accepted. A form on another website cannot send JSON, which,
    # together with the SameSite cookie, blocks cross-site request forgery.
    data = request.get_json(silent=True) if request.is_json else None
    if not isinstance(data, dict):
        raise Problem("bad_request")
    return data


def short_name(name):
    """'Sara Conti' becomes 'Sara C.', so the feed never shows full names."""
    parts = name.split()
    return parts[0] if len(parts) == 1 else f"{parts[0]} {parts[-1][0]}."


def signed_in(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        g.me = one("SELECT * FROM people WHERE id = ?", session.get("person_id"))
        if g.me is None:
            raise Problem("sign_in_first", 401)
        return view(*args, **kwargs)
    return wrapper


def staff_only(view):
    """Finds the organisation this person runs. Every org route reads g.org_id, never an id from the browser."""
    @wraps(view)
    @signed_in
    def wrapper(*args, **kwargs):
        row = one("SELECT org_id FROM staff WHERE person_id = ?", g.me["id"])
        if row is None:
            raise Problem("staff_only", 403)
        g.org_id = row["org_id"]
        return view(*args, **kwargs)
    return wrapper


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
    cursor = db.execute(f"INSERT INTO register_entries ({fields}) VALUES ({marks})", tuple(entry.values()))
    return cursor.lastrowid


def has_register_details(person):
    """Tax code, or place and date of birth. Residence is always needed."""
    identified = person["tax_code"] or (person["birth_date"] and person["birth_place"])
    return bool(identified and person["residence"])


REGISTER_SQL = """
SELECT r.membership_id, r.id AS entry_id, r.number, r.name, r.tax_code, r.birth_date, r.birth_place,
       r.residence, r.day AS start, x.day AS "end", x.id AS end_entry_id,
       n.sent_on IS NOT NULL AND (x.id IS NULL OR xn.sent_on IS NOT NULL) AS insurer_told
FROM register_entries r
LEFT JOIN register_entries x ON x.membership_id = r.membership_id AND x.action = 'removed'
LEFT JOIN insurer_notices n  ON n.entry_id = r.id
LEFT JOIN insurer_notices xn ON xn.entry_id = x.id
WHERE r.org_id = ? AND r.action = 'registered'
ORDER BY r.number
"""


def policies_of(org_id):
    return rows("SELECT id, insurer, number, starts_on, ends_on FROM policies "
                "WHERE org_id = ? ORDER BY ends_on DESC", org_id)


# ---------- The app ----------

def create_app(config=None):
    app = Flask(__name__, static_folder="static", static_url_path="")
    app.config.update(
        DATABASE=os.environ.get("IMPACT_DATABASE", str(HERE / "impact.db")),
        SECRET_KEY=os.environ.get("IMPACT_SECRET_KEY") or secrets.token_hex(32),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=os.environ.get("IMPACT_HTTPS") == "1",
        MAX_CONTENT_LENGTH=64 * 1024,
    )
    app.config.update(config or {})

    if not Path(app.config["DATABASE"]).exists():
        db = connect(app.config["DATABASE"])
        create_tables(db)
        db.commit()
        db.close()

    @app.teardown_appcontext
    def close_db(_error):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    @app.errorhandler(Problem)
    def show_problem(problem):
        return jsonify(error=problem.code), problem.status

    @app.after_request
    def safety_headers(response):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/")
    def page():
        return app.send_static_file("index.html")

    # ----- Account -----

    @app.post("/api/signup")
    def signup():
        data = body()
        name = text(data, "name", 80)
        email = text(data, "email", 200).lower()
        password = data.get("password")
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            raise Problem("bad_email")
        if not isinstance(password, str) or not 10 <= len(password) <= 200:
            raise Problem("short_password")
        db = get_db()
        try:
            cursor = db.execute(
                "INSERT INTO people (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
                (name, email, generate_password_hash(password), today()))
        except sqlite3.IntegrityError:
            raise Problem("email_taken", 409) from None
        db.commit()
        session.clear()
        session["person_id"] = cursor.lastrowid
        return jsonify(ok=True), 201

    @app.post("/api/login")
    def login():
        data = body()
        person = one("SELECT id, password_hash FROM people WHERE email = ?", text(data, "email", 200).lower())
        # Always check a password, so the response time does not reveal which emails exist.
        good = check_password_hash(person["password_hash"] if person else DUMMY_HASH, str(data.get("password", "")))
        if not (person and good):
            raise Problem("wrong_login", 401)
        session.clear()
        session["person_id"] = person["id"]
        return jsonify(ok=True)

    @app.post("/api/logout")
    def logout():
        session.clear()
        return jsonify(ok=True)

    @app.get("/api/me")
    def me():
        person = one("SELECT id, name FROM people WHERE id = ?", session.get("person_id"))
        org = person and one("SELECT o.id, o.name FROM staff s JOIN organisations o ON o.id = s.org_id "
                             "WHERE s.person_id = ?", person["id"])
        return jsonify(person=person, org=org, today=today())

    # ----- Feed -----

    @app.get("/api/feed")
    @signed_in
    def feed():
        since = (date.fromisoformat(today()) - timedelta(days=FEED_DAYS - 1)).isoformat()
        items = rows("""
            SELECT a.id, p.name AS who, o.name AS org, o.cause, a.title, a.area, a.done_on, a.hours, a.status,
                   (SELECT COUNT(*) FROM thanks t WHERE t.activity_id = a.id) AS thanks,
                   EXISTS (SELECT 1 FROM thanks t WHERE t.activity_id = a.id AND t.person_id = :me) AS thanked,
                   a.person_id = :me AS mine
            FROM activities a
            JOIN people p ON p.id = a.person_id
            JOIN organisations o ON o.id = a.org_id
            WHERE a.done_on >= :since AND (a.status = 'confirmed' OR (a.status = 'waiting' AND a.person_id = :me))
            ORDER BY a.done_on DESC, a.id DESC
        """, me=g.me["id"], since=since)
        for item in items:
            item["who"] = short_name(item["who"])
        return jsonify(days=FEED_DAYS, activities=items)

    @app.post("/api/activities")
    @signed_in
    def log_activity():
        data = body()
        done_on = day(data, "done_on")
        hours = data.get("hours")
        if isinstance(hours, bool) or not isinstance(hours, (int, float)) or not 0.5 <= hours <= 12 or hours * 2 % 1:
            raise Problem("bad_hours")
        if done_on > today():
            raise Problem("future_date")
        member = one("SELECT m.id, r.day AS start FROM memberships m "
                     "JOIN register_entries r ON r.membership_id = m.id AND r.action = 'registered' "
                     "WHERE m.person_id = ? AND m.org_id = ? AND m.status = 'active'", g.me["id"], data.get("org_id"))
        if member is None:
            raise Problem("not_a_member", 403)
        if done_on < member["start"]:
            raise Problem("before_start")
        db = get_db()
        db.execute("INSERT INTO activities (person_id, org_id, title, area, done_on, hours) VALUES (?, ?, ?, ?, ?, ?)",
                   (g.me["id"], data["org_id"], text(data, "title"), text(data, "area", 60), done_on, hours))
        db.commit()
        return jsonify(ok=True), 201

    @app.post("/api/activities/<int:activity_id>/thanks")
    @signed_in
    def thank(activity_id):
        body()
        activity = one("SELECT person_id FROM activities WHERE id = ? AND status = 'confirmed'", activity_id)
        if activity is None:
            raise Problem("not_found", 404)
        if activity["person_id"] == g.me["id"]:
            raise Problem("own_activity")
        db = get_db()
        removed = db.execute("DELETE FROM thanks WHERE activity_id = ? AND person_id = ?",
                             (activity_id, g.me["id"])).rowcount
        if not removed:
            db.execute("INSERT INTO thanks VALUES (?, ?)", (activity_id, g.me["id"]))
        db.commit()
        return jsonify(ok=True)

    # ----- You -----

    @app.get("/api/profile")
    @signed_in
    def profile():
        done = rows("SELECT done_on, hours FROM activities WHERE person_id = ? AND status = 'confirmed'", g.me["id"])
        members = rows("""
            SELECT m.org_id, o.name AS org, m.status, r.day AS start, x.day AS "end"
            FROM memberships m
            JOIN organisations o ON o.id = m.org_id
            LEFT JOIN register_entries r ON r.membership_id = m.id AND r.action = 'registered'
            LEFT JOIN register_entries x ON x.membership_id = m.id AND x.action = 'removed'
            WHERE m.person_id = ? AND m.status IN ('requested', 'active') ORDER BY o.name
        """, g.me["id"])
        for m in members:
            m["cover"] = m["start"] and rules.cover_state(today(), m["start"], m["end"], policies_of(m["org_id"]))
        others = rows("""
            SELECT o.id, o.name, o.area, o.cause, o.about FROM organisations o
            WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = o.id AND m.person_id = ?
                              AND m.status IN ('requested', 'active'))
            ORDER BY o.name
        """, g.me["id"])
        return jsonify(
            total=sum(a["hours"] for a in done),
            weeks=rules.weekly_hours(done, today()),
            streak=rules.week_streak(done, today()),
            memberships=members,
            organisations=others,
            details={k: g.me[k] or "" for k in ("name", "tax_code", "birth_date", "birth_place", "residence")},
            ready=has_register_details(g.me),
        )

    @app.post("/api/details")
    @signed_in
    def save_details():
        data = body()
        tax_code = text(data, "tax_code", 16, required=False).upper()
        birth_place = text(data, "birth_place", 80, required=False)
        birth_date = day(data, "birth_date") if data.get("birth_date") else ""
        residence = text(data, "residence", 160)
        if tax_code and not re.fullmatch(r"[A-Z0-9]{16}", tax_code):
            raise Problem("bad_tax_code")
        if birth_date and birth_date >= today():
            raise Problem("bad_date")
        if not tax_code and not (birth_date and birth_place):
            raise Problem("need_identity")
        db = get_db()
        db.execute("UPDATE people SET tax_code = ?, birth_date = ?, birth_place = ?, residence = ? WHERE id = ?",
                   (tax_code or None, birth_date or None, birth_place or None, residence, g.me["id"]))
        db.commit()
        return jsonify(ok=True)

    @app.post("/api/organisations/<int:org_id>/join")
    @signed_in
    def join(org_id):
        body()
        if one("SELECT id FROM organisations WHERE id = ?", org_id) is None:
            raise Problem("not_found", 404)
        if not has_register_details(g.me):
            raise Problem("details_first")
        db = get_db()
        try:
            db.execute("INSERT INTO memberships (person_id, org_id, status, requested_on) "
                       "VALUES (?, ?, 'requested', ?)", (g.me["id"], org_id, today()))
        except sqlite3.IntegrityError:
            raise Problem("already_joined", 409) from None
        db.commit()
        return jsonify(ok=True), 201

    # ----- Organisation -----

    @app.post("/api/organisations")
    @signed_in
    def create_organisation():
        data = body()
        cause = data.get("cause")
        if cause not in CAUSES:
            raise Problem("missing_field")
        db = get_db()
        try:
            org_id = db.execute("INSERT INTO organisations (name, area, cause, about) VALUES (?, ?, ?, ?)",
                                (text(data, "name", 80), text(data, "area", 60), cause,
                                 text(data, "about", 160, required=False))).lastrowid
            db.execute("INSERT INTO staff VALUES (?, ?)", (g.me["id"], org_id))
        except sqlite3.IntegrityError:
            raise Problem("org_exists", 409) from None
        db.commit()
        return jsonify(ok=True), 201

    @app.get("/api/org")
    @staff_only
    def organisation():
        now, policies = today(), policies_of(g.org_id)
        register = rows(REGISTER_SQL, g.org_id)
        for r in register:
            r["cover"] = rules.cover_state(now, r["start"], r["end"], policies)
        hours = rows("""
            SELECT a.id, p.name, a.title, a.area, a.done_on, a.hours, a.status, a.person_id
            FROM activities a JOIN people p ON p.id = a.person_id
            WHERE a.org_id = ? AND a.status IN ('waiting', 'confirmed') ORDER BY a.done_on DESC, a.id DESC
        """, g.org_id)
        spans = rows("""
            SELECT m.person_id, r.day AS start, x.day AS "end" FROM memberships m
            JOIN register_entries r ON r.membership_id = m.id AND r.action = 'registered'
            LEFT JOIN register_entries x ON x.membership_id = m.id AND x.action = 'removed'
            WHERE m.org_id = ?
        """, g.org_id)
        for h in hours:
            h["covered"] = any(rules.covered_on(h["done_on"], s["start"], s["end"], policies)
                               for s in spans if s["person_id"] == h["person_id"])
            del h["person_id"]

        current = rules.policy_on(now, policies)
        days_left = current and (date.fromisoformat(max(p["ends_on"] for p in policies))
                                 - date.fromisoformat(now)).days
        return jsonify(
            org=one("SELECT id, name, area, cause FROM organisations WHERE id = ?", g.org_id),
            policy=current or (policies[0] if policies else None),
            policy_in_force=current is not None,
            policy_days_left=days_left,
            policy_warning_days=POLICY_WARNING_DAYS,
            requests=rows("SELECT m.id, p.name, m.requested_on FROM memberships m JOIN people p ON p.id = m.person_id "
                          "WHERE m.org_id = ? AND m.status = 'requested' ORDER BY m.requested_on", g.org_id),
            waiting=[h for h in hours if h["status"] == "waiting"],
            uncovered=[h for h in hours if h["status"] == "confirmed" and not h["covered"]],
            register=register,
            hours_confirmed=sum(h["hours"] for h in hours if h["status"] == "confirmed"),
        )

    def own(table, row_id, status):
        """A row that belongs to this organisation and has this status, or a 404."""
        row = one(f"SELECT * FROM {table} WHERE id = ? AND org_id = ? AND status = ?", row_id, g.org_id, status)
        if row is None:
            raise Problem("not_found", 404)
        return row

    @app.post("/api/org/requests/<int:membership_id>")
    @staff_only
    def answer_request(membership_id):
        accept = body().get("accept") is True
        own("memberships", membership_id, "requested")
        db = get_db()
        db.execute("UPDATE memberships SET status = ? WHERE id = ?",
                   ("active" if accept else "declined", membership_id))
        if accept:
            add_register_entry(db, membership_id, "registered", today())
        db.commit()
        return jsonify(ok=True)

    @app.post("/api/org/volunteers/<int:membership_id>/end")
    @staff_only
    def end_volunteering(membership_id):
        body()
        own("memberships", membership_id, "active")
        db = get_db()
        db.execute("UPDATE memberships SET status = 'ended' WHERE id = ?", (membership_id,))
        add_register_entry(db, membership_id, "removed", today())
        db.commit()
        return jsonify(ok=True)

    @app.post("/api/org/activities/<int:activity_id>")
    @staff_only
    def answer_hours(activity_id):
        confirm = body().get("confirm") is True
        own("activities", activity_id, "waiting")
        db = get_db()
        db.execute("UPDATE activities SET status = ? WHERE id = ?",
                   ("confirmed" if confirm else "declined", activity_id))
        db.commit()
        return jsonify(ok=True)

    @app.post("/api/org/policy")
    @staff_only
    def save_policy():
        data = body()
        starts_on, ends_on = day(data, "starts_on"), day(data, "ends_on")
        if ends_on < starts_on:
            raise Problem("bad_period")
        db = get_db()
        db.execute("INSERT INTO policies (org_id, insurer, number, starts_on, ends_on) VALUES (?, ?, ?, ?, ?)",
                   (g.org_id, text(data, "insurer", 80), text(data, "number", 60), starts_on, ends_on))
        db.commit()
        return jsonify(ok=True), 201

    @app.post("/api/org/insurer-told")
    @staff_only
    def insurer_told():
        body()
        db = get_db()
        db.execute("INSERT INTO insurer_notices (entry_id, sent_on) "
                   "SELECT id, ? FROM register_entries WHERE org_id = ? "
                   "AND id NOT IN (SELECT entry_id FROM insurer_notices)", (today(), g.org_id))
        db.commit()
        return jsonify(ok=True)

    @app.get("/api/org/check")
    @staff_only
    def check_register():
        entries = rows("SELECT * FROM register_entries WHERE org_id = ? ORDER BY number", g.org_id)
        return jsonify(entries=len(entries), broken_at=rules.first_broken_entry(entries))

    @app.get("/api/org/register.csv")
    @staff_only
    def download_register():
        out = io.StringIO()
        writer = csv.writer(out)
        columns = ["number", "action", "name", "tax_code", "birth_date", "birth_place",
                   "residence", "day", "recorded_at", "hash"]
        writer.writerow(columns)
        for r in rows("SELECT * FROM register_entries WHERE org_id = ? ORDER BY number", g.org_id):
            # A cell that starts with = + - @ could run as a formula in Excel, so it gets a quote in front.
            writer.writerow([f"'{v}" if str(v)[:1] in ("=", "+", "-", "@") else v
                             for v in (r[c] if r[c] is not None else "" for c in columns)])
        return Response("\ufeff" + out.getvalue(), mimetype="text/csv",
                        headers={"Content-Disposition": "attachment; filename=register.csv"})

    return app


if __name__ == "__main__":
    create_app().run(debug=os.environ.get("IMPACT_DEBUG") == "1")
