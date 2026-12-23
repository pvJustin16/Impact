"""Impact: volunteering hours for people, a volunteer register for organisations.

Flask serves one web page (static/index.html) and a JSON API that the page uses.
Errors are sent as short codes. The page turns them into English or Italian.
"""
import csv
import io
import os
import re
import secrets
import sqlite3
from datetime import date, datetime, timedelta
from functools import wraps
from pathlib import Path
from zoneinfo import ZoneInfo

from flask import Flask, Response, g, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

import insights
import rules
from store import (HERE, SHIFT_FIELDS, add_register_entry, connect, create_tables, get_db, hours_with_cover, insured_on,
                   one, policies_of, register_of, rows, upcoming_shifts)

CAUSES = ("food", "green", "learning", "care")
RESULTS = ("meals", "kg", "plants", "children", "visits")
FEED_DAYS = 30
SHIFT_DAYS = 28
LOG_REMINDER_DAYS = 14
POLICY_WARNING_DAYS = 30
DUMMY_HASH = generate_password_hash("used when an email is unknown")


class Problem(Exception):
    """Something the person can fix. Sent to the page as an error code."""

    def __init__(self, code, status=400):
        super().__init__(code)
        self.code, self.status = code, status


# ---------- Reading what the browser sends ----------

def now():
    return datetime.now(ZoneInfo("Europe/Rome"))


def today():
    return now().date().isoformat()


def days_from(day, days):
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def body():
    # Only JSON is accepted. A form on another website cannot send JSON, which,
    # together with the SameSite cookie, blocks cross-site request forgery.
    data = request.get_json(silent=True) if request.is_json else None
    if not isinstance(data, dict):
        raise Problem("bad_request")
    return data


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


def clock(data, field):
    value = text(data, field)
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", value):
        raise Problem("bad_time")
    return value


def whole(data, field, smallest, largest, code):
    value = data.get(field)
    if isinstance(value, bool) or not isinstance(value, int) or not smallest <= value <= largest:
        raise Problem(code)
    return value


def half_hours(data, field, largest):
    value = data.get(field)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0.5 <= value <= largest or value * 2 % 1:
        raise Problem("bad_hours")
    return value


def short_name(name):
    """'Sara Conti' becomes 'Sara C.', so the feed never shows full names."""
    parts = name.split()
    return parts[0] if len(parts) == 1 else f"{parts[0]} {parts[-1][0]}."


def has_register_details(person):
    """Tax code, or place and date of birth. Residence is always needed."""
    identified = person["tax_code"] or (person["birth_date"] and person["birth_place"])
    return bool(identified and person["residence"])


# ---------- Who is asking ----------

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


def own(table, row_id, status=None):
    """A row that belongs to this organisation (and has this status), or a 404."""
    row = one(f"SELECT * FROM {table} WHERE id = ? AND org_id = ?", row_id, g.org_id)
    if row is None or (status and row["status"] != status):
        raise Problem("not_found", 404)
    return row


# ---------- What an organisation has to do ----------

