// Puts everything together: which screen to show, and what each button and form does.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const wanted = () => (VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'home');
const forget = (prefix) => { for (const id in drafts) if (id.startsWith(prefix)) delete drafts[id]; };
let turn = 0;

async function loadMe() {
  const me = await get('/api/me');
  Object.assign(state, { me: me.person, org: me.org, tasks: me.tasks, today: me.today });
}

// draw() asks the server and paints. paint() only repaints what is already here.
async function draw() {
  const mine = ++turn;
  const view = wanted();
  const entering = view !== state.view;
  const bones = entering && state.me ? setTimeout(() => { if (mine === turn) $('#main').innerHTML = skeleton; }, 150) : 0;
  try {
    if (!state.me) await loadMe();
    if (state.me) {
      const [data] = await Promise.all([VIEWS[view].load(), loadMe()]);
      if (mine !== turn) return;
      state.data = data;
    }
    if (mine !== turn) return;
    state.view = state.me ? view : '';
    if (entering && document.startViewTransition && !calm.matches && !document.hidden) {
      const fade = document.startViewTransition(() => paint(true));
      for (const step of [fade.ready, fade.finished]) step.catch(() => {}); // a newer screen may cut the fade short
    } else paint(entering);
  } catch (error) {
    if (error.message === 'sign_in_first') { state.me = null; state.view = ''; paint(true); } else say(problem(error));
  } finally { clearTimeout(bones); }
}

function paint(entering = false) {
  document.documentElement.lang = state.lang;
  document.body.dataset.view = state.view || 'welcome';
  // The phone's status bar takes the colour of whatever is at the top of the screen.
  $('meta[name=theme-color]').content = !state.me || state.view === 'home' ? '#1424a0' : getComputedStyle(document.body).backgroundColor;
  $('#nav').hidden = !state.me;
  $('#nav').innerHTML = state.me ? navigation() : '';
  const footer = window.impactFooter ? `<footer>${window.impactFooter[state.lang]}</footer>` : '';
  $('#main').innerHTML = (state.me ? VIEWS[state.view].draw(state.data) : site()) + footer;
  $('#main').classList.toggle('enter', entering);
  restore();
  if (entering) { scrollTo(0, 0); $('#main').focus({ preventScroll: true }); }
}

// The last place in the menu depends on the person: their organisation if they run one, their profile if not.
function navigation() {
  const link = (view, name, label, count = 0) => `<a href="#${view}" ${state.view === view ? 'aria-current="page"' : ''}>${icon(name, 22)}<span>${label}</span>${count ? `<b aria-label="${t('tasksTitle', count)}">${count}</b>` : ''}</a>`;
  return `<a class="brand" href="#home">${mark}<span>Impact</span></a>${link('home', 'house', t('home'))}${link('explore', 'compass', t('explore'))}
    <button type="button" class="add" data-do="log">${icon('plus', 24)}<span>${t('log')}</span></button>
    ${link('insights', 'chart-no-axes-column', t('insights'))}${state.org ? link('organisation', 'building-2', t('organisation'), state.tasks) : link('profile', 'user', t('youName'))}`;
}

const restore = () => Object.entries(drafts).forEach(([id, value]) => { const el = document.getElementById(id); if (el) el.value = value; });

