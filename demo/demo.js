// A small copy of the server that runs inside the browser, for the public demo.
// It follows the same rules as app.py and rules.py. Nothing leaves the page.
{
  const FIRST_HASH = '0'.repeat(64);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const shift = (day, by) => { const [y, m, d] = day.split('-').map(Number); return iso(new Date(y, m - 1, d + by)); };
  const fail = (code) => { throw new Error(code); };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  let db;

  async function sha256(text) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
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
    const last = chain.at(-1);
    const entry = { org_id: m.org, number: chain.length + 1, membership_id: m.id, action, day, recorded_at: recordedAt,
      name: p.name, tax_code: p.tax_code || null, birth_date: p.birth_date || null, birth_place: p.birth_place || null, residence: p.residence };
    entry.previous_hash = last ? last.hash : FIRST_HASH;
    entry.hash = await entryHash(entry, entry.previous_hash);
    insert('register', { ...entry, told });
  }

  async function fill(sample) {
    const ago = (days) => shift(today(), -days);
    db = { me: sample.me, people: clone(sample.people), organisations: clone(sample.organisations), staff: clone(sample.staff),
      policies: sample.policies.map((p, i) => ({ id: i + 1, org: p.org, insurer: p.insurer, number: p.number, starts_on: ago(p.started_ago), ends_on: ago(-p.ends_in) })),
      memberships: [], register: [], activities: [] };
    const events = [];
    for (const m of sample.memberships) {
      const id = insert('memberships', { person: m.person, org: m.org, status: 'ended_ago' in m ? 'ended' : 'active', requested_on: ago(m.ago + 1) });
      events.push([m.ago, id, 'registered', m.told]);
      if ('ended_ago' in m) events.push([m.ended_ago, id, 'removed', m.told]);
    }
    for (const [days, id, action, told] of events.sort((a, b) => b[0] - a[0])) await addEntry(id, action, ago(days), told, `${ago(days)}T08:00:00+00:00`);
    for (const r of sample.requests) insert('memberships', { person: r.person, org: r.org, status: 'requested', requested_on: ago(r.ago) });
    for (const a of [...sample.activities].reverse()) insert('activities', { person: a.person, org: a.org, title: a.title, area: a.area, done_on: ago(a.ago), hours: a.hours, status: a.status, thanks: a.thanks || [] });
  }

  // ----- Rules (the same as rules.py) -----
  const policiesOf = (org) => db.policies.filter((p) => p.org === org).sort((a, b) => (a.ends_on < b.ends_on ? 1 : -1));
  const policyOn = (day, list) => list.find((p) => p.starts_on <= day && day <= p.ends_on) || null;
  const coveredOn = (day, start, end, list) => Boolean(start && day > start && !(end && day > end) && policyOn(day, list));
  function coverState(start, end, list) {
    if (end && today() > end) return 'ended';
    if (!policyOn(today(), list)) return 'no_policy';
    if (today() === start) return 'starts_tonight';
    return end === today() ? 'ends_tonight' : 'covered';
  }
  const mondayOf = (day) => { const [y, m, d] = day.split('-').map(Number); return shift(day, -((new Date(y, m - 1, d).getDay() + 6) % 7)); };
  const span = (membershipId) => ({
    start: db.register.find((r) => r.membership_id === membershipId && r.action === 'registered'),
    end: db.register.find((r) => r.membership_id === membershipId && r.action === 'removed'),
  });
  const ready = (p) => Boolean((p.tax_code || (p.birth_date && p.birth_place)) && p.residence);
  const shortName = (name) => { const parts = name.split(/\s+/); return parts.length === 1 ? name : `${parts[0]} ${parts.at(-1)[0]}.`; };
  const open = (m) => ['requested', 'active'].includes(m.status);

  const need = (data, ...fields) => fields.forEach((f) => String(data[f] ?? '').trim() || fail('missing_field'));
  const me = () => find('people', db.me) || fail('sign_in_first');
  const myOrg = () => (db.staff.find((s) => s.person === me().id) || fail('staff_only')).org;
  const own = (table, id, status) => { const row = find(table, id); return row && row.org === myOrg() && row.status === status ? row : fail('not_found'); };

  // ----- Routes (the same paths as app.py) -----
  const routes = {
    'GET /api/me': () => {
      const p = db.me && find('people', db.me);
      const s = p && db.staff.find((x) => x.person === p.id);
      return { person: p ? { id: p.id, name: p.name } : null, org: s ? find('organisations', s.org) : null, today: today() };
    },
    // The demo has no passwords: any password opens a sample account.
    'POST /api/login': (_, data) => { const p = db.people.find((x) => x.email === String(data.email).trim().toLowerCase()) || fail('wrong_login'); db.me = p.id; },
    'POST /api/logout': () => { db.me = null; },
    'POST /api/signup': (_, data) => {
      need(data, 'name', 'email');
      const email = data.email.trim().toLowerCase();
      if (String(data.password).length < 10) fail('short_password');
      if (db.people.some((p) => p.email === email)) fail('email_taken');
      db.me = insert('people', { name: data.name.trim(), email });
    },
    'GET /api/feed': () => {
      const mine = me().id;
      const since = shift(today(), -29);
      const list = db.activities.filter((a) => a.done_on >= since && (a.status === 'confirmed' || (a.status === 'waiting' && a.person === mine)))
        .sort((a, b) => (a.done_on === b.done_on ? b.id - a.id : a.done_on < b.done_on ? 1 : -1));
      return { days: 30, activities: list.map((a) => {
        const org = find('organisations', a.org);
        return { ...a, who: shortName(find('people', a.person).name), org: org.name, cause: org.cause, thanks: a.thanks.length, thanked: a.thanks.includes(mine), mine: a.person === mine };
      }) };
    },
    'POST /api/activities': (_, data) => {
      need(data, 'title', 'area', 'done_on');
      const m = db.memberships.find((x) => x.person === me().id && x.org === data.org_id && x.status === 'active') || fail('not_a_member');
      if (data.done_on > today()) fail('future_date');
      if (data.done_on < span(m.id).start.day) fail('before_start');
      insert('activities', { person: db.me, org: data.org_id, title: data.title.trim(), area: data.area.trim(), done_on: data.done_on, hours: data.hours, status: 'waiting', thanks: [] });
    },
    'POST /api/activities/:id/thanks': (id) => {
      const a = find('activities', id);
      if (a.person === me().id) fail('own_activity');
      a.thanks = a.thanks.includes(db.me) ? a.thanks.filter((p) => p !== db.me) : [...a.thanks, db.me];
    },
    'GET /api/profile': () => {
      const p = me();
      const done = db.activities.filter((a) => a.person === p.id && a.status === 'confirmed');
      const thisMonday = mondayOf(today());
      const weeks = Array.from({ length: 8 }, (_, i) => shift(thisMonday, -7 * (7 - i)))
        .map((start) => ({ start, hours: done.filter((a) => mondayOf(a.done_on) === start).reduce((s, a) => s + a.hours, 0) }));
      const active = new Set(done.map((a) => mondayOf(a.done_on)));
      let week = active.has(thisMonday) ? thisMonday : shift(thisMonday, -7);
      let streak = 0;
      while (active.has(week)) { streak += 1; week = shift(week, -7); }
      const mine = db.memberships.filter((m) => m.person === p.id && open(m));
      const byName = (key) => (a, b) => a[key].localeCompare(b[key]);
      return {
        total: done.reduce((s, a) => s + a.hours, 0), weeks, streak, ready: ready(p),
        memberships: mine.map((m) => { const s = span(m.id); return { org_id: m.org, org: find('organisations', m.org).name, status: m.status, start: s.start?.day, cover: s.start && coverState(s.start.day, s.end?.day, policiesOf(m.org)) }; }).sort(byName('org')),
        organisations: db.organisations.filter((o) => !mine.some((m) => m.org === o.id)).sort(byName('name')),
        details: Object.fromEntries(['name', 'tax_code', 'birth_date', 'birth_place', 'residence'].map((k) => [k, p[k] || ''])),
      };
    },
    'POST /api/details': (_, data) => {
      need(data, 'residence');
      const tax = String(data.tax_code || '').trim().toUpperCase();
      if (tax && !/^[A-Z0-9]{16}$/.test(tax)) fail('bad_tax_code');
      if (data.birth_date && data.birth_date >= today()) fail('bad_date');
      if (!tax && !(data.birth_date && String(data.birth_place).trim())) fail('need_identity');
      Object.assign(me(), { tax_code: tax, birth_date: data.birth_date, birth_place: String(data.birth_place).trim(), residence: data.residence.trim() });
    },
    'POST /api/organisations/:id/join': (id) => {
      if (!ready(me())) fail('details_first');
      if (db.memberships.some((m) => m.person === db.me && m.org === Number(id) && open(m))) fail('already_joined');
      insert('memberships', { person: db.me, org: Number(id), status: 'requested', requested_on: today() });
    },
    'POST /api/organisations': (_, data) => {
      need(data, 'name', 'area', 'cause');
      if (db.staff.some((s) => s.person === me().id) || db.organisations.some((o) => o.name === data.name.trim())) fail('org_exists');
      db.staff.push({ person: db.me, org: insert('organisations', { name: data.name.trim(), area: data.area.trim(), cause: data.cause, about: String(data.about || '').trim() }) });
    },
    'GET /api/org': () => {
      const org = myOrg();
      const policies = policiesOf(org);
      const current = policyOn(today(), policies);
      const spans = db.memberships.filter((m) => m.org === org).map((m) => ({ m, ...span(m.id) })).filter((s) => s.start);
      const register = spans.map(({ m, start, end }) => ({ ...start, membership_id: m.id, start: start.day, end: end?.day || null, insurer_told: start.told && (!end || end.told), cover: coverState(start.day, end?.day, policies) })).sort((a, b) => a.number - b.number);
      const hours = db.activities.filter((a) => a.org === org && a.status !== 'declined').sort((a, b) => (a.done_on < b.done_on ? 1 : -1))
        .map((a) => ({ ...a, name: find('people', a.person).name, covered: spans.some((s) => s.m.person === a.person && coveredOn(a.done_on, s.start.day, s.end?.day, policies)) }));
      const last = policies[0];
      return {
        org: find('organisations', org), policy: current || last || null, policy_in_force: Boolean(current), policy_warning_days: 30,
        policy_days_left: current && Math.round((new Date(last.ends_on) - new Date(today())) / 864e5), register,
        requests: db.memberships.filter((m) => m.org === org && m.status === 'requested').map((m) => ({ ...m, name: find('people', m.person).name })).sort((a, b) => (a.requested_on < b.requested_on ? -1 : 1)),
        waiting: hours.filter((h) => h.status === 'waiting'), uncovered: hours.filter((h) => h.status === 'confirmed' && !h.covered),
      };
    },
    'POST /api/org/requests/:id': async (id, data) => {
      const m = own('memberships', id, 'requested');
      m.status = data.accept ? 'active' : 'declined';
      if (data.accept) await addEntry(m.id, 'registered', today(), false);
    },
    'POST /api/org/volunteers/:id/end': async (id) => { const m = own('memberships', id, 'active'); m.status = 'ended'; await addEntry(m.id, 'removed', today(), false); },
    'POST /api/org/activities/:id': (id, data) => { own('activities', id, 'waiting').status = data.confirm ? 'confirmed' : 'declined'; },
    'POST /api/org/policy': (_, data) => {
      need(data, 'insurer', 'number', 'starts_on', 'ends_on');
      if (data.ends_on < data.starts_on) fail('bad_period');
      insert('policies', { org: myOrg(), insurer: data.insurer.trim(), number: data.number.trim(), starts_on: data.starts_on, ends_on: data.ends_on });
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
    en: 'Demo with sample data: every person, organisation and policy is invented. What you add stays on this page and disappears when you close it, so please do not enter real details. To sign in as a sample person, use sara@example.org and any password.',
    it: 'Demo con dati di esempio: persone, enti e polizze sono inventati. Quello che aggiungi resta in questa pagina e sparisce quando la chiudi, quindi non inserire dati reali. Per accedere come persona di esempio, usa sara@example.org e una password qualsiasi.',
  };
  window.impactServer = async (method, path, data) => {
    const id = path.match(/\d+/)?.[0];
    const route = routes[`${method} ${path.replace(/\d+/, ':id')}`] || fail('other');
    return clone(await route(id, data) ?? { ok: true });
  };

  addEventListener('DOMContentLoaded', () => {
    const start = async (saved) => {
      if (saved?.db) { db = saved.db; Object.assign(drafts, saved.drafts); state.hours = saved.hours; } else await fill(window.IMPACT_SAMPLE);
      draw();
    };
    const hot = window.claude?.hot;
    hot?.snapshot?.(() => clone({ db, drafts, hours: state.hours }));
    if (hot?.ready) hot.ready(start); else start(hot?.data);
  });
}
