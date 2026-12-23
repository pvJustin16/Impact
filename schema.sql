-- Impact: database tables (SQLite)

CREATE TABLE people (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  -- The register needs a tax code, OR a place and date of birth.
  tax_code      TEXT,
  birth_date    TEXT,
  birth_place   TEXT,
  residence     TEXT,
  weekly_goal   REAL NOT NULL DEFAULT 3,    -- hours per week
  created_at    TEXT NOT NULL
);

CREATE TABLE organisations (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL UNIQUE,
  area   TEXT NOT NULL,
  cause  TEXT NOT NULL CHECK (cause IN ('food', 'green', 'learning', 'care')),
  about  TEXT NOT NULL DEFAULT ''
);

-- Who runs an organisation. In this version, one person runs one organisation.
CREATE TABLE staff (
  person_id INTEGER PRIMARY KEY REFERENCES people(id),
  org_id    INTEGER NOT NULL REFERENCES organisations(id)
);

CREATE TABLE memberships (
  id           INTEGER PRIMARY KEY,
  person_id    INTEGER NOT NULL REFERENCES people(id),
  org_id       INTEGER NOT NULL REFERENCES organisations(id),
  status       TEXT NOT NULL CHECK (status IN ('requested', 'active', 'ended', 'declined')),
  requested_on TEXT NOT NULL
);
-- A person can only have one open membership per organisation.
CREATE UNIQUE INDEX one_open_membership
  ON memberships (person_id, org_id) WHERE status IN ('requested', 'active');

-- The volunteer register. Rows are only ever added, never changed.
CREATE TABLE register_entries (
  id            INTEGER PRIMARY KEY,
  org_id        INTEGER NOT NULL REFERENCES organisations(id),
  number        INTEGER NOT NULL,           -- 1, 2, 3 ... inside each organisation
  membership_id INTEGER NOT NULL REFERENCES memberships(id),
  action        TEXT NOT NULL CHECK (action IN ('registered', 'removed')),
  name          TEXT NOT NULL,
  tax_code      TEXT,
  birth_date    TEXT,
  birth_place   TEXT,
  residence     TEXT NOT NULL,
  day           TEXT NOT NULL,              -- the day the volunteer starts or stops
  recorded_at   TEXT NOT NULL,              -- the moment the row was written
  previous_hash TEXT NOT NULL,
  hash          TEXT NOT NULL,
  UNIQUE (org_id, number)
);

CREATE TRIGGER register_no_update BEFORE UPDATE ON register_entries
BEGIN SELECT RAISE(ABORT, 'The register cannot be changed. Add a new entry.'); END;

CREATE TRIGGER register_no_delete BEFORE DELETE ON register_entries
BEGIN SELECT RAISE(ABORT, 'The register cannot be deleted.'); END;

CREATE TABLE policies (
  id        INTEGER PRIMARY KEY,
  org_id    INTEGER NOT NULL REFERENCES organisations(id),
  insurer   TEXT NOT NULL,
  number    TEXT NOT NULL,
  starts_on TEXT NOT NULL,
  ends_on   TEXT NOT NULL,
  CHECK (ends_on >= starts_on)
);

-- Which register entries the insurer has been told about.
CREATE TABLE insurer_notices (
  entry_id INTEGER PRIMARY KEY REFERENCES register_entries(id),
  sent_on  TEXT NOT NULL
);

-- Work that an organisation plans, and the people who booked a place.
CREATE TABLE shifts (
  id     INTEGER PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organisations(id),
  title  TEXT NOT NULL,
  area   TEXT NOT NULL,
  day    TEXT NOT NULL,
  starts TEXT NOT NULL,                     -- 'HH:MM'
  ends   TEXT NOT NULL,
  places INTEGER NOT NULL CHECK (places > 0),
  CHECK (ends > starts)
);

CREATE TABLE bookings (
  shift_id  INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id),
  PRIMARY KEY (shift_id, person_id)
);

CREATE TABLE activities (
  id         INTEGER PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id),
  org_id     INTEGER NOT NULL REFERENCES organisations(id),
  shift_id   INTEGER REFERENCES shifts(id), -- empty when the work was not a planned shift
  title      TEXT NOT NULL,
  area       TEXT NOT NULL,
  done_on    TEXT NOT NULL,
  hours      REAL NOT NULL CHECK (hours >= 0.5 AND hours <= 12),
  result      INTEGER CHECK (result > 0),   -- what this person achieved, for example 40 ...
  result_kind TEXT CHECK (result_kind IN ('meals', 'kg', 'plants', 'children', 'visits')),
  status      TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'confirmed', 'declined')),
  CHECK ((result IS NULL) = (result_kind IS NULL))
);
CREATE UNIQUE INDEX one_log_per_shift ON activities (person_id, shift_id) WHERE shift_id IS NOT NULL;
CREATE INDEX activities_by_org ON activities (org_id, done_on);
CREATE INDEX activities_by_person ON activities (person_id, done_on);

CREATE TABLE thanks (
  activity_id INTEGER NOT NULL REFERENCES activities(id),
  person_id   INTEGER NOT NULL REFERENCES people(id),
  PRIMARY KEY (activity_id, person_id)
);