function openSheet(html) {
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="panel">${html}</div>`;
  sheet.setAttribute('aria-label', sheet.querySelector('h2')?.textContent || '');
  restore();
  if (!sheet.open) sheet.showModal();
}
const closeSheet = () => $('#sheet').open && $('#sheet').close();

let toastTimer;
function say(message) {
  // An open sheet covers the page, so the message has to go inside it.
  ($('#sheet').open ? $('#sheet') : document.body).append($('#toast'));
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4500);
}

async function attempt(work, message) {
  try {
    await work();
    await draw();
    if (message) say(message);
  } catch (error) { say(problem(error)); }
}

async function copy(list) {
  const lines = [['number', 'name', 'tax_code', 'birth_date', 'birth_place', 'residence', 'start', 'end'], ...list.map((r) => [r.number, r.name, r.tax_code, r.birth_date, r.birth_place, r.residence, r.start, r.end])];
  const safe = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; };
  try { await navigator.clipboard.writeText(lines.map((l) => l.map(safe).join(',')).join('\n')); say(t('copied')); } catch { say(t('copyFailed')); }
}

// ---------- Logging hours ----------

const LIKELY = { food: 'meals', green: 'plants', learning: 'children', care: 'visits' };

async function openLog(shift = null) {
  try {
    const places = (await get('/api/profile')).memberships.filter((m) => m.status === 'active');
    if (!places.length) { say(t('logNone')); location.hash = 'explore'; return; }
    if (state.log?.shift_id !== (shift?.id ?? null)) forget('log-');
    const place = places.find((m) => m.org_id === shift?.org_id) || places[0];
    state.log = { places, org_id: place.org_id, shift_id: shift?.id ?? null, hours: shift ? shiftHours(shift) : 2, done_on: shift?.day || state.today,
      title: shift?.title || '', area: shift?.area || place.area, result_kind: LIKELY[place.cause] };
    openSheet(logSheet());
  } catch (error) { say(problem(error)); }
}

async function sendLog(form) {
  const l = state.log;
  await post('/api/activities', { org_id: l.org_id, shift_id: l.shift_id, hours: l.hours, done_on: l.done_on, title: form.title, area: form.area,
    ...(form.result ? { result: Number(form.result), result_kind: form.result_kind } : {}) });
  forget('log-');
  state.log = null;
  openSheet(doneSheet(await get('/api/home')));
  draw();
}

// ---------- Buttons ----------

const byId = (list, id) => list.find((x) => (x.id ?? x.membership_id) === Number(id));
let goalTimer;

const actions = {
  show: ({ key, value }) => {
    state.show[key] = key === 'week' ? Number(value) : value;
    if (key === 'account') { openSheet(accountSheet()); return; }
    if (key === 'insights') { state.show.week = 11; draw(); } else paint();
  },
  language: ({ value }) => {
    state.lang = value;
    try { localStorage.setItem('impact-lang', value); } catch { /* storage can be blocked */ }
    paint();
  },
  close: closeSheet,
  account: ({ value }) => { state.show.account = value; openSheet(accountSheet()); },
  demo: () => attempt(async () => { await post('/api/login', { email: 'sara@example.org', password: 'demo' }); }),
  legal: ({ value }) => openSheet(legalSheet(value)),
  jump: ({ to }) => document.getElementById(to).scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' }),
  visit: ({ id }) => { const s = state.view === 'home' ? state.data.next_shift : byId(state.data.shifts, id); openSheet(visitSheet(s, state.view === 'home' || s.booked)); },
  'calendar-file': ({ id }) => {
    const s = state.view === 'home' ? state.data.next_shift : byId(state.data.shifts, id);
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([calendarFile(s)], { type: 'text/calendar' })), download: 'impact.ics' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
  'close-link': () => { closeSheet(); location.hash = 'profile'; },
  logout: () => attempt(async () => { await post('/api/logout'); forget(''); Object.assign(state, { me: null, org: null, view: '', data: null }); location.hash = ''; }),

  log: () => openLog(),
  'log-shift': ({ id }) => openLog(byId(state.data.to_log, id)),
  hours: ({ by }) => { state.log.hours = Math.min(12, Math.max(0.5, state.log.hours + Number(by))); $('#log-ring').innerHTML = logRing(); },
  'log-org': ({ id }) => {
    const place = state.log.places.find((m) => m.org_id === Number(id));
    Object.assign(state.log, { org_id: place.org_id, area: place.area, result_kind: LIKELY[place.cause] });
    forget('log-area'); forget('log-result_kind');
    openSheet(logSheet());
  },
  'log-day': ({ value }) => { state.log.done_on = value; forget('log-other'); openSheet(logSheet()); },

  // The heart fills at once. If the server says no, it goes back.
  thank: async ({ id }, el) => {
    const item = byId(state.data.feed, id);
    const flip = () => { item.thanked = !item.thanked; item.thanks += item.thanked ? 1 : -1; el.setAttribute('aria-pressed', item.thanked); el.querySelector('b').textContent = item.thanks || ''; };
    flip();
    try { await post(`/api/activities/${id}/thanks`, { thanks: item.thanked }); } catch (error) { flip(); say(problem(error)); }
  },
  book: async ({ id }) => {
    const shift = byId(state.data.shifts, id);
    const flip = () => { shift.booked = !shift.booked; shift.taken += shift.booked ? 1 : -1; if (state.view === 'explore') $('#explore-list').innerHTML = explore.list(state.data); if ($('#sheet').open) openSheet(visitSheet(shift, shift.booked)); };
    flip();
    try { await post(`/api/shifts/${id}/book`, { book: shift.booked }); say(t(shift.booked ? 'bookedText' : 'cancelledText')); } catch (error) { flip(); say(problem(error)); }
  },
  organisation: ({ id }) => openSheet(organisationSheet(byId(state.data.organisations, id), state.data.ready)),
  join: ({ id }) => attempt(async () => { await post(`/api/organisations/${id}/join`); closeSheet(); }, t('askedText')),

  goal: ({ by }) => {
    state.data.goal = Math.min(40, Math.max(0.5, state.data.goal + Number(by)));
    paint();
    clearTimeout(goalTimer);
    const { goal } = state.data;
    goalTimer = setTimeout(() => post('/api/goal', { goal }).catch((error) => say(problem(error))), 400);
  },

  request: ({ id, value }) => attempt(() => post(`/api/org/requests/${id}`, { accept: value === 'yes' }), t(value === 'yes' ? 'acceptedText' : 'declinedText')),
  'hours-answer': ({ id, value }) => attempt(() => post(`/api/org/activities/${id}`, { confirm: value === 'yes' }), t(value === 'yes' ? 'confirmedText' : 'declinedText')),
  told: () => attempt(() => post('/api/org/insurer-told'), t('toldText')),
  policy: () => openSheet(policySheet(state.data.policy && { ...state.data.policy, ends_on: state.data.policy_ends })),
  'new-shift': () => openSheet(shiftSheet(state.data.org)),
  'cancel-shift': ({ id }) => { const s = byId(state.data.shifts, id); openSheet(`${sheetHead(t('cancelShiftTitle'))}<p>${esc(s.title)}, ${dayInText(s.day)}</p><p class="quiet">${t('cancelShiftText', s.taken)}</p>${button(t('cancelShift'), 'cancel-yes', { kind: 'danger', data: { id } })}`); },
  'cancel-yes': ({ id }) => attempt(async () => { await post(`/api/org/shifts/${id}/cancel`); closeSheet(); }, t('shiftCancelled')),
  volunteer: ({ id }) => openSheet(volunteerSheet(byId(state.data.register, id))),
  end: ({ id }) => attempt(async () => { await post(`/api/org/volunteers/${id}/end`); closeSheet(); }, t('endedText')),
  check: async () => {
    try { const r = await get('/api/org/check'); say(r.broken_at ? t('checkBad', r.broken_at) : t('checkOk', r.entries)); } catch (error) { say(problem(error)); }
  },
  'copy-untold': () => copy(state.data.register.filter((r) => !r.insurer_told)),
  'copy-register': () => copy(state.data.register),
};

// ---------- Forms ----------

const inSheet = async (work) => { await work; closeSheet(); };
const forms = {
  login: (x) => inSheet(post('/api/login', x)),
  signup: (x) => inSheet(post('/api/signup', x)),
  details: (x) => post('/api/details', x),
  organisation: (x) => post('/api/organisations', x),
  policy: (x) => inSheet(post('/api/org/policy', x)),
  shift: (x) => inSheet(post('/api/org/shifts', { ...x, places: Number(x.places), weeks: Number(x.weeks) })),
};
const formDone = { details: 'saved', organisation: 'createdText', policy: 'policySaved', shift: 'shiftCreated' };

document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const name = form.dataset.send;
  const values = Object.fromEntries(new FormData(form));
  const send = form.querySelector('.btn:last-child');
  send.disabled = true; // no double sending
  if (name === 'log') { try { await sendLog(values); } catch (error) { say(problem(error)); } } else {
    const ids = [...form.elements].map((el) => el.id).filter(Boolean);
    await attempt(async () => { await forms[name](values); ids.forEach((id) => delete drafts[id]); if (['login', 'signup'].includes(name)) state.me = null; }, formDone[name] && t(formDone[name]));
  }
  send.disabled = false;
});

document.addEventListener('click', (event) => {
  if (event.target === $('#sheet')) { closeSheet(); return; } // pressing outside the panel
  const el = event.target.closest('[data-do]');
  if (!el) return;
  if (el.tagName === 'A') event.preventDefault();
  actions[el.dataset.do](el.dataset, el);
});

document.addEventListener('input', ({ target: el }) => {
  if (el.dataset.filter) {
    state.show[el.dataset.filter] = el.value;
    if (el.dataset.filter === 'search') $('#explore-list').innerHTML = explore.list(state.data); else $('#register-list').innerHTML = organisation.people(state.data);
  } else if (el.id && el.type !== 'password') drafts[el.id] = el.value;
});
document.addEventListener('change', ({ target: el }) => { if (el.id === 'log-other' && el.value) { state.log.done_on = el.value; openSheet(logSheet()); } });
$('#sheet').addEventListener('close', () => document.body.append($('#toast')));
addEventListener('hashchange', () => { closeSheet(); state.show.week = 11; draw(); });
if (!window.impactWaits) draw();
