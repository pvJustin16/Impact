// Impact front end. One page, four views: #feed, #log, #you, #organisation.
// Every view is a function that fetches its data and returns HTML text.
const VIEWS = ['feed', 'log', 'you', 'organisation'];
const CAUSES = ['food', 'green', 'learning', 'care'];
const MOSAIC = { columns: 15, rows: 8 };
const $ = (selector) => document.querySelector(selector);

const state = { me: null, org: null, today: '', lang: 'en', hours: 2, orgData: null };
const drafts = {}; // what people have typed but not sent, by field id

try { state.lang = localStorage.getItem('impact-lang') || (navigator.language.startsWith('it') ? 'it' : 'en'); } catch { /* storage can be blocked */ }

// ---------- Talking to the server ----------

// The demo replaces window.impactServer with one that lives in the browser.
async function server(method, path, data) {
  const response = await fetch(path, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'other');
  return result;
}
const get = (path) => (window.impactServer || server)('GET', path);
const post = (path, data = {}) => (window.impactServer || server)('POST', path, data);

// ---------- Words, numbers and dates ----------

const w = () => WORDS[state.lang];
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const number = (n) => new Intl.NumberFormat(w().locale, { maximumFractionDigits: 1 }).format(n);
const hoursText = (n) => w().hours(n, number(n));
const toDate = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
const dayText = (day, year = false) => new Intl.DateTimeFormat(w().locale, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) }).format(toDate(day));
function friendlyDay(day) {
  const days = Math.round((toDate(state.today) - toDate(day)) / 864e5);
  return days === 0 ? w().today : days === 1 ? w().yesterday : dayText(day);
}

// ---------- Tiles ----------

const DIAMOND = 'M9 2 16 9 9 16 2 9Z';
const CORNERS = 'M0 0H8L0 8ZM18 0V8L10 0ZM18 18H10L18 10ZM0 18V10L8 18Z';
function tile(column, row, cause) {
  return `<g transform="translate(${column * 20} ${row * 20})" class="${cause ? `on ${cause}` : ''}"><rect width="18" height="18" class="t ${cause || ''}"/><path d="${(column + row) % 2 ? CORNERS : DIAMOND}" class="i"/></g>`;
}
const oneTile = (cause) => `<svg viewBox="0 0 18 18" aria-hidden="true">${tile(0, 0, cause)}</svg>`;

function mosaic(causes, label) {
  const { columns, rows } = MOSAIC;
  const tiles = Array.from({ length: columns * rows }, (_, i) => tile(i % columns, Math.floor(i / columns), causes[i]));
  return `<svg viewBox="0 0 ${columns * 20 - 2} ${rows * 20 - 2}" role="img" aria-label="${esc(label)}">${tiles.join('')}</svg>`;
}

// A row of tiles for one activity. Half an hour is half a tile.
function strip(hours, cause) {
  const width = hours * 20 - (hours % 1 ? 1 : 2);
  return `<div class="strip"><svg viewBox="0 0 ${width} 18" style="aspect-ratio:${width}/18" aria-hidden="true">${Array.from({ length: Math.ceil(hours) }, (_, i) => tile(i, 0, cause)).join('')}</svg></div>`;
}

// ---------- Views ----------

const field = (id, label, attributes = '', hint = '') =>
  `<label for="${id}"><span>${label}</span>${hint && `<span class="hint">${hint}</span>`}<input id="${id}" name="${id.split('-').pop()}" ${attributes}></label>`;

function welcome() {
  const t = w();
  const all = Array.from({ length: MOSAIC.columns * MOSAIC.rows }, (_, i) => CAUSES[Math.floor(Math.abs(i % 15 - 7) + Math.abs(Math.floor(i / 15) - 3.5)) % 4]);
  return `<section class="hero band"><div class="wrap"><div><h1>${t.welcomeTitle}</h1><p>${t.welcomeText}</p></div>${mosaic(all, '')}</div></section>
  <section class="band"><div class="wrap cols">
    <form data-send="login"><h2>${t.signIn}</h2>${field('in-email', t.email, 'type="email" autocomplete="email" required')}${field('in-password', t.password, 'type="password" autocomplete="current-password" required')}<button class="btn">${t.signIn}</button></form>
    <form data-send="signup"><h2>${t.signUp}</h2>${field('up-name', t.name, 'autocomplete="name" maxlength="80" required')}${field('up-email', t.email, 'type="email" autocomplete="email" required')}${field('up-password', t.password, 'type="password" autocomplete="new-password" minlength="10" required', t.passwordHint)}<button class="btn quiet">${t.signUp}</button></form>
  </div></section>`;
}