def organisation_page(org_id):
    policies, hours = policies_of(org_id), hours_with_cover(org_id)
    register = register_of(org_id, today())
    current = rules.policy_on(today(), policies)
    last_day = max((p["ends_on"] for p in policies), default=None)
    days_left = current and (date.fromisoformat(last_day) - date.fromisoformat(today())).days

    shifts = rows(f"SELECT {SHIFT_FIELDS} FROM shifts s JOIN organisations o ON o.id = s.org_id "
                  "WHERE s.org_id = ? AND s.day >= ? ORDER BY s.day, s.starts, s.id", org_id, today())
    for s in shifts:
        s["people"] = [r["name"] for r in rows("SELECT p.name FROM bookings b JOIN people p ON p.id = b.person_id "
                                               "WHERE b.shift_id = ? ORDER BY p.name", s["id"])]
        s["policy"] = rules.policy_on(s["day"], policies) is not None
    page = {
        "org": one("SELECT id, name, area, cause FROM organisations WHERE id = ?", org_id),
        "policy": current or (policies[0] if policies else None),
        "policy_in_force": current is not None,
        "policy_ends": last_day,
        "policy_days_left": days_left,
        "policy_ending": current is not None and days_left <= POLICY_WARNING_DAYS,
        "requests": rows("SELECT m.id, p.name, m.requested_on FROM memberships m JOIN people p ON p.id = m.person_id "
                         "WHERE m.org_id = ? AND m.status = 'requested' ORDER BY m.requested_on, m.id", org_id),
        "waiting": [h for h in hours if h["status"] == "waiting"],
        "uncovered": [h for h in hours if h["status"] == "confirmed" and not h["covered"]],
        "register": register,
        "shifts": shifts,
    }
    untold = any(not r["insurer_told"] for r in register)
    page["tasks"] = (len(page["requests"]) + len(page["waiting"]) + untold
                     + (page["policy_ending"] or not page["policy_in_force"]))
    return page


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
        person = one("SELECT id, name, weekly_goal FROM people WHERE id = ?", session.get("person_id"))
        org = person and one("SELECT o.id, o.name FROM staff s JOIN organisations o ON o.id = s.org_id "
                             "WHERE s.person_id = ?", person["id"])
        return jsonify(person=person, org=org, tasks=organisation_page(org["id"])["tasks"] if org else 0, today=today())

    # ----- Home -----

    @app.get("/api/home")
    @signed_in
    def home():
        me_id, this_day = g.me["id"], today()
        feed = rows("""
            SELECT a.id, p.name AS who, o.name AS org, o.cause, a.title, a.area, a.done_on, a.hours,
                   a.result, a.result_kind, a.status, a.person_id = :me AS mine,
                   (SELECT COUNT(*) FROM thanks t WHERE t.activity_id = a.id) AS thanks,
                   EXISTS (SELECT 1 FROM thanks t WHERE t.activity_id = a.id AND t.person_id = :me) AS thanked,
                   EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = a.org_id AND m.person_id = :me
                           AND m.status = 'active') AS close
            FROM activities a
            JOIN people p ON p.id = a.person_id
            JOIN organisations o ON o.id = a.org_id
            WHERE a.done_on >= :since AND (a.status = 'confirmed' OR (a.status = 'waiting' AND a.person_id = :me))
            ORDER BY a.done_on DESC, a.id DESC
        """, me=me_id, since=days_from(this_day, 1 - FEED_DAYS))
        for item in feed:
            item["who"] = short_name(item["who"])
            for flag in ("mine", "thanked", "close"):
                item[flag] = bool(item[flag])

        # Waiting hours count towards the weekly goal, so logging moves the ring at once.
        week = one("SELECT COALESCE(SUM(hours), 0) AS hours FROM activities "
                   "WHERE person_id = ? AND done_on >= ? AND status != 'declined'", me_id, rules.monday_of(this_day))
        done = rows("SELECT done_on FROM activities WHERE person_id = ? AND status = 'confirmed'", me_id)
        booked = rows(f"""
            SELECT {SHIFT_FIELDS} FROM shifts s JOIN organisations o ON o.id = s.org_id
            JOIN bookings mine ON mine.shift_id = s.id AND mine.person_id = :me
            WHERE s.day >= :since AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.shift_id = s.id AND a.person_id = :me)
            ORDER BY s.day, s.starts, s.id
        """, me=me_id, since=days_from(this_day, -LOG_REMINDER_DAYS))
        moment = now().strftime("%Y-%m-%d %H:%M")
        over = [s for s in booked if f"{s['day']} {s['ends']}" <= moment]
        ahead = [s for s in booked if f"{s['day']} {s['ends']}" > moment]
        return jsonify(week_hours=week["hours"], goal=g.me["weekly_goal"], streak=rules.week_streak(done, this_day),
                       next_shift=ahead[0] if ahead else None, to_log=over, feed=feed)

    @app.post("/api/activities")
    @signed_in
    def log_activity():
        data = body()
        done_on = day(data, "done_on")
        hours = half_hours(data, "hours", 12)
        if done_on > today():
            raise Problem("future_date")
        member = one("SELECT m.id, r.day AS start FROM memberships m "
                     "JOIN register_entries r ON r.membership_id = m.id AND r.action = 'registered' "
                     "WHERE m.person_id = ? AND m.org_id = ? AND m.status = 'active'", g.me["id"], data.get("org_id"))
        if member is None:
            raise Problem("not_a_member", 403)
        if done_on < member["start"]:
            raise Problem("before_start")

        result, kind = None, None
        if data.get("result") is not None:
            result, kind = whole(data, "result", 1, 9999, "bad_result"), data.get("result_kind")
            if kind not in RESULTS:
                raise Problem("bad_result")
        shift_id = data.get("shift_id")
        if shift_id is not None and one("SELECT 1 FROM bookings b JOIN shifts s ON s.id = b.shift_id "
                                        "WHERE s.id = ? AND s.org_id = ? AND b.person_id = ?",
                                        shift_id, data["org_id"], g.me["id"]) is None:
            raise Problem("not_found", 404)
        db = get_db()
        try:
            db.execute("INSERT INTO activities (person_id, org_id, shift_id, title, area, done_on, hours, result, result_kind) "
                       "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (g.me["id"], data["org_id"], shift_id, text(data, "title"), text(data, "area", 60), done_on, hours,
                        result, kind))
        except sqlite3.IntegrityError:
            raise Problem("already_logged", 409) from None
        db.commit()
        return jsonify(ok=True), 201

    @app.post("/api/activities/<int:activity_id>/thanks")
    @signed_in
    def thank(activity_id):
        thanks = body().get("thanks") is True
        activity = one("SELECT person_id FROM activities WHERE id = ? AND status = 'confirmed'", activity_id)
        if activity is None:
            raise Problem("not_found", 404)
        if activity["person_id"] == g.me["id"]:
            raise Problem("own_activity")
        db = get_db()
        if thanks:
            db.execute("INSERT OR IGNORE INTO thanks VALUES (?, ?)", (activity_id, g.me["id"]))
        else:
            db.execute("DELETE FROM thanks WHERE activity_id = ? AND person_id = ?", (activity_id, g.me["id"]))
        db.commit()
        return jsonify(ok=True)

    # ----- Explore -----

    @app.get("/api/explore")
    @signed_in
    def explore():
        organisations = rows("""
            SELECT o.id, o.name, o.area, o.cause, o.about,
                   (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'active') AS volunteers,
                   (SELECT m.status FROM memberships m WHERE m.org_id = o.id AND m.person_id = ?
                    AND m.status IN ('requested', 'active')) AS status
            FROM organisations o ORDER BY o.name
        """, g.me["id"])
        return jsonify(organisations=organisations, ready=has_register_details(g.me),
                       shifts=upcoming_shifts(g.me["id"], today(), days_from(today(), SHIFT_DAYS)))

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

    @app.post("/api/shifts/<int:shift_id>/book")
    @signed_in
    def book(shift_id):
        wants = body().get("book") is True
        db = get_db()
        db.execute("BEGIN IMMEDIATE")  # two people cannot take the last place at the same time
        shift = one("SELECT * FROM shifts WHERE id = ?", shift_id)
        if shift is None:
            raise Problem("not_found", 404)
        if f"{shift['day']} {shift['starts']}" <= now().strftime("%Y-%m-%d %H:%M"):
            raise Problem("shift_started")
        if not wants:
            db.execute("DELETE FROM bookings WHERE shift_id = ? AND person_id = ?", (shift_id, g.me["id"]))
            db.commit()
            return jsonify(ok=True)
        if one("SELECT 1 FROM memberships WHERE org_id = ? AND person_id = ? AND status = 'active'",
               shift["org_id"], g.me["id"]) is None:
            raise Problem("not_a_member", 403)
        if not insured_on(shift["day"], g.me["id"], shift["org_id"]):
            raise Problem("not_insured_then")
        if one("SELECT COUNT(*) AS n FROM bookings WHERE shift_id = ? AND person_id != ?",
               shift_id, g.me["id"])["n"] >= shift["places"]:
            raise Problem("shift_full", 409)
        db.execute("INSERT OR IGNORE INTO bookings VALUES (?, ?)", (shift_id, g.me["id"]))
        db.commit()
        return jsonify(ok=True)

    # ----- Insights and profile -----

    @app.get("/api/insights")
    @signed_in
    def my_insights():
        return jsonify(goal=g.me["weekly_goal"], **insights.personal(g.me["id"], today()))

    @app.get("/api/org/insights")
    @staff_only
    def org_insights():
        return jsonify(insights.organisation(g.org_id, today()))

    @app.get("/api/profile")
    @signed_in
    def profile():
        members = rows("""
            SELECT m.org_id, o.name AS org, o.area, o.cause, m.status, r.day AS start
            FROM memberships m JOIN organisations o ON o.id = m.org_id
            LEFT JOIN register_entries r ON r.membership_id = m.id AND r.action = 'registered'
            WHERE m.person_id = ? AND m.status IN ('requested', 'active') ORDER BY o.name
        """, g.me["id"])
        for m in members:
            m["cover"] = m["start"] and rules.cover_state(today(), m["start"], None, policies_of(m["org_id"]))
        return jsonify(memberships=members, goal=g.me["weekly_goal"], ready=has_register_details(g.me),
                       details={k: g.me[k] or "" for k in ("name", "email", "tax_code", "birth_date", "birth_place", "residence")})

    @app.post("/api/goal")
    @signed_in
    def save_goal():
        goal = half_hours(body(), "goal", 40)
        get_db().execute("UPDATE people SET weekly_goal = ? WHERE id = ?", (goal, g.me["id"]))
        get_db().commit()
        return jsonify(ok=True)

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
        return jsonify(organisation_page(g.org_id))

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
        member = own("memberships", membership_id, "active")
        db = get_db()
        db.execute("UPDATE memberships SET status = 'ended' WHERE id = ?", (membership_id,))
        add_register_entry(db, membership_id, "removed", today())
        # Cover ends tonight, so later bookings are released.
        db.execute("DELETE FROM bookings WHERE person_id = ? AND shift_id IN "
                   "(SELECT id FROM shifts WHERE org_id = ? AND day > ?)", (member["person_id"], g.org_id, today()))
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

    @app.post("/api/org/shifts")
    @staff_only
    def create_shift():
        data = body()
        first = day(data, "day")
        starts, ends = clock(data, "starts"), clock(data, "ends")
        if first < today():
            raise Problem("past_date")
        if ends <= starts:
            raise Problem("bad_time")
        places = whole(data, "places", 1, 200, "bad_places")
        weeks = whole(data, "weeks", 1, 12, "bad_weeks")
        db = get_db()
        db.executemany("INSERT INTO shifts (org_id, title, area, day, starts, ends, places) VALUES (?, ?, ?, ?, ?, ?, ?)",
                       [(g.org_id, text(data, "title"), text(data, "area", 60), days_from(first, 7 * n), starts, ends, places)
                        for n in range(weeks)])
        db.commit()
        return jsonify(ok=True), 201

    @app.post("/api/org/shifts/<int:shift_id>/cancel")
    @staff_only
    def cancel_shift(shift_id):
        body()
        if own("shifts", shift_id)["day"] < today():
            raise Problem("shift_started")
        db = get_db()
        db.execute("UPDATE activities SET shift_id = NULL WHERE shift_id = ?", (shift_id,))
        db.execute("DELETE FROM shifts WHERE id = ?", (shift_id,))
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
