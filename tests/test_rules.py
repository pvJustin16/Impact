import rules

POLICY = [{"starts_on": "2026-01-01", "ends_on": "2026-12-31"}]


def test_cover_starts_the_day_after_registration():
    assert not rules.covered_on("2026-12-09", "2026-12-10", None, POLICY)
    assert not rules.covered_on("2026-12-10", "2026-12-10", None, POLICY)
    assert rules.covered_on("2026-12-11", "2026-12-10", None, POLICY)


def test_cover_includes_the_day_of_removal():
    assert rules.covered_on("2026-12-20", "2026-12-10", "2026-12-20", POLICY)
    assert not rules.covered_on("2026-12-21", "2026-12-10", "2026-12-20", POLICY)


def test_no_cover_outside_the_policy():
    assert not rules.covered_on("2027-01-01", "2026-12-10", None, POLICY)
    assert not rules.covered_on("2026-12-15", "2026-12-10", None, [])


def test_cover_state():
    state = lambda today, end=None, policies=POLICY: rules.cover_state(today, "2026-12-10", end, policies)
    assert state("2026-12-10") == "starts_tonight"
    assert state("2026-12-11") == "covered"
    assert state("2026-12-20", end="2026-12-20") == "ends_tonight"
    assert state("2026-12-21", end="2026-12-20") == "ended"
    assert state("2027-01-01") == "no_policy"


def test_weeks_start_on_monday():
    assert rules.monday_of("2026-12-23") == "2026-12-21"
    assert rules.monday_of("2026-12-21") == "2026-12-21"
    assert rules.monday_of("2026-12-20") == "2026-12-14"


def test_streak_survives_an_unfinished_week():
    done = [{"done_on": d, "hours": 2} for d in ("2026-12-15", "2026-12-08", "2026-11-24")]
    assert rules.week_streak(done, "2026-12-23") == 2
    assert rules.week_streak(done, "2026-12-30") == 0
    assert rules.week_streak([], "2026-12-23") == 0


def test_weekly_hours_adds_up():
    done = [{"done_on": "2026-12-21", "hours": 2}, {"done_on": "2026-12-23", "hours": 1.5}, {"done_on": "2020-01-01", "hours": 9}]
    weeks = rules.weekly_hours(done, "2026-12-23")
    assert len(weeks) == 8
    assert weeks[-1] == {"start": "2026-12-21", "hours": 3.5}
    assert sum(w["hours"] for w in weeks) == 3.5