async function feed() {
  const t = w();
  const { days, activities } = await get('/api/feed');
  const confirmed = activities.filter((a) => a.status === 'confirmed');
  const total = confirmed.reduce((sum, a) => sum + a.hours, 0);

  // Oldest first, so new hours are always added at the end of the mosaic.
  const tiles = [];
  let sum = 0;
  for (const a of [...confirmed].reverse()) {
    sum += a.hours;
    while (tiles.length < Math.floor(sum)) tiles.push(a.cause);
  }
  const missing = MOSAIC.columns * MOSAIC.rows - tiles.length;
  const title = t.feedTitle(hoursText(total), days);
  const perCause = CAUSES.map((c) => [c, confirmed.filter((a) => a.cause === c).reduce((s, a) => s + a.hours, 0)]);

  const items = activities.map((a) => {
    const org = esc(a.org);
    return `<li><p>${a.mine ? t.youGave(hoursText(a.hours), org) : t.gave(esc(a.who), hoursText(a.hours), org)}</p>
      ${strip(a.hours, a.cause)}
      <h3>${esc(a.title)}</h3>
      <div class="foot"><span class="soft small">${friendlyDay(a.done_on)}, ${esc(a.area)}</span>
      ${a.status === 'waiting' ? `<span class="tag">${t.waiting}</span>`
        : a.mine ? `<span class="small soft">${t.thanksCount(a.thanks)}</span>`
          : `<button class="thanks" type="button" data-do="thank" data-id="${a.id}" aria-pressed="${Boolean(a.thanked)}" aria-label="${t.thanksLabel}, ${a.thanks}">Grazie${a.thanks ? ` ${a.thanks}` : ''}</button>`}</div></li>`;
  });
  return `<section class="hero band"><div class="wrap"><div><h1>${title}</h1><p>${missing > 0 ? t.feedLeft(missing) : t.feedDone}</p>
    <ul class="key">${perCause.map(([c, h]) => `<li>${oneTile(c)}${t[c]} ${number(h)}</li>`).join('')}</ul></div>${mosaic(tiles, title)}</div></section>
  <section class="band"><div class="wrap"><h2>${t.latest}</h2>${items.length ? `<ul class="feed">${items.join('')}</ul>` : `<p class="empty">${t.feedEmpty}</p>`}</div></section>`;
}

async function log() {
  const t = w();
  const { memberships } = await get('/api/profile');
  const active = memberships.filter((m) => m.status === 'active');
  if (!active.length) {
    return `<section class="band"><div class="wrap section"><h1>${t.logTitle}</h1><p>${t.logNone}</p><p><a class="btn" style="display:inline-block;text-decoration:none" href="#you">${t.findOne}</a></p></div></section>`;
  }
  return `<section class="band"><div class="wrap section"><h1>${t.logTitle}</h1><form data-send="log">
    <label for="log-org_id"><span>${t.where}</span><select id="log-org_id" name="org_id">${active.map((m) => `<option value="${m.org_id}">${esc(m.org)}</option>`).join('')}</select></label>
    ${field('log-title', t.what, 'maxlength="120" required')}
    <div class="two">${field('log-area', t.area, 'maxlength="60" required')}${field('log-done_on', t.when, `type="date" max="${state.today}" value="${state.today}" required`)}</div>
    <div class="field" role="group" aria-label="${t.howLong}"><span>${t.howLong}</span><div class="step"><button type="button" data-do="hours" data-by="-0.5" aria-label="${t.less}">−</button><output id="log-hours" aria-live="polite">${hoursText(state.hours)}</output><button type="button" data-do="hours" data-by="0.5" aria-label="${t.more}">+</button></div><div id="log-strip">${strip(state.hours, 'food')}</div></div>
    <button class="btn">${t.send}</button></form></div></section>`;
}

const coverTag = (cover) => `<span class="tag ${cover === 'no_policy' ? 'bad' : cover === 'ended' ? '' : 'ok'}">${w().cover[cover]}</span>`;

