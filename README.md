# Impact

Volunteering in Italy, with the paperwork done properly.

Volunteers book shifts, log their hours and see what their time became. Organisations plan shifts, confirm hours, keep the volunteer register and always know who is insured.

**[Open the live demo](https://pvjustin16.github.io/Impact/)** (English and Italian, sample data only)

![Impact on a phone and on a computer](docs/screenshot.png)

## Why

In Italy, organisations in the Terzo Settore must list their regular volunteers in a register and insure them ([D.Lgs. 117/2017](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2017-07-03;117), articles 17 and 18). One detail is easy to miss: cover starts at 24:00 on the day of registration. Someone who is registered in the morning and helps that same afternoon is not insured yet.

Impact stops this before it happens. A shift can only be booked by someone who will be insured on that day.

## What it does

| Volunteers | Organisations |
|---|---|
| Find and book shifts | Plan shifts, once or every week |
| Log hours and results, such as meals served | Confirm hours, with a warning if the person was not insured that day |
| Follow a weekly goal, streaks and six months of activity | See retention, insured hours and places filled |
| Thank each other with a *grazie* | Keep a register where entries are added, never changed |

## Run it

You need Python 3.11 or newer.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
python seed.py                   # creates impact.db with invented people
python app.py                    # open http://127.0.0.1:5000
```

Sign in as `sara@example.org` with the password `impact-sample`. She volunteers and also runs an organisation, so you can see both sides.

```bash
pytest                           # run the tests
playwright install chromium      # once, so the browser tests run too
python build_demo.py             # rebuild docs/index.html after changing the page
```

## How it is built

Python, Flask and SQLite on the server. Plain HTML, CSS and JavaScript in the browser, with no framework.

| Start reading here | What is inside |
|---|---|
| `rules.py` | The rules, as small functions: insurance cover, streaks, register check |
| `insights.py` | The analytics in SQL: weekly trends, retention, results |
| `schema.sql` | The tables, and the triggers that block changes to the register |
| `store.py` | The register, policies and shifts in the database |
| `app.py` | Accounts, permissions and the JSON API |
| `static/` | The page: `core.js` (state), `parts.js` (building blocks), `views.js` (screens), `app.js` (actions), `words.js` (both languages) |
| `demo/demo.js` | A copy of the server that runs in the browser, for the public demo |
| `sql/practice.sql` | Ten SQL questions about the data, from easy to harder |
| `tests/` | Tests for the rules, the permissions, the analytics, the design system, and real journeys in a browser with an accessibility check |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | How to propose a change |
| [`docs/design.md`](docs/design.md) | Why it looks the way it does, with the research behind it |
| [`docs/roadmap.md`](docs/roadmap.md) | What to build next, and how that is decided |

### Four decisions worth knowing

1. **The register only grows.** Ending a volunteer adds a new entry. Database triggers refuse updates and deletes.
2. **Changes can be detected.** Each entry stores a SHA-256 fingerprint of itself and the entry before it. If someone edits an old row behind the app's back, *Check the register* shows which one.
3. **The browser never says which organisation it is.** The server works it out from the signed-in person, so staff cannot reach another organisation's data.
4. **The demo cannot drift from the server.** The public demo has its own copy of the server in JavaScript. A test sends the same actions to both and compares every answer.

## The legal rules it follows

| Rule | Where |
|---|---|
| The register holds the tax code, or personal details with place and date of birth, plus residence and start and end dates | D.M. 6 October 2021, art. 3 c. 4 |
| Cover starts at 24:00 on the day of registration and ends at 24:00 on the day of removal | D.M. 6 October 2021, art. 2 c. 3 and 4 |
| The insurer must be told promptly | D.M. 6 October 2021, art. 3 c. 5 |
| An electronic register must be unalterable and record the date of each entry | D.M. 6 October 2021, art. 3 c. 2 |

## Not ready for real volunteers yet

This is a first version for demonstration. Before an organisation uses it with real people, it needs:

- a digital signature and time stamp on the register at least once a year (Civil Code, art. 2215-bis)
- the separate section for occasional volunteers
- a privacy notice, a retention policy and a GDPR review
- limits on repeated sign-in attempts, email verification and password reset
- checks on who can register an organisation
- hosting with HTTPS, backups and a production server
- a review by a lawyer or a volunteer service centre (CSV)

The privacy notice and terms inside the demo cover the demo only. [`docs/legal-review.md`](docs/legal-review.md) lists what was checked and what a lawyer still has to do.

## Settings

| Variable | Use |
|---|---|
| `IMPACT_SECRET_KEY` | Signs the session cookie. Without it, everyone is signed out at each restart |
| `IMPACT_DATABASE` | Path of the database file |
| `IMPACT_HTTPS` | Set to `1` behind HTTPS, so cookies are only sent securely |

## Updates

<sub>**28 Dec 2026** Privacy notice, terms and a first legal review</sub><br>
<sub>**28 Dec 2026** Front page in English and Italian</sub><br>
<sub>**28 Dec 2026** Shift details, with calendar and map</sub><br>
<sub>**28 Dec 2026** Menu that depends on the person</sub><br>
<sub>**28 Dec 2026** New visual system: grid, type scale, glass and light</sub><br>
<sub>**28 Dec 2026** Browser and accessibility tests</sub><br>
<sub>**23 Dec 2026** Every screen redesigned</sub><br>
<sub>**23 Dec 2026** Shifts, goals, results and analytics</sub><br>
<sub>**23 Dec 2026** First version: hours, register and insurance cover</sub>

<sub>More in the [changelog](CHANGELOG.md).</sub>

## Credits

Built by [Justin Plammootil Varghese](https://github.com/pvJustin16) with Claude Code. The typeface is Geist (SIL Open Font License) and the icons are Lucide (ISC License).
