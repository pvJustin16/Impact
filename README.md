# Impact

Strava for volunteering, with the paperwork done properly.

Volunteers log their hours and thank each other. Organisations confirm the hours, keep their volunteer register and see who is insured. Every confirmed hour adds one tile to a shared mosaic.

**[Open the live demo](https://pvjustin16.github.io/impact/)** (English and Italian, sample data only)

![The Impact feed on a phone and the organisation page](docs/screenshot.png)

## Why

In Italy, organisations in the Terzo Settore must list their regular volunteers in a register and insure them ([D.Lgs. 117/2017](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2017-07-03;117), articles 17 and 18). One detail is easy to miss: cover starts at 24:00 on the day of registration. Someone who is registered in the morning and helps that same afternoon is not insured yet.

Impact checks this for every logged activity and tells the organisation.

## What it does

| Volunteers | Organisations |
|---|---|
| Log hours and see them confirmed | Accept or decline requests to join |
| See a feed of recent activity and say *grazie* | Confirm hours, with a warning if the person was not insured that day |
| Follow weekly hours and streaks | Keep a register where entries are added, never changed |
| Join organisations | Track the policy, its end date and what the insurer still needs to know |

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
python build_demo.py             # rebuild docs/index.html after changing the page
```

## How it is built

Python, Flask and SQLite on the server. Plain HTML, CSS and JavaScript in the browser, with no framework and no build tools.

| Start reading here | What is inside |
|---|---|
| `rules.py` | The rules, as small functions: insurance cover, weekly hours, streaks, register check |
| `schema.sql` | The tables, and the triggers that block changes to the register |
| `app.py` | Accounts, permissions and the JSON API |
| `static/app.js` | The four views |
| `static/words.js` | Every word on the page, in both languages |
| `demo/demo.js` | A copy of the server that runs in the browser, for the public demo |
| `sql/practice.sql` | Ten SQL questions about the data, from easy to harder |
| `tests/` | Tests for the rules, the permissions and the full journey |

### Three decisions worth knowing

1. **The register only grows.** Ending a volunteer adds a new entry. Database triggers refuse updates and deletes.
2. **Changes can be detected.** Each entry stores a SHA-256 fingerprint of itself and the entry before it. If someone edits an old row behind the app's back, *Check the register* shows which one.
3. **The browser never says which organisation it is.** The server works it out from the signed-in person, so staff cannot reach another organisation's data.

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

## Settings

| Variable | Use |
|---|---|
| `IMPACT_SECRET_KEY` | Signs the session cookie. Without it, everyone is signed out at each restart |
| `IMPACT_DATABASE` | Path of the database file |
| `IMPACT_HTTPS` | Set to `1` behind HTTPS, so cookies are only sent securely |

## Credits

Built by [Justin Plammootil Varghese](https://github.com/pvJustin16) with Claude Code. The typeface is Red Hat Display, under the SIL Open Font License.