async function you() {
  const t = w();
  const p = await get('/api/profile');
  const top = Math.max(4, ...p.weeks.map((x) => x.hours));
  const d = p.details;
  return `<section class="band"><div class="wrap stats">
      <div><p class="soft">${esc(d.name)}</p><h1>${t.confirmedHours(hoursText(p.total))}</h1><p style="margin-top:10px">${t.streak(p.streak)}</p></div>
      <div><h3 style="margin-bottom:10px">${t.lastWeeks}</h3><ol class="weeks">${p.weeks.map((x) => `<li class="${x.hours ? '' : 'none'}"><b>${number(x.hours)}</b><i style="height:${Math.round(x.hours / top * 96)}px"></i><span>${dayText(x.start).replace(' ', '<br>')}</span></li>`).join('')}</ol></div>
    </div></section>
  <section class="band" style="padding-top:8px"><div class="wrap cols">
    <div><div class="section"><h2>${t.yourOrgs}</h2>${p.memberships.length ? `<ul class="rows">${p.memberships.map((m) => `<li><div><h3>${esc(m.org)}</h3>${m.start ? `<p class="soft small">${t.start}: ${dayText(m.start, true)}</p>` : ''}</div>${m.cover ? coverTag(m.cover) : `<span class="tag">${t.joined}</span>`}</li>`).join('')}</ul>` : `<p class="empty">${t.noOrgs}</p>`}</div>
    ${p.organisations.length ? `<div class="section"><h2>${t.others}</h2><ul class="rows">${p.organisations.map((o) => `<li><div><h3>${esc(o.name)}</h3><p class="soft small">${esc(o.about)}${o.about ? '. ' : ''}${esc(o.area)}</p></div><button class="btn quiet" type="button" data-do="join" data-id="${o.id}">${t.join}</button></li>`).join('')}</ul></div>` : ''}</div>
    <div class="section"><h2>${t.details}</h2><p class="soft">${t.detailsWhy}</p><form data-send="details">
      ${field('me-tax_code', t.taxCode, `maxlength="16" autocapitalize="characters" autocomplete="off" value="${esc(d.tax_code)}"`)}
      <p class="soft">${t.orBirth}</p>
      <div class="two">${field('me-birth_date', t.birthDate, `type="date" max="${state.today}" value="${esc(d.birth_date)}"`)}${field('me-birth_place', t.birthPlace, `maxlength="80" value="${esc(d.birth_place)}"`)}</div>
      ${field('me-residence', t.residence, `maxlength="160" autocomplete="street-address" value="${esc(d.residence)}" required`)}
      <button class="btn">${t.save}</button></form>
      <p><button class="btn quiet" type="button" data-do="logout">${t.signOut}</button></p></div>
  </div></section>`;
}

function newOrganisation() {
  const t = w();
  return `<section class="band"><div class="wrap section"><h1>${t.newOrg}</h1><p>${t.newOrgText}</p><form data-send="organisation">
    ${field('org-name', t.orgName, 'maxlength="80" required')}${field('org-area', t.area, 'maxlength="60" required')}
    <label for="org-cause"><span>${t.cause}</span><select id="org-cause" name="cause">${CAUSES.map((c) => `<option value="${c}">${t[c]}</option>`).join('')}</select></label>
    ${field('org-about', t.about, 'maxlength="160"')}<button class="btn">${t.create}</button></form></div></section>`;
}

const identity = (r) => r.tax_code || `${dayText(r.birth_date, true)}, ${r.birth_place}`;

