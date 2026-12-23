"""The analytics of Impact. Most of the work is done in SQL.

Weeks start on Monday. In SQLite, date(day, 'weekday 0', '-6 days') gives the Monday of that week.
"""
from datetime import date, timedelta

import rules
from store import hours_with_cover, rows, one

WEEKS = 12
CALENDAR_WEEKS = 26
MONDAY = "date(done_on, 'weekday 0', '-6 days')"


def days_before(day, days):
    return (date.fromisoformat(day) - timedelta(days=days)).isoformat()


def week_starts(today, weeks):
    monday = rules.monday_of(today)
    return [days_before(monday, 7 * n) for n in range(weeks - 1, -1, -1)]


def fill_weeks(found, today):
    """SQL only returns weeks with activity. This adds the empty ones."""
    by_week = {f["start"]: f for f in found}
    return [by_week.get(w, {"start": w, "hours": 0, "people": 0}) for w in week_starts(today, WEEKS)]


def personal(person_id, today):
    values = {"me": person_id, "first_week": week_starts(today, WEEKS)[0], "first_day": week_starts(today, CALENDAR_WEEKS)[0]}
    mine = "person_id = :me AND status = 'confirmed'"
    totals = one(f"""
        SELECT COALESCE(SUM(hours), 0) AS hours, COUNT(*) AS activities, COUNT(DISTINCT {MONDAY}) AS weeks,
               (SELECT COUNT(*) FROM thanks t JOIN activities a ON a.id = t.activity_id WHERE a.person_id = :me) AS thanks
        FROM activities WHERE {mine}
    """, me=person_id)
    done = rows(f"SELECT done_on, hours FROM activities WHERE {mine}", me=person_id)
    return {
        "totals": totals,
        "streak": rules.week_streak(done, today),
        "weeks": fill_weeks(rows(f"""
            SELECT {MONDAY} AS start, SUM(hours) AS hours, 1 AS people FROM activities
            WHERE {mine} AND done_on >= :first_week GROUP BY start
        """, me=person_id, first_week=values["first_week"]), today),
        "calendar_from": values["first_day"],
        "calendar": rows(f"""
            SELECT done_on AS day, SUM(hours) AS hours FROM activities
            WHERE {mine} AND done_on >= :first_day GROUP BY done_on ORDER BY done_on
        """, me=person_id, first_day=values["first_day"]),
        "causes": rows("""
            SELECT o.cause, SUM(a.hours) AS hours FROM activities a JOIN organisations o ON o.id = a.org_id
            WHERE a.person_id = :me AND a.status = 'confirmed' GROUP BY o.cause ORDER BY hours DESC, o.cause
        """, me=person_id),
        "results": rows(f"""
            SELECT result_kind AS kind, SUM(result) AS total FROM activities
            WHERE {mine} AND result IS NOT NULL GROUP BY result_kind ORDER BY total DESC, kind
        """, me=person_id),
    }


def organisation(org_id, today):
    values = {"org": org_id, "last30": days_before(today, 29), "before30": days_before(today, 59),
              "last90": days_before(today, 89), "today": today}
    ours = "org_id = :org AND status = 'confirmed'"

    change = one(f"""
        SELECT COALESCE(SUM(CASE WHEN done_on >= :last30 THEN hours END), 0) AS hours_now,
               COALESCE(SUM(CASE WHEN done_on <  :last30 THEN hours END), 0) AS hours_before,
               COUNT(DISTINCT CASE WHEN done_on >= :last30 THEN person_id END) AS people_now,
               COUNT(DISTINCT CASE WHEN done_on <  :last30 THEN person_id END) AS people_before
        FROM activities WHERE {ours} AND done_on >= :before30
    """, org=org_id, last30=values["last30"], before30=values["before30"])

    # Retention: of the people who helped in the 30 days before, how many came back in the last 30?
    returned = one(f"""
        WITH before AS (SELECT DISTINCT person_id FROM activities WHERE {ours} AND done_on >= :before30 AND done_on < :last30),
             now    AS (SELECT DISTINCT person_id FROM activities WHERE {ours} AND done_on >= :last30)
        SELECT COUNT(now.person_id) AS returned FROM before LEFT JOIN now USING (person_id)
    """, org=org_id, last30=values["last30"], before30=values["before30"])["returned"]

    recent = [h for h in hours_with_cover(org_id) if h["status"] == "confirmed" and h["done_on"] >= values["last90"]]
    return {
        **change,
        "returned": returned,
        "weeks": fill_weeks(rows(f"""
            SELECT {MONDAY} AS start, SUM(hours) AS hours, COUNT(DISTINCT person_id) AS people
            FROM activities WHERE {ours} AND done_on >= :first_week GROUP BY start
        """, org=org_id, first_week=week_starts(today, WEEKS)[0]), today),
        "top": rows(f"""
            SELECT p.name, SUM(a.hours) AS hours, COUNT(*) AS activities
            FROM activities a JOIN people p ON p.id = a.person_id
            WHERE a.org_id = :org AND a.status = 'confirmed' AND a.done_on >= :last90
            GROUP BY p.id ORDER BY hours DESC, p.name LIMIT 5
        """, org=org_id, last90=values["last90"]),
        "results": rows(f"""
            SELECT result_kind AS kind, SUM(result) AS total FROM activities
            WHERE {ours} AND done_on >= :last90 AND result IS NOT NULL GROUP BY result_kind ORDER BY total DESC, kind
        """, org=org_id, last90=values["last90"]),
        "insured_hours": sum(h["hours"] for h in recent if h["covered"]),
        "recent_hours": sum(h["hours"] for h in recent),
        "places": one("""
            SELECT COALESCE(SUM(s.places), 0) AS places,
                   COALESCE(SUM((SELECT COUNT(*) FROM bookings b WHERE b.shift_id = s.id)), 0) AS taken
            FROM shifts s WHERE s.org_id = :org AND s.day BETWEEN :today AND :until
        """, org=org_id, today=today, until=days_before(today, -14)),
    }
