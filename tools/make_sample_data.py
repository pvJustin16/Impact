"""Writes sample_data.json: half a year of invented volunteering, always the same.

Days are stored as 'ago' (days before today), so the sample never looks old.

    python tools/make_sample_data.py
"""
import json
import random
from pathlib import Path

rng = random.Random(16)

PEOPLE = [
    ("Sara Conti", "1996-04-12", "Rome", "Garbatella, Rome"), ("Marco Riva", "1988-09-03", "Bari", "Ostiense, Rome"),
    ("Anjali Nair", "1999-01-27", "Kochi, India", "Balduina, Rome"), ("Paolo Serra", "1961-06-18", "Cagliari", "Testaccio, Rome"),
    ("Ines Duarte", "1993-11-08", "Porto, Portugal", "Pigneto, Rome"), ("Tommaso Galli", "2002-03-21", "Rome", "San Lorenzo, Rome"),
    ("Lucia Ferri", "1974-12-02", "Viterbo", "Monteverde, Rome"), ("Omar Haddad", "1990-07-15", "Tunis, Tunisia", "Centocelle, Rome"),
    ("Bianca Neri", "1985-02-09", "Latina", "EUR, Rome"), ("Davide Moretti", "1979-10-30", "Rome", "Ostiense, Rome"),
    ("Elena Popa", "1997-08-14", "Iasi, Romania", "Tuscolano, Rome"), ("Giulia Marini", "2001-05-05", "Rieti", "Trastevere, Rome"),
]
ORGS = [
    ("Cucina Ponente", "Ostiense", "food", "Hot meals, five evenings a week"),
    ("Orto Sette Terrazze", "Garbatella", "green", "A shared garden open to the whole street"),
    ("Doposcuola Girandola", "Pigneto", "learning", "Homework help for children aged 6 to 13"),
    ("Quattro Passi Insieme", "Monteverde", "care", "Company and walks for older neighbours"),
]
WORK = {
    1: [("Evening kitchen shift", "Ostiense", (3, 4), "meals", (25, 48)), ("Sunday lunch service", "Ostiense", (4, 5), "meals", (35, 60)),
        ("Market collection run", "Testaccio", (2, 2.5, 3), "kg", (30, 85))],
    2: [("Winter pruning", "Garbatella", (2, 3), None, None), ("Planted broad beans", "Garbatella", (2.5, 3.5), "plants", (18, 45)),
        ("Compost and seed swap", "Garbatella", (2, 3), "kg", (15, 40))],
    3: [("Homework club", "Pigneto", (2, 2.5), "children", (3, 7)), ("Reading corner", "Pigneto", (1.5, 2), "children", (4, 9)),
        ("Science project night", "Pigneto", (2.5, 3), "children", (5, 11))],
    4: [("Walk to the library", "Monteverde", (1.5, 2), "visits", (1, 2)), ("Tea and cards", "Monteverde", (2, 3), "visits", (2, 4)),
        ("Pharmacy errands", "Monteverde", (1, 1.5), "visits", (1, 3))],
}
# person, organisation, registered days ago, chance of helping in a given week, days ago they stopped
MEMBERS = [
    (1, 1, 210, .72, None), (2, 1, 198, .8, None), (4, 1, 160, .7, None), (9, 1, 150, .6, 35), (10, 1, 130, .55, None),
    (5, 1, 96, .5, None), (11, 1, 52, .75, None), (6, 1, 6, 0, None), (8, 1, 0, 0, None),
    (1, 2, 190, .5, None), (3, 2, 170, .6, None), (8, 2, 120, .7, None), (12, 2, 75, .6, None),
    (3, 3, 180, .7, None), (5, 3, 140, .7, None), (12, 3, 60, .5, None),
    (7, 4, 185, .8, None), (4, 4, 100, .5, None), (11, 4, 45, .5, None),
]


def activity(person, org, ago, work=None, status="confirmed", **extra):
    title, area, hours, kind, amount = work or rng.choice(WORK[org])
    item = {"person": person, "org": org, "title": title, "area": area, "ago": ago, "hours": rng.choice(hours), "status": status}
    if kind:
        item |= {"result": rng.randint(*amount), "result_kind": kind}
    others = [n for n in range(1, len(PEOPLE) + 1) if n != person]
    item["thanks"] = sorted(rng.sample(others, rng.choice((0, 1, 1, 2, 3, 4, 5)))) if status == "confirmed" else []
    return item | extra