async function organisation() {
  if (!state.org) return newOrganisation();
  const t = w();
  const o = state.orgData = await get('/api/org');
  const untold = o.register.filter((r) => !r.insurer_told);
  const todo = [];
  const add = (text, detail, buttons = '') => todo.push(`<li><div><p>${text}</p><p class="soft small">${detail}</p></div><div class="acts">${buttons}</div></li>`);
  const button = (label, act, id, value, quiet) => `<button class="btn ${quiet ? 'quiet' : ''}" type="button" data-do="${act}" data-id="${id}" data-value="${value}">${label}</button>`;

  if (o.policy_in_force && o.policy_days_left <= o.policy_warning_days) add(t.renew(o.policy_days_left), t.renewWhy, `<a class="btn quiet" style="text-decoration:none" href="#organisation" data-do="to-policy">${t.addPolicy}</a>`);
  if (untold.length) add(t.tellInsurer(untold.length), untold.map((r) => esc(r.name)).join(', '), button(t.copyList, 'copy-untold', 0, '', true) + button(t.told, 'told', 0, ''));
  for (const r of o.requests) add(t.wantsToJoin(esc(r.name)), t.since(dayText(r.requested_on)), button(t.decline, 'request', r.id, 'no', true) + button(t.accept, 'request', r.id, 'yes'));
  for (const h of o.waiting) add(t.didHours(esc(h.name), hoursText(h.hours)), `${esc(h.title)}, ${friendlyDay(h.done_on)}${h.covered ? '' : ` <span class="tag bad">${t.uncoveredDay}</span>`}`, button(t.decline, 'hours-answer', h.id, 'no', true) + button(t.confirm, 'hours-answer', h.id, 'yes'));
  for (const h of o.uncovered) add(t.uncoveredPast(esc(h.name), hoursText(h.hours), dayText(h.done_on)), t.uncoveredWhy);

  const active = o.register.filter((r) => !r.end);
  const cell = (label, html, name = '') => `<td data-l="${label}" class="${name}">${html}</td>`;
  return `<section class="policy band ${o.policy_in_force ? '' : 'off'}"><div class="wrap"><p style="margin:0 0 6px">${esc(o.org.name)}</p>
      <h1>${o.policy_in_force ? t.policyUntil(dayText(o.policy.ends_on, true)) : t.policyNone}</h1>
      <p>${o.policy_in_force ? `${esc(t.policyLine(o.policy.insurer, o.policy.number))}. ${t.policyLeft(o.policy_days_left)}.` : t.policyMissing}</p></div></section>
  <section class="band"><div class="wrap">
    <div class="section"><h2>${t.todo}</h2>${todo.length ? `<ul class="rows todo">${todo.join('')}</ul>` : `<p class="empty">${t.todoNone}</p>`}</div>
    <div class="section"><h2>${t.register}</h2><p class="soft">${t.registerInfo(active.length)}</p>
      <table><thead><tr>${[t.no, t.name, t.born, t.residence, t.start, t.end, t.status, t.insurer, ''].map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>
      ${o.register.map((r) => `<tr class="${r.end ? 'ended' : ''}">${cell(t.no, r.number, 'num')}${cell(t.name, `<b>${esc(r.name)}</b>`, 'who')}${cell(t.born, esc(identity(r)))}${cell(t.residence, esc(r.residence))}${cell(t.start, dayText(r.start, true))}${cell(t.end, r.end ? dayText(r.end, true) : '')}${cell(t.status, coverTag(r.cover), 'cover')}${cell(t.insurer, r.insurer_told ? t.toldYes : `<span class="tag bad">${t.toldNo}</span>`)}${cell('', r.end ? '' : `<button class="btn quiet" type="button" data-do="end" data-id="${r.membership_id}">${t.remove}</button>`, 'act')}</tr>`).join('')}
      </tbody></table>
      <div class="acts"><button class="btn quiet" type="button" data-do="check">${t.check}</button><button class="btn quiet" type="button" data-do="copy-register">${t.copyRegister}</button>${window.impactServer ? '' : `<a class="btn quiet" style="text-decoration:none" href="/api/org/register.csv" download>${t.download}</a>`}</div>
      <p class="soft small">${t.notLegal}</p></div>
    <div class="section" id="policy-form"><h2>${t.addPolicy}</h2><form data-send="policy">${field('pol-insurer', t.insurerName, 'maxlength="80" required')}${field('pol-number', t.policyNumber, 'maxlength="60" required')}<div class="two">${field('pol-starts_on', t.from, 'type="date" required')}${field('pol-ends_on', t.until, 'type="date" required')}</div><button class="btn">${t.save}</button></form></div>
  </div></section>`;
}

// ---------- Drawing the page ----------

const views = { feed, log, you, organisation };
const currentView = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'feed');
let drawing = 0;

async function draw({ top = false } = {}) {
  const turn = ++drawing;
  const t = w();
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lang === state.lang));
  try {
    const me = await get('/api/me');
    Object.assign(state, { me: me.person, org: me.org, today: me.today });
    const view = currentView();
    const html = state.me ? await views[view]() : welcome();
    if (turn !== drawing) return; // a newer draw has started
    $('#nav').hidden = !state.me;
    $('#nav').innerHTML = VIEWS.map((v) => `<a href="#${v}" ${v === view ? 'aria-current="page"' : ''}>${t[v]}</a>`).join('');
    $('#main').innerHTML = html + (window.impactFooter ? `<footer class="band"><div class="wrap">${window.impactFooter[state.lang]}</div></footer>` : '');
    for (const [id, value] of Object.entries(drafts)) { const el = document.getElementById(id); if (el) el.value = value; }
    if (top) scrollTo(0, 0);
  } catch (error) { say(t.errors[error.message] || t.errors.other); }
}

