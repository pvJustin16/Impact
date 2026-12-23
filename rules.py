"""The rules of Impact, kept apart from the web code so they are easy to read and test.

Dates are text in the form 'YYYY-MM-DD'. In that form, comparing the text
also compares the dates: '2026-12-09' < '2026-12-10'.
"""
import hashlib
import json
from datetime import date, timedelta

FIRST_HASH = "0" * 64
HASHED_FIELDS = (
    "org_id", "number", "membership_id", "action", "name", "tax_code",
    "birth_date", "birth_place", "residence", "day", "recorded_at",
)


def policy_on(day, policies):
    """The policy in force on a day, or None."""
    for policy in policies:
        if policy["starts_on"] <= day <= policy["ends_on"]:
            return policy
    return None


def covered_on(day, start, end, policies):
    """Was a volunteer insured on this day?

    Ministerial Decree 6 October 2021, article 2: cover starts at 24:00 on the day
    of registration, and stops at 24:00 on the day of removal. So the first full
    day of cover is the day AFTER registration.
    """
    if start is None or day <= start:
        return False
    if end is not None and day > end:
        return False
    return policy_on(day, policies) is not None


def cover_state(today, start, end, policies):
    """One word that says where a volunteer stands today."""
    if end is not None and today > end:
        return "ended"
    if policy_on(today, policies) is None:
        return "no_policy"
    if today == start:
        return "starts_tonight"
    if end == today:
        return "ends_tonight"
    return "covered"


def entry_hash(entry, previous_hash):
    """A fingerprint of one register entry plus the fingerprint before it."""
    content = json.dumps([entry[f] for f in HASHED_FIELDS] + [previous_hash], ensure_ascii=False,
                         separators=(",", ":"))
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def first_broken_entry(entries):
    """Walk the chain. Returns the number of the first entry that does not fit, or None."""
    previous = FIRST_HASH
    for position, entry in enumerate(entries, start=1):
        fits = (entry["number"] == position
                and entry["previous_hash"] == previous
                and entry["hash"] == entry_hash(entry, previous))
        if not fits:
            return position
        previous = entry["hash"]
    return None


def monday_of(day):
    d = date.fromisoformat(day)
    return (d - timedelta(days=d.weekday())).isoformat()


def weekly_hours(activities, today, weeks=8):
    """Hours per week, oldest first. The last item is the current week."""
    this_monday = date.fromisoformat(monday_of(today))
    starts = [(this_monday - timedelta(weeks=n)).isoformat() for n in range(weeks - 1, -1, -1)]
    totals = dict.fromkeys(starts, 0)
    for a in activities:
        monday = monday_of(a["done_on"])
        if monday in totals:
            totals[monday] += a["hours"]
    return [{"start": s, "hours": totals[s]} for s in starts]


def week_streak(activities, today):
    """How many weeks in a row, counting back from this week.

    The current week is not over yet, so an empty current week does not break a streak.
    """
    active = {monday_of(a["done_on"]) for a in activities}
    week = date.fromisoformat(monday_of(today))
    if week.isoformat() not in active:
        week -= timedelta(weeks=1)
    streak = 0
    while week.isoformat() in active:
        streak += 1
        week -= timedelta(weeks=1)
    return streak
