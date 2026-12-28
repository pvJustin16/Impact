// A copy of the server that runs inside the browser, for the public demo.
// It follows the same rules as app.py, rules.py and insights.py. Nothing leaves the page.
// tests/test_demo.py runs both with the same data and checks that the answers are equal.
{
  const FIRST_HASH = '0'.repeat(64);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // The same clock as the server: the date and time in Rome.
  const moment = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`; };
  const today = () => moment().slice(0, 10);
  const shift = (day, by) => { const [y, m, d] = day.split('-').map(Number); return iso(new Date(y, m - 1, d + by)); };
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const fail = (code) => { throw new Error(code); };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const sum = (list, key) => list.reduce((s, x) => s + (typeof key === 'function' ? key(x) : x[key]), 0);
  const by = (...keys) => (a, b) => { for (const k of keys) { const down = k[0] === '-'; const key = down ? k.slice(1) : k; if (a[key] !== b[key]) return (a[key] < b[key] ? -1 : 1) * (down ? -1 : 1); } return 0; };
  const pick = (x, ...keys) => Object.fromEntries(keys.map((k) => [k, x[k] ?? null]));
  const text = (data, field, longest = 120, required = true) => { const v = String(data[field] ?? '').trim(); if (required && !v) fail('missing_field'); if (v.length > longest) fail('too_long'); return v; };
  const halves = (n, largest) => (typeof n === 'number' && n >= 0.5 && n <= largest && n * 2 % 1 === 0 ? n : fail('bad_hours'));
  const whole = (n, low, high, code) => (Number.isInteger(n) && n >= low && n <= high ? n : fail(code));
  let db;

  async function sha256(value) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const FIELDS = ['org_id', 'number', 'membership_id', 'action', 'name', 'tax_code', 'birth_date', 'birth_place', 'residence', 'day', 'recorded_at'];
  const entryHash = (entry, previous) => sha256(JSON.stringify([...FIELDS.map((f) => entry[f] ?? null), previous]));

  const find = (table, id) => db[table].find((r) => r.id === Number(id));
  const insert = (table, row) => { const id = Math.max(0, ...db[table].map((r) => r.id)) + 1; db[table].push({ id, ...row }); return id; };

  async function addEntry(membershipId, action, day, told, recordedAt = new Date().toISOString()) {
    const m = find('memberships', membershipId);
    const p = find('people', m.person);
    const chain = db.register.filter((r) => r.org_id === m.org);
    const entry = { org_id: m.org, number: chain.length + 1, membership_id: m.id, action, day, recorded_at: recordedAt, ...pick(p, 'name', 'tax_code', 'birth_date', 'birth_place', 'residence') };
    entry.previous_hash = chain.at(-1)?.hash || FIRST_HASH;
    entry.hash = await entryHash(entry, entry.previous_hash);
    insert('register', { ...entry, told });
  }

  async function fill(sample) {
    const ago = (days) => shift(today(), -days);
    db = { me: sample.me, people: clone(sample.people), organisations: clone(sample.organisations), staff: clone(sample.staff),
      policies: sample.policies.map((p, i) => ({ id: i + 1, org: p.org, insurer: p.insurer, number: p.number, starts_on: ago(p.started_ago), ends_on: ago(-p.ends_in) })),
      memberships: [], register: [], shifts: [], activities: [] };
    const events = [];
    for (const m of sample.memberships) {
      const id = insert('memberships', { person: m.person, org: m.org, status: 'ended_ago' in m ? 'ended' : 'active', requested_on: ago(m.ago + 1) });
      events.push([m.ago, id, 'registered', m.told]);
      if ('ended_ago' in m) events.push([m.ended_ago, id, 'removed', m.told]);
    }
    for (const [days, id, action, told] of events.sort((a, b) => b[0] - a[0])) await addEntry(id, action, ago(days), told, `${ago(days)}T08:00:00+00:00`);
    for (const r of sample.requests) insert('memberships', { person: r.person, org: r.org, status: 'requested', requested_on: ago(r.ago) });
    for (const s of sample.shifts) insert('shifts', { org: s.org, title: s.title, area: s.area, day: ago(-s.in), starts: s.starts, ends: s.ends, places: s.places, people: [...s.booked] });
    for (const a of sample.activities) insert('activities', { person: a.person, org: a.org, shift: null, title: a.title, area: a.area, done_on: ago(a.ago), hours: a.hours, result: a.result ?? null, result_kind: a.result_kind ?? null, status: a.status, thanks: [...a.thanks] });
  }

  // ----- Rules (the same as rules.py) -----
  const policiesOf = (org) => db.policies.filter((p) => p.org === org).sort(by('-ends_on', '-id')).map((p) => pick(p, 'insurer', 'number', 'starts_on', 'ends_on'));
  const policyOn = (day, list) => list.find((p) => p.starts_on <= day && day <= p.ends_on) || null;
  const coveredOn = (day, start, end, list) => Boolean(start && day > start && !(end && day > end) && policyOn(day, list));
  function coverState(start, end, list) {
    if (end && today() > end) return 'ended';
    if (!policyOn(today(), list)) return 'no_policy';
    if (today() === start) return 'starts_tonight';
    return end === today() ? 'ends_tonight' : 'covered';
  }
  const mondayOf = (day) => { const [y, m, d] = day.split('-').map(Number); return shift(day, -((new Date(y, m - 1, d).getDay() + 6) % 7)); };
  const weekStarts = (n) => Array.from({ length: n }, (_, i) => shift(mondayOf(today()), -7 * (n - 1 - i)));
  function streakOf(done) {
    const active = new Set(done.map((a) => mondayOf(a.done_on)));
    let week = mondayOf(today());
    if (!active.has(week)) week = shift(week, -7);
    let streak = 0;
    while (active.has(week)) { streak += 1; week = shift(week, -7); }
    return streak;
  }
  const entryOf = (membership, action) => db.register.find((r) => r.membership_id === membership && r.action === action);
  const periods = (person, org) => db.memberships.filter((m) => m.person === person && m.org === org).map((m) => ({ start: entryOf(m.id, 'registered')?.day, end: entryOf(m.id, 'removed')?.day })).filter((p) => p.start);
  const insuredOn = (day, person, org) => periods(person, org).some((p) => coveredOn(day, p.start, p.end, policiesOf(org)));
  const isReady = (p) => Boolean((p.tax_code || (p.birth_date && p.birth_place)) && p.residence);
  const shortName = (name) => { const parts = name.split(/\s+/); return parts.length === 1 ? name : `${parts[0]} ${parts.at(-1)[0]}.`; };
  const isOpen = (m) => ['requested', 'active'].includes(m.status);
  const isMember = (person, org) => db.memberships.some((m) => m.person === person && m.org === org && m.status === 'active');

  const me = () => find('people', db.me) || fail('sign_in_first');
  const myOrg = () => (db.staff.find((s) => s.person === me().id) || fail('staff_only')).org;
  const own = (table, id, status) => { const row = find(table, id); return row && row.org === myOrg() && (!status || row.status === status) ? row : fail('not_found'); };

  // ----- Shared answers -----
  const shiftView = (s) => { const o = find('organisations', s.org); return { ...pick(s, 'id', 'title', 'area', 'day', 'starts', 'ends', 'places'), org_id: s.org, org: o.name, cause: o.cause, taken: s.people.length }; };
  const hoursOf = (org) => db.activities.filter((a) => a.org === org && a.status !== 'declined').sort(by('-done_on', '-id'))
    .map((a) => ({ ...pick(a, 'id', 'title', 'area', 'done_on', 'hours', 'result', 'result_kind', 'status'), person_id: a.person, name: find('people', a.person).name, covered: insuredOn(a.done_on, a.person, org) }));

  function organisationPage(org) {
    const policies = policiesOf(org);
    const current = policyOn(today(), policies);
    const last = policies[0]?.ends_on ?? null;
    const left = current && daysBetween(today(), last);
    const hours = hoursOf(org);
    const register = db.memberships.filter((m) => m.org === org).map((m) => ({ m, start: entryOf(m.id, 'registered'), end: entryOf(m.id, 'removed') })).filter((x) => x.start)
      .map(({ m, start, end }) => ({ ...pick(start, 'number', 'name', 'tax_code', 'birth_date', 'birth_place', 'residence'), membership_id: m.id, start: start.day, end: end?.day ?? null,
        insurer_told: Boolean(start.told && (!end || end.told)), hours: sum(db.activities.filter((a) => a.person === m.person && a.org === org && a.status === 'confirmed'), 'hours'), cover: coverState(start.day, end?.day, policies) })).sort(by('number'));
    const page = {
      org: pick(find('organisations', org), 'id', 'name', 'area', 'cause'), policy: current || policies[0] || null, policy_in_force: Boolean(current), policy_ends: last,
      policy_days_left: left, policy_ending: Boolean(current) && left <= 30, register,
      requests: db.memberships.filter((m) => m.org === org && m.status === 'requested').sort(by('requested_on', 'id')).map((m) => ({ id: m.id, name: find('people', m.person).name, requested_on: m.requested_on })),
      waiting: hours.filter((h) => h.status === 'waiting'), uncovered: hours.filter((h) => h.status === 'confirmed' && !h.covered),
      shifts: db.shifts.filter((s) => s.org === org && s.day >= today()).sort(by('day', 'starts', 'id')).map((s) => ({ ...shiftView(s), people: s.people.map((p) => find('people', p).name).sort(), policy: Boolean(policyOn(s.day, policies)) })),
    };
    page.tasks = page.requests.length + page.waiting.length + Number(register.some((r) => !r.insurer_told)) + Number(page.policy_ending || !page.policy_in_force);
    return page;
  }

  const byWeek = (list) => weekStarts(12).map((start) => { const inWeek = list.filter((a) => mondayOf(a.done_on) === start); return { start, hours: sum(inWeek, 'hours'), people: new Set(inWeek.map((a) => a.person)).size }; });
  const resultsOf = (list) => Object.entries(list.reduce((all, a) => { if (a.result) all[a.result_kind] = (all[a.result_kind] || 0) + a.result; return all; }, {})).map(([kind, total]) => ({ kind, total })).sort(by('-total', 'kind'));

  // ----- Routes (the same paths as app.py) -----
  const routes = {
    'GET /api/me': () => {
      const p = db.me && find('people', db.me);
      const s = p && db.staff.find((x) => x.person === p.id);
      return { person: p ? pick(p, 'id', 'name', 'weekly_goal') : null, org: s ? pick(find('organisations', s.org), 'id', 'name') : null, tasks: s ? organisationPage(s.org).tasks : 0, today: today() };
    },
    // The demo has no passwords: any password opens a sample account.
    'POST /api/login': (_, data) => { db.me = (db.people.find((x) => x.email === text(data, 'email', 200).toLowerCase()) || fail('wrong_login')).id; },
    'POST /api/logout': () => { db.me = null; },
    'POST /api/signup': (_, data) => {
      const name = text(data, 'name', 80);
      const email = text(data, 'email', 200).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('bad_email');
      if (String(data.password).length < 10) fail('short_password');
      if (db.people.some((p) => p.email === email)) fail('email_taken');
      db.me = insert('people', { name, email, weekly_goal: 3 });
    },
    'GET /api/home': () => {
      const mine = me();
      const since = shift(today(), -29);
      const own30 = db.activities.filter((a) => a.person === mine.id);
      const booked = db.shifts.filter((s) => s.people.includes(mine.id) && s.day >= shift(today(), -14) && !own30.some((a) => a.shift === s.id)).sort(by('day', 'starts', 'id'));
      const over = (s) => `${s.day} ${s.ends}` <= moment();
      return {
        goal: mine.weekly_goal, streak: streakOf(own30.filter((a) => a.status === 'confirmed')),
        week_hours: sum(own30.filter((a) => a.done_on >= mondayOf(today()) && a.status !== 'declined'), 'hours'),
        to_log: booked.filter(over).map(shiftView), next_shift: booked.filter((s) => !over(s)).map(shiftView)[0] || null,
        feed: db.activities.filter((a) => a.done_on >= since && (a.status === 'confirmed' || (a.status === 'waiting' && a.person === mine.id))).sort(by('-done_on', '-id')).map((a) => {
          const o = find('organisations', a.org);
          return { ...pick(a, 'id', 'title', 'area', 'done_on', 'hours', 'result', 'result_kind', 'status'), who: shortName(find('people', a.person).name), org: o.name, cause: o.cause, mine: a.person === mine.id, thanks: a.thanks.length, thanked: a.thanks.includes(mine.id), close: isMember(mine.id, a.org) };
        }),
      };
    },
    'POST /api/activities': (_, data) => {
      halves(data.hours, 12);
      if (data.done_on > today()) fail('future_date');
      const m = db.memberships.find((x) => x.person === me().id && x.org === data.org_id && x.status === 'active') || fail('not_a_member');
      if (data.done_on < entryOf(m.id, 'registered').day) fail('before_start');
      if (data.result != null) whole(data.result, 1, 9999, 'bad_result');
      if (data.shift_id && db.activities.some((a) => a.person === db.me && a.shift === data.shift_id)) fail('already_logged');
      insert('activities', { person: db.me, org: data.org_id, shift: data.shift_id || null, title: text(data, 'title'), area: text(data, 'area', 60), done_on: data.done_on, hours: data.hours, result: data.result ?? null, result_kind: data.result ? data.result_kind : null, status: 'waiting', thanks: [] });
    },
    'POST /api/activities/:id/thanks': (id, data) => {
      const a = find('activities', id);
      if (a.person === me().id) fail('own_activity');
      a.thanks = [...a.thanks.filter((p) => p !== db.me), ...(data.thanks ? [db.me] : [])];
    },
    'GET /api/explore': () => {
      const mine = me();
      return { ready: isReady(mine),
        organisations: [...db.organisations].sort(by('name')).map((o) => ({ ...pick(o, 'id', 'name', 'area', 'cause', 'about'), volunteers: db.memberships.filter((m) => m.org === o.id && m.status === 'active').length, status: db.memberships.find((m) => m.org === o.id && m.person === mine.id && isOpen(m))?.status ?? null })),
        shifts: db.shifts.filter((s) => s.day >= today() && s.day <= shift(today(), 28)).sort(by('day', 'starts', 'id')).map((s) => { const member = isMember(mine.id, s.org); return { ...shiftView(s), booked: s.people.includes(mine.id), member, insured: member && insuredOn(s.day, mine.id, s.org) }; }) };
    },
    'POST /api/organisations/:id/join': (id) => {
      if (!isReady(me())) fail('details_first');
      if (db.memberships.some((m) => m.person === db.me && m.org === Number(id) && isOpen(m))) fail('already_joined');
      insert('memberships', { person: db.me, org: Number(id), status: 'requested', requested_on: today() });
    },
    'POST /api/shifts/:id/book': (id, data) => {
      const s = find('shifts', id) || fail('not_found');
      if (`${s.day} ${s.starts}` <= moment()) fail('shift_started');
      const others = s.people.filter((p) => p !== me().id);
      if (data.book) {
        if (!isMember(db.me, s.org)) fail('not_a_member');
        if (!insuredOn(s.day, db.me, s.org)) fail('not_insured_then');
        if (others.length >= s.places) fail('shift_full');
      }
      s.people = data.book ? [...others, db.me] : others;
    },
    'GET /api/insights': () => {
      const mine = me();
      const done = db.activities.filter((a) => a.person === mine.id && a.status === 'confirmed');
      const from = weekStarts(26)[0];
      const group = (key) => done.reduce((all, a) => { const k = key(a); all[k] = (all[k] || 0) + a.hours; return all; }, {});
      return {
        goal: mine.weekly_goal, streak: streakOf(done), weeks: byWeek(done), calendar_from: from, results: resultsOf(done),
        totals: { hours: sum(done, 'hours'), activities: done.length, weeks: new Set(done.map((a) => mondayOf(a.done_on))).size, thanks: sum(db.activities.filter((a) => a.person === mine.id), (a) => a.thanks.length) },
        calendar: Object.entries(group((a) => a.done_on)).filter(([day]) => day >= from).map(([day, hours]) => ({ day, hours })).sort(by('day')),
        causes: Object.entries(group((a) => find('organisations', a.org).cause)).map(([cause, hours]) => ({ cause, hours })).sort(by('-hours', 'cause')),
      };
    },
    'GET /api/org/insights': () => {
      const org = myOrg();
      const last30 = shift(today(), -29);
      const all = db.activities.filter((a) => a.org === org && a.status === 'confirmed');
      const recent = all.filter((a) => a.done_on >= shift(today(), -89));
      const present = all.filter((a) => a.done_on >= last30);
      const before = all.filter((a) => a.done_on >= shift(today(), -59) && a.done_on < last30);
      const who = (list) => new Set(list.map((a) => a.person));
      const planned = db.shifts.filter((s) => s.org === org && s.day >= today() && s.day <= shift(today(), 14));
      return {
        hours_now: sum(present, 'hours'), hours_before: sum(before, 'hours'), people_now: who(present).size, people_before: who(before).size, returned: [...who(before)].filter((p) => who(present).has(p)).length,
        weeks: byWeek(all), results: resultsOf(recent), recent_hours: sum(recent, 'hours'), insured_hours: sum(recent.filter((a) => insuredOn(a.done_on, a.person, org)), 'hours'),
        top: [...who(recent)].map((p) => { const list = recent.filter((a) => a.person === p); return { name: find('people', p).name, hours: sum(list, 'hours'), activities: list.length }; }).sort(by('-hours', 'name')).slice(0, 5),
        places: { places: sum(planned, 'places'), taken: sum(planned, (s) => s.people.length) },
      };
    },
    'GET /api/profile': () => {
      const mine = me();
      return { goal: mine.weekly_goal, ready: isReady(mine), details: Object.fromEntries(['name', 'email', 'tax_code', 'birth_date', 'birth_place', 'residence'].map((k) => [k, mine[k] || ''])),
        memberships: db.memberships.filter((m) => m.person === mine.id && isOpen(m)).map((m) => { const o = find('organisations', m.org); const start = entryOf(m.id, 'registered')?.day ?? null; return { org_id: m.org, org: o.name, area: o.area, cause: o.cause, status: m.status, start, cover: start && coverState(start, null, policiesOf(m.org)) }; }).sort(by('org')) };
    },
    'POST /api/goal': (_, data) => { me().weekly_goal = halves(data.goal, 40); },
    'POST /api/details': (_, data) => {
      const tax = text(data, 'tax_code', 16, false).toUpperCase();
      const place = text(data, 'birth_place', 80, false);
      const residence = text(data, 'residence', 160);
      if (tax && !/^[A-Z0-9]{16}$/.test(tax)) fail('bad_tax_code');
      if (data.birth_date && data.birth_date >= today()) fail('bad_date');
      if (!tax && !(data.birth_date && place)) fail('need_identity');
      Object.assign(me(), { tax_code: tax || null, birth_date: data.birth_date || null, birth_place: place || null, residence });
    },
    'POST /api/organisations': (_, data) => {
      const name = text(data, 'name', 80);
      if (db.staff.some((s) => s.person === me().id) || db.organisations.some((o) => o.name === name)) fail('org_exists');
      db.staff.push({ person: db.me, org: insert('organisations', { name, area: text(data, 'area', 60), cause: data.cause, about: text(data, 'about', 160, false) }) });
    },
    'GET /api/org': () => organisationPage(myOrg()),
    'POST /api/org/requests/:id': async (id, data) => {
      const m = own('memberships', id, 'requested');
      m.status = data.accept ? 'active' : 'declined';
      if (data.accept) await addEntry(m.id, 'registered', today(), false);
    },
    'POST /api/org/volunteers/:id/end': async (id) => {
      const m = own('memberships', id, 'active');
      m.status = 'ended';
      await addEntry(m.id, 'removed', today(), false);
      for (const s of db.shifts) if (s.org === m.org && s.day > today()) s.people = s.people.filter((p) => p !== m.person);
    },
    'POST /api/org/activities/:id': (id, data) => { own('activities', id, 'waiting').status = data.confirm ? 'confirmed' : 'declined'; },
    'POST /api/org/shifts': (_, data) => {
      if (data.day < today()) fail('past_date');
      if (data.ends <= data.starts) fail('bad_time');
      whole(data.places, 1, 200, 'bad_places');
      for (let n = 0; n < whole(data.weeks, 1, 12, 'bad_weeks'); n += 1) insert('shifts', { org: myOrg(), title: text(data, 'title'), area: text(data, 'area', 60), day: shift(data.day, 7 * n), starts: data.starts, ends: data.ends, places: data.places, people: [] });
    },
    'POST /api/org/shifts/:id/cancel': (id) => { const s = own('shifts', id); db.shifts = db.shifts.filter((x) => x !== s); },
    'POST /api/org/policy': (_, data) => {
      if (data.ends_on < data.starts_on) fail('bad_period');
      insert('policies', { org: myOrg(), insurer: text(data, 'insurer', 80), number: text(data, 'number', 60), starts_on: data.starts_on, ends_on: data.ends_on });
    },
    'POST /api/org/insurer-told': () => { const org = myOrg(); db.register.forEach((r) => { if (r.org_id === org) r.told = true; }); },
    'GET /api/org/check': async () => {
      const entries = db.register.filter((r) => r.org_id === myOrg());
      let previous = FIRST_HASH;
      for (const [i, e] of entries.entries()) {
        if (e.number !== i + 1 || e.previous_hash !== previous || e.hash !== await entryHash(e, previous)) return { entries: entries.length, broken_at: i + 1 };
        previous = e.hash;
      }
      return { entries: entries.length, broken_at: null };
    },
  };

  window.impactWaits = true;
  window.impactFooter = {
    en: 'Demo with sample data. Every person, organisation and policy is invented. What you add stays on this page and disappears when you close it, so please do not enter real details.',
    it: 'Demo con dati di esempio. Persone, enti e polizze sono inventati. Quello che aggiungi resta in questa pagina e sparisce quando la chiudi, quindi non inserire dati reali.',
  };
  window.impactFill = fill;
  window.impactServer = async (method, path, data) => {
    const id = path.match(/\d+/)?.[0];
    const route = routes[`${method} ${path.replace(/\d+/, ':id')}`] || fail('other');
    return clone(await route(id, data) ?? { ok: true });
  };

  addEventListener('DOMContentLoaded', () => {
    const start = async (saved) => {
      if (saved?.db) { db = saved.db; Object.assign(drafts, saved.drafts); Object.assign(state.show, saved.show); } else {
        await fill(window.IMPACT_SAMPLE);
        // People start at the front door. A link to a screen, such as #explore, opens it signed in.
        if (!location.hash) await window.impactServer('POST', '/api/logout');
      }
      draw();
    };
    const hot = window.claude?.hot;
    hot?.snapshot?.(() => clone({ db, drafts, show: state.show }));
    if (hot?.ready) hot.ready(start); else start(hot?.data);
  });
}