let toastTimer;
function say(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4000);
}

async function attempt(work, message) {
  try {
    await work();
    if (message) say(message);
    await draw();
  } catch (error) { say(w().errors[error.message] || w().errors.other); }
}

// ---------- Buttons and forms ----------

const csvText = (list) => [['number', 'name', 'identity', 'residence', 'start', 'end'], ...list.map((r) => [r.number, r.name, identity(r), r.residence, r.start, r.end || ''])]
  .map((line) => line.map((v) => { const s = String(v); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; }).join(',')).join('\n');

async function copy(text) {
  try { await navigator.clipboard.writeText(text); say(w().copied); } catch { say(w().copyFailed); }
}

const actions = {
  thank: ({ id }) => attempt(() => post(`/api/activities/${id}/thanks`)),
  join: ({ id }) => attempt(() => post(`/api/organisations/${id}/join`), w().asked),
  logout: () => attempt(async () => { await post('/api/logout'); for (const id in drafts) delete drafts[id]; }),
  hours: ({ by }) => {
    state.hours = Math.min(12, Math.max(0.5, state.hours + Number(by)));
    $('#log-hours').textContent = hoursText(state.hours);
    $('#log-strip').innerHTML = strip(state.hours, 'food');
  },
  request: ({ id, value }) => attempt(() => post(`/api/org/requests/${id}`, { accept: value === 'yes' }), value === 'yes' ? w().accepted : w().declined),
  'hours-answer': ({ id, value }) => attempt(() => post(`/api/org/activities/${id}`, { confirm: value === 'yes' }), value === 'yes' ? w().confirmed : w().declined),
  told: () => attempt(() => post('/api/org/insurer-told'), w().toldDone),
  end: ({ id, sure }, button) => {
    if (sure) return attempt(() => post(`/api/org/volunteers/${id}/end`), w().removed);
    button.dataset.sure = 'yes'; // the second press does it
    button.textContent = w().removeSure;
  },
  check: async () => {
    try {
      const result = await get('/api/org/check');
      say(result.broken_at ? w().checkBad(result.broken_at) : w().checkOk(result.entries));
    } catch { say(w().errors.other); }
  },
  'copy-untold': () => copy(csvText(state.orgData.register.filter((r) => !r.insurer_told))),
  'copy-register': () => copy(csvText(state.orgData.register)),
  'to-policy': () => { $('#policy-form').scrollIntoView(); $('#pol-insurer').focus({ preventScroll: true }); },
};

const forms = {
  login: (data) => post('/api/login', data),
  signup: (data) => post('/api/signup', data),
  log: async (data) => { await post('/api/activities', { ...data, org_id: Number(data.org_id), hours: state.hours }); location.hash = 'feed'; },
  details: (data) => post('/api/details', data),
  organisation: (data) => post('/api/organisations', data),
  policy: (data) => post('/api/org/policy', data),
};
const formMessages = { log: 'logged', details: 'saved', organisation: 'created', policy: 'saved' };

document.addEventListener('click', (event) => {
  const lang = event.target.closest('[data-lang]');
  if (lang) {
    state.lang = lang.dataset.lang;
    try { localStorage.setItem('impact-lang', state.lang); } catch { /* storage can be blocked */ }
    draw();
    return;
  }
  const button = event.target.closest('[data-do]');
  if (!button) return;
  if (button.tagName === 'A') event.preventDefault();
  actions[button.dataset.do](button.dataset, button);
});

document.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const name = form.dataset.send;
  const data = Object.fromEntries(new FormData(form));
  attempt(async () => {
    await forms[name](data);
    for (const el of form.elements) delete drafts[el.id];
  }, w()[formMessages[name]]);
});

document.addEventListener('input', (event) => {
  const el = event.target;
  if (el.id && el.type !== 'password') drafts[el.id] = el.value;
});

addEventListener('hashchange', () => draw({ top: true }));
if (!window.impactWaits) draw();