activities = []
for person, org, registered, chance, stopped in MEMBERS:
    for week in range(26):
        ago = week * 7 + rng.randint(2, 6)
        if (stopped or 1) < ago < registered and rng.random() < chance:
            activities.append(activity(person, org, ago))
kitchen, lunch, market = WORK[1]
activities += [
    activity(6, 1, 6, kitchen),                       # helped on the day he was registered, so without cover
    activity(6, 1, 1, kitchen, "waiting"),
    activity(4, 1, 2, market, "waiting"),
    activity(2, 1, 1, kitchen), activity(3, 3, 1, WORK[3][0]), activity(1, 2, 2, WORK[2][0]),
]
activities.sort(key=lambda a: -a["ago"])

shifts = [  # organisation, work, days ahead, starts, ends, places, booked by
    (1, "Evening kitchen shift", "Ostiense", -1, "18:00", "21:30", 6, [1, 2, 6]),
    (1, "Evening kitchen shift", "Ostiense", 1, "18:00", "21:30", 6, [2, 4, 10]),
    (1, "Market collection run", "Testaccio", 2, "09:00", "11:30", 3, [4, 5, 11]),
    (1, "Sunday lunch service", "Ostiense", 4, "10:30", "15:00", 8, [1, 2, 4, 5, 10]),
    (1, "Evening kitchen shift", "Ostiense", 8, "18:00", "21:30", 6, [2]),
    (1, "Sunday lunch service", "Ostiense", 26, "10:30", "15:00", 8, []),
    (2, "Greenhouse repair", "Garbatella", 3, "10:00", "13:00", 5, [3, 8]),
    (2, "Seed sorting", "Garbatella", 10, "15:00", "17:30", 6, [12]),
    (3, "Homework club", "Pigneto", 5, "16:00", "18:30", 4, [3, 5]),
    (3, "Board game afternoon", "Pigneto", 9, "15:30", "18:00", 5, [12]),
    (4, "Tea and cards", "Monteverde", 2, "16:00", "18:00", 4, [7, 4]),
    (4, "New Year walk", "Monteverde", 11, "10:30", "12:00", 6, [7]),
]

data = {
    "note": "Every person, organisation and policy here is invented. 'ago' means days before today.",
    "me": 1,
    "people": [{"id": i, "name": n, "email": f"{n.split()[0].lower()}@example.org", "birth_date": b, "birth_place": p,
                "residence": r, "weekly_goal": 5 if i == 1 else 3} for i, (n, b, p, r) in enumerate(PEOPLE, 1)],
    "organisations": [{"id": i, "name": n, "area": a, "cause": c, "about": t} for i, (n, a, c, t) in enumerate(ORGS, 1)],
    "staff": [{"person": 1, "org": 1}, {"person": 7, "org": 4}],
    "policies": [
        {"org": 1, "insurer": "Sample Mutua", "number": "VOL-2041", "started_ago": 341, "ends_in": 24},
        {"org": 2, "insurer": "Sample Mutua", "number": "VOL-1187", "started_ago": 200, "ends_in": 165},
        {"org": 3, "insurer": "Esempio Assicurazioni", "number": "ES-7730", "started_ago": 200, "ends_in": 165},
        {"org": 4, "insurer": "Esempio Assicurazioni", "number": "ES-9012", "started_ago": 190, "ends_in": 175},
    ],
    "memberships": [{"person": p, "org": o, "ago": r, "told": r > 6} | ({"ended_ago": s} if s else {}) for p, o, r, _, s in MEMBERS],
    "requests": [{"person": 3, "org": 1, "ago": 2}, {"person": 12, "org": 1, "ago": 1}],
    "shifts": [{"org": o, "title": t, "area": a, "in": d, "starts": s, "ends": e, "places": n, "booked": b}
               for o, t, a, d, s, e, n, b in shifts],
    "activities": activities,
}

if __name__ == "__main__":
    lines = [f'  {json.dumps(k)}: ' + (json.dumps(v, ensure_ascii=False) if not isinstance(v, list) else
             "[\n" + ",\n".join("    " + json.dumps(row, ensure_ascii=False) for row in v) + "\n  ]") for k, v in data.items()]
    Path(__file__).parent.parent.joinpath("sample_data.json").write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")
    print(len(activities), "activities")
