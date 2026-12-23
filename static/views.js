// The screens. Each one has load() to fetch its data and draw(data) to return HTML text.
const pageTitle = (title, sub = '', side = '') => `<header class="head"><div><h1>${title}</h1>${sub && `<p>${sub}</p>`}</div>${side || `<a class="me" href="#profile" aria-label="${t('profile')}">${avatar(state.me.name)}</a>`}</header>`;

// ---------- Home ----------

function feedCard(a) {
  const stats = [[t('time'), `${number(a.hours)}<small> h</small>`]];
  if (a.result) stats.push([t('results')[a.result_kind], number(a.result)]);
  const foot = a.status === 'waiting' ? `<span class="chip wait">${icon('clock', 15)}${t('waiting')}</span>`
    : a.mine ? `<span class="quiet">${t('thanksCount', a.thanks)}</span>`
      : `<button type="button" class="thanks" data-do="thank" data-id="${a.id}" aria-pressed="${a.thanked}" aria-label="${t('thanksLabel', esc(a.who))}">${icon('hand-heart')}<span>Grazie</span><b>${a.thanks || ''}</b></button>`;
  return `<li class="card post"><div class="who">${avatar(a.mine ? state.me.name : a.who, a.cause)}<div><strong>${a.mine ? t('youName') : esc(a.who)}</strong><span>${esc(a.org)}</span></div><time datetime="${a.done_on}">${friendlyDay(a.done_on)}</time></div>
    <div><h3>${esc(a.title)}</h3><p class="quiet">${esc(a.area)}</p></div><div class="foot"><dl>${stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${foot}</div></li>`;
}

const home = {
  load: () => get('/api/home'),
  draw(d) {
    const left = Math.max(0, d.goal - d.week_hours);
    const next = [];
    if (d.to_log.length) {
      const s = d.to_log[0];
      next.push(`<section class="card next"><p class="quiet">${t('howWasIt')}</p><h2>${esc(s.title)}</h2><p class="quiet">${esc(s.org)}, ${dayInText(s.day)} ${s.starts}–${s.ends}</p>${button(t('logThis', hoursText(shiftHours(s))), 'log-shift', { data: { id: s.id }, before: 'check' })}</section>`);
    }
    if (d.next_shift) {
      const s = d.next_shift;
      next.push(`<section class="card line">${dateBlock(s.day)}<div><p class="quiet">${t('nextShift')}</p><strong>${esc(s.title)}</strong><p class="quiet">${friendlyDay(s.day)}, ${s.starts}–${s.ends}</p></div></section>`);
    } else if (!d.to_log.length) {
      next.push(`<section class="card next"><h2>${t('noShift')}</h2><p class="quiet">${t('noShiftText')}</p><a class="btn" href="#explore">${icon('compass', 18)}<span>${t('findShift')}</span></a></section>`);
    }
    if (state.org && state.tasks) next.push(`<a class="card line" href="#organisation">${tile('bell')}<div><strong>${t('tasksTitle', state.tasks)}</strong><p class="quiet">${esc(state.org.name)}</p></div>${icon('chevron-right')}</a>`);
    const feed = d.feed.filter((a) => state.show.feed === 'all' || a.close || a.mine);
    return `<div class="home"><section class="hero"><div class="hero-top"><a class="me" href="#profile" aria-label="${t('profile')}">${avatar(state.me.name)}</a><strong>${t('hello', esc(state.me.name.split(' ')[0]))}</strong></div>
        ${ring(d.week_hours, d.goal, `<span>${t('thisWeek')}</span><strong>${number(d.week_hours)}</strong><span>${t('ofGoal', number(d.goal))}</span>`, 'big')}
        <p class="hero-note">${left ? t('goalLeft', hoursText(left)) : t('goalDone')}</p>
        ${d.streak ? `<p class="streak">${icon('flame', 17)}${t('streak', d.streak)}</p>` : ''}</section>
      <div class="todo">${next.join('')}</div>
      <section class="feed"><div class="row"><h2>${t('activity')}</h2>${segment('feed', [['all', t('everyone')], ['close', t('yours')]])}</div>
        ${feed.length ? `<ul>${feed.map(feedCard).join('')}</ul>` : empty('hand-heart', t('feedEmpty'))}</section></div>`;
  },
};

// ---------- Explore ----------

function shiftCard(s) {
  const free = s.places - s.taken;
  let action;
  if (s.booked) action = button(t('booked'), 'book', { kind: 'done', data: { id: s.id }, before: 'check', label2: t('cancelBooking', esc(s.title)) });
  else if (!s.member) action = button(t('joinFirst'), 'organisation', { kind: 'second', data: { id: s.org_id } });
  else if (!s.insured) action = `<span class="chip bad">${icon('shield-alert', 15)}${t('noCoverThen')}</span>`;
  else if (free <= 0) action = '';
  else action = button(t('book'), 'book', { data: { id: s.id }, label2: t('bookLabel', esc(s.title)) });
  return `<li class="card line shift">${dateBlock(s.day)}<div><strong>${esc(s.title)}</strong><p class="quiet">${esc(s.org)}, ${esc(s.area)}</p><p class="quiet">${friendlyDay(s.day)}, ${s.starts}–${s.ends}</p></div><div class="end"><span class="places ${free <= 2 ? 'few' : ''}">${free > 0 ? t('placesLeft', free) : t('full')}</span>${action}</div></li>`;
}

const explore = {
  load: () => get('/api/explore'),
  draw: (d) => `<div class="page">${pageTitle(t('exploreTitle'), t('exploreText'))}
    <label class="search">${icon('search')}<span class="hide">${t('search')}</span><input id="explore-search" type="search" placeholder="${t('searchPlaces')}" value="${esc(state.show.search)}" data-filter="search"></label>
    <div class="chips" role="group" aria-label="${t('cause')}">${['', ...CAUSES].map((c) => `<button type="button" data-do="show" data-key="cause" data-value="${c}" aria-pressed="${state.show.cause === c}">${c ? icon(CAUSE_ICON[c], 17) : ''}${c ? t('causes')[c] : t('all')}</button>`).join('')}</div>
    <div id="explore-list">${explore.list(d)}</div></div>`,
  list(d) {
    const words = state.show.search.trim().toLowerCase();
    const fits = (x) => (!state.show.cause || x.cause === state.show.cause) && (!words || `${x.title || ''} ${x.org || ''} ${x.name || ''} ${x.area} ${x.about || ''}`.toLowerCase().includes(words));
    const shifts = d.shifts.filter(fits);
    const organisations = d.organisations.filter(fits);
    if (!shifts.length && !organisations.length) return empty('search', t('nothingFound'));
    return `${shifts.length ? `<section><h2>${t('shifts')}</h2><ul class="list">${shifts.map(shiftCard).join('')}</ul></section>` : ''}
      ${organisations.length ? `<section><h2>${t('organisations')}</h2><ul class="list">${organisations.map((o) => `<li><button type="button" class="card line" data-do="organisation" data-id="${o.id}">${tile(CAUSE_ICON[o.cause])}<div><strong>${esc(o.name)}</strong><p class="quiet">${esc(o.about || o.area)}</p></div>${o.status ? `<span class="chip ${o.status === 'active' ? 'good' : 'wait'}">${t(o.status === 'active' ? 'member' : 'asked')}</span>` : icon('chevron-right')}</button></li>`).join('')}</ul></section>` : ''}`;
  },
};

// ---------- Insights ----------

const change = (now, before) => {
  if (!before) return '';
  const diff = Math.round((now - before) / before * 100);
  if (!diff) return '';
  return `<span class="chip ${diff > 0 ? 'good' : ''}">${icon(diff > 0 ? 'arrow-up-right' : 'arrow-down-right', 15)}${diff > 0 ? '+' : ''}${diff}%</span>`;
};
const kpi = (label, value, note, extra = '') => `<div class="card kpi"><h3>${label}</h3><p><strong>${value}</strong>${extra}</p><p class="quiet">${note}</p></div>`;

const insights = {
  load: async () => (state.org && state.show.insights === 'org' ? { org: await get('/api/org/insights') } : { mine: await get('/api/insights') }),
  draw(d) {
    const pick = state.org ? segment('insights', [['you', t('youName')], ['org', esc(state.org.name)]]) : '';
    return `<div class="page">${pageTitle(t('insights'))}${pick}${d.org ? insights.organisation(d.org) : insights.personal(d.mine)}</div>`;
  },
  personal(d) {
    if (!d.totals.activities) return empty('chart-no-axes-column', t('insightsEmpty'), `<a class="btn" href="#explore"><span>${t('findShift')}</span></a>`);
    const causeTotal = d.causes.reduce((s, c) => s + c.hours, 0);
    const perWeekday = d.calendar.reduce((all, x) => { const k = toDate(x.day).getDay(); all[k] = (all[k] || 0) + 1; return all; }, {});
    const favourite = Object.entries(perWeekday).sort((a, b) => b[1] - a[1])[0];
    const favouriteDay = favourite && d.calendar.find((x) => toDate(x.day).getDay() === Number(favourite[0])).day;
    return `<div class="grid">
      <section class="card wide"><h2>${t('perWeek')}</h2>${weekBars(d.weeks, { goal: d.goal, detail: (w) => weekRange(w.start) })}</section>
      <section class="card total"><h2>${t('allTime')}</h2><p><strong>${number(d.totals.hours)}</strong> ${t('hoursWord')}</p><ul><li><span>${t('activities')}</span><b>${d.totals.activities}</b></li><li><span>${t('thanksReceived')}</span><b>${d.totals.thanks}</b></li><li><span>${t('perActiveWeek')}</span><b>${number(d.totals.hours / d.totals.weeks)} h</b></li></ul></section>
      ${d.results.length ? `<section class="card full"><h2>${t('whatItBecame')}</h2>${results(d.results)}</section>` : ''}
      <section class="card wide"><h2>${t('halfYear')}</h2>${calendar(d.calendar_from, d.calendar)}<p class="quiet">${favouriteDay ? t('favouriteDay', d.calendar.length, format(favouriteDay, { weekday: 'long' })) : ''}</p></section>
      <section class="card"><h2>${t('byCause')}</h2><div class="split" aria-hidden="true">${d.causes.map((c) => `<i class="${c.cause}" style="flex:${c.hours}"></i>`).join('')}</div><ul class="legend">${d.causes.map((c) => `<li><i class="${c.cause}"></i><span>${t('causes')[c.cause]}</span><b>${percent(c.hours, causeTotal)}%</b></li>`).join('')}</ul></section></div>`;
  },
  organisation(d) {
    const best = Math.max(1, ...d.top.map((p) => p.hours));
    const filled = percent(d.places.taken, d.places.places);
    return `<div class="kpis">
        ${kpi(t('kpiHours'), number(d.hours_now), t('kpiBefore', number(d.hours_before)), change(d.hours_now, d.hours_before))}
        ${kpi(t('kpiPeople'), d.people_now, t('kpiBefore', d.people_before), change(d.people_now, d.people_before))}
        ${kpi(t('kpiReturned'), `${percent(d.returned, d.people_before)}%`, t('kpiReturnedNote', d.returned, d.people_before))}
        ${kpi(t('kpiInsured'), `${number(d.recent_hours ? d.insured_hours / d.recent_hours * 100 : 0)}%`, t('kpiInsuredNote', number(d.recent_hours - d.insured_hours)))}</div>
      <div class="grid"><section class="card wide"><h2>${t('perWeek')}</h2>${weekBars(d.weeks, { detail: (w) => `${t('byPeople', w.people)}, ${weekRange(w.start)}` })}</section>
      <section class="card"><h2>${t('placesFilled')}</h2><p class="figure"><strong>${filled}%</strong></p><div class="meter"><i style="width:${filled}%"></i></div><p class="quiet">${t('placesNote', d.places.taken, d.places.places)}</p></section>
      <section class="card wide"><h2>${t('topPeople')}</h2><ul class="ranking">${d.top.map((p) => `<li>${avatar(p.name)}<div><span><strong>${esc(p.name)}</strong><b>${number(p.hours)} h</b></span><div class="meter"><i style="width:${p.hours / best * 100}%"></i></div></div></li>`).join('')}</ul></section>
      ${d.results.length ? `<section class="card"><h2>${t('resultsQuarter')}</h2>${results(d.results)}</section>` : ''}</div>`;
  },
};

// ---------- Organisation ----------

const task = (name, title, detail, actions = '', kind = '') => `<li class="card task">${`<span class="tile ${kind}" aria-hidden="true">${icon(name)}</span>`}<div><strong>${title}</strong><p class="quiet">${detail}</p></div>${actions ? `<div class="acts">${actions}</div>` : ''}</li>`;
const yesNo = (act, id, yes, no) => button(no, act, { kind: 'second', data: { id, value: 'no' } }) + button(yes, act, { data: { id, value: 'yes' } });

const organisation = {
  load: () => (state.org ? get('/api/org') : null),
  draw(d) {
    if (!d) {
      return `<div class="page narrow">${pageTitle(t('newOrg'), t('newOrgText'))}<form class="card form" data-send="organisation">${field('org-name', t('orgName'), 'maxlength="80" required')}${field('org-area', t('area'), 'maxlength="60" required')}
        <label class="field" for="org-cause"><span>${t('cause')}</span><select id="org-cause" name="cause">${CAUSES.map((c) => `<option value="${c}">${t('causes')[c]}</option>`).join('')}</select></label>${field('org-about', t('about'), 'maxlength="160"')}<button class="btn"><span>${t('create')}</span></button></form></div>`;
    }
    const active = d.register.filter((r) => !r.end);
    const insured = active.filter((r) => ['covered', 'ends_tonight'].includes(r.cover)).length;
    const tonight = active.filter((r) => r.cover === 'starts_tonight').length;
    const tab = state.show.tab;
    return `<div class="page">${pageTitle(esc(d.org.name), `${esc(d.org.area)}, ${t('volunteers', active.length)}`)}
      <section class="cover ${d.policy_in_force ? '' : 'off'}">${icon(d.policy_in_force ? 'shield-check' : 'shield-alert', 30)}<div><h2>${d.policy_in_force ? t('insuredUntil', dayText(d.policy_ends, true)) : t('noPolicy')}</h2>
        <p>${d.policy_in_force ? `${t('insuredToday', insured, active.length)}${tonight ? ` ${t('insuredTonight', tonight)}` : ''}` : t('noPolicyText')}</p></div>
        ${button(d.policy ? t('renew') : t('addPolicy'), 'policy', { kind: 'light' })}</section>
      ${segment('tab', [['inbox', t('inbox'), d.tasks], ['shifts', t('shifts')], ['register', t('register')]])}
      ${organisation[tab](d, active)}</div>`;
  },
  inbox(d) {
    const untold = d.register.filter((r) => !r.insurer_told);
    const items = [];
    if (d.policy_ending) items.push(task('shield-alert', t('endingTitle', d.policy_days_left), t('endingText'), button(t('addPolicy'), 'policy', { kind: 'second' }), 'wait'));
    if (untold.length) items.push(task('mail', t('untoldTitle', untold.length), untold.map((r) => esc(r.name)).join(', '), button(t('copyList'), 'copy-untold', { kind: 'second', before: 'copy' }) + button(t('told'), 'told')));
    for (const r of d.requests) items.push(task('user', t('requestTitle', esc(r.name)), t('requestText', dayText(r.requested_on)), yesNo('request', r.id, t('accept'), t('decline'))));
    for (const h of d.waiting) items.push(task(h.covered ? 'clock' : 'shield-alert', t('hoursTitle', esc(h.name), hoursText(h.hours)), `${esc(h.title)}, ${dayInText(h.done_on)}${h.result ? `, ${number(h.result)} ${t('results')[h.result_kind].toLowerCase()}` : ''}${h.covered ? '' : `. ${t('uncoveredDay')}`}`, yesNo('hours-answer', h.id, t('confirm'), t('decline')), h.covered ? '' : 'bad'));
    for (const h of d.uncovered) items.push(task('shield-alert', t('uncoveredTitle', esc(h.name), dayText(h.done_on)), t('uncoveredText'), '', 'bad'));
    return items.length ? `<ul class="list">${items.join('')}</ul>` : empty('check', t('inboxEmpty'));
  },
  shifts: (d) => `<div class="row"><p class="quiet">${t('shiftsText')}</p>${button(t('newShift'), 'new-shift', { before: 'calendar-plus' })}</div>
    ${d.shifts.length ? `<ul class="list">${d.shifts.map((s) => `<li class="card line shift">${dateBlock(s.day)}<div><strong>${esc(s.title)}</strong><p class="quiet">${friendlyDay(s.day)}, ${s.starts}–${s.ends}, ${esc(s.area)}</p><div class="meter"><i style="width:${percent(s.taken, s.places)}%"></i></div><p class="quiet">${t('placesTaken', s.taken, s.places)}${s.people.length ? `: ${s.people.map((n) => esc(n.split(' ')[0])).join(', ')}` : ''}</p>${s.policy ? '' : `<span class="chip bad">${icon('shield-alert', 15)}${t('shiftNoPolicy')}</span>`}</div>${button(t('cancelShift'), 'cancel-shift', { kind: 'icon-only', data: { id: s.id }, before: 'trash-2', label2: t('cancelShiftLabel', esc(s.title)) })}</li>`).join('')}</ul>` : empty('calendar', t('noShifts'))}`,
  register: (d) => `<label class="search">${icon('search')}<span class="hide">${t('search')}</span><input id="register-search" type="search" placeholder="${t('searchPeople')}" value="${esc(state.show.register)}" data-filter="register"></label>
    <div id="register-list">${organisation.people(d)}</div>
    <div class="acts">${button(t('check'), 'check', { kind: 'second', before: 'file-check' })}${window.impactServer ? button(t('copyRegister'), 'copy-register', { kind: 'second', before: 'copy' }) : `<a class="btn second" href="/api/org/register.csv" download>${icon('download', 18)}<span>${t('download')}</span></a>`}</div>
    <p class="quiet">${t('registerNote')}</p>`,
  people(d) {
    const words = state.show.register.trim().toLowerCase();
    const list = d.register.filter((r) => `${r.name} ${r.residence} ${r.tax_code || ''}`.toLowerCase().includes(words));
    return list.length ? `<ul class="list people">${list.map((r) => `<li><button type="button" class="card line ${r.end ? 'gone' : ''}" data-do="volunteer" data-id="${r.membership_id}">${avatar(r.name)}<div><strong>${esc(r.name)}</strong><p class="quiet">${t('entry', r.number)}, ${r.end ? t('until', dayText(r.end, true)) : t('since', dayText(r.start, true))}</p></div><span class="hours">${number(r.hours)} h</span>${coverChip(r.cover)}</button></li>`).join('')}</ul>` : empty('search', t('nothingFound'));
  },
};

// ---------- Profile and welcome ----------

const profile = {
  load: () => get('/api/profile'),
  draw(d) {
    const x = d.details;
    return `<div class="page">${pageTitle(esc(x.name), esc(x.email), button(t('signOut'), 'logout', { kind: 'second', before: 'log-out' }))}
      <div class="grid"><div class="col"><section class="card"><h2>${t('weeklyGoal')}</h2><p class="quiet">${t('goalText')}</p><div class="stepper"><button type="button" data-do="goal" data-by="-0.5" aria-label="${t('less')}">${icon('minus')}</button><output>${hoursText(d.goal)}</output><button type="button" data-do="goal" data-by="0.5" aria-label="${t('more')}">${icon('plus')}</button></div></section>
        <section class="card"><h2>${t('language')}</h2><div class="segment" role="group"><button type="button" data-do="language" data-value="en" lang="en" aria-pressed="${state.lang === 'en'}">English</button><button type="button" data-do="language" data-value="it" lang="it" aria-pressed="${state.lang === 'it'}">Italiano</button></div></section>
        <section class="card"><h2>${t('yourOrgs')}</h2>${d.memberships.length ? `<ul class="plain">${d.memberships.map((m) => `<li>${tile(CAUSE_ICON[m.cause])}<div><strong>${esc(m.org)}</strong><p class="quiet">${m.start ? t('since', dayText(m.start, true)) : t('asked')}</p></div>${m.cover ? coverChip(m.cover) : ''}</li>`).join('')}</ul>` : `<p class="quiet">${t('noOrgs')}</p>`}</section></div>
      <section class="card wide"><h2>${t('details')}</h2><p class="quiet">${icon('lock', 15)} ${t('detailsText')}</p>${detailsForm(x)}</section></div></div>`;
  },
};
const detailsForm = (x) => `<form class="form" data-send="details">${field('me-tax_code', t('taxCode'), `maxlength="16" autocapitalize="characters" autocomplete="off" value="${esc(x.tax_code)}"`)}<p class="or">${t('orBirth')}</p>
  <div class="two">${field('me-birth_date', t('birthDate'), `type="date" max="${state.today}" value="${esc(x.birth_date)}"`)}${field('me-birth_place', t('birthPlace'), `maxlength="80" value="${esc(x.birth_place)}"`)}</div>${field('me-residence', t('residence'), `maxlength="160" autocomplete="street-address" value="${esc(x.residence)}" required`)}<button class="btn"><span>${t('save')}</span></button></form>`;

const welcome = () => `<div class="welcome"><section class="hero"><div class="brand">${mark}Impact</div>${ring(4, 5, `<span>${t('thisWeek')}</span><strong>4</strong><span>${t('ofGoal', 5)}</span>`, 'big')}<h1>${t('welcomeTitle')}</h1><p>${t('welcomeText')}</p></section>
  <section class="enter">${segment('account', [['signin', t('signIn')], ['signup', t('signUp')]])}${state.show.account === 'signin'
    ? `<form class="form" data-send="login">${field('in-email', t('email'), 'type="email" autocomplete="email" required')}${field('in-password', t('password'), 'type="password" autocomplete="current-password" required')}<button class="btn"><span>${t('signIn')}</span></button></form>`
    : `<form class="form" data-send="signup">${field('up-name', t('name'), 'autocomplete="name" maxlength="80" required')}${field('up-email', t('email'), 'type="email" autocomplete="email" required')}${field('up-password', t('password'), 'type="password" autocomplete="new-password" minlength="10" required', t('passwordHint'))}<button class="btn"><span>${t('signUp')}</span></button></form>`}
    <div class="segment small" role="group"><button type="button" data-do="language" data-value="en" lang="en" aria-pressed="${state.lang === 'en'}">English</button><button type="button" data-do="language" data-value="it" lang="it" aria-pressed="${state.lang === 'it'}">Italiano</button></div></section></div>`;

const VIEWS = { home, explore, insights, organisation, profile };

// ---------- Sheets: the panels that slide up ----------

const sheetHead = (title) => `<header><h2>${title}</h2><button type="button" class="close" data-do="close" aria-label="${t('close')}">${icon('x')}</button></header>`;

function logSheet() {
  const l = state.log;
  const days = [[state.today, t('today')], [plusDays(state.today, -1), t('yesterday')]];
  const known = days.some(([d]) => d === l.done_on);
  return `${sheetHead(l.shift_id ? t('logShiftTitle') : t('logTitle'))}<form class="form" data-send="log">
    <div class="dial">${button('', 'hours', { kind: 'round', data: { by: -0.5 }, before: 'minus', label2: t('less') })}<div id="log-ring">${logRing()}</div>${button('', 'hours', { kind: 'round', data: { by: 0.5 }, before: 'plus', label2: t('more') })}</div>
    ${l.shift_id ? '' : `<fieldset class="chips"><legend>${t('where')}</legend>${l.places.map((m) => `<button type="button" data-do="log-org" data-id="${m.org_id}" aria-pressed="${m.org_id === l.org_id}">${icon(CAUSE_ICON[m.cause], 17)}${esc(m.org)}</button>`).join('')}</fieldset>
    <fieldset class="chips"><legend>${t('when')}</legend>${days.map(([d, label]) => `<button type="button" data-do="log-day" data-value="${d}" aria-pressed="${d === l.done_on}">${label}</button>`).join('')}<label class="other" data-on="${!known}">${icon('calendar', 17)}${known ? t('otherDay') : dayText(l.done_on)}<input id="log-other" type="date" max="${state.today}" value="${known ? '' : l.done_on}"></label></fieldset>`}
    ${field('log-title', t('what'), `maxlength="120" required value="${esc(l.title)}" placeholder="${t('whatExample')}"`)}
    ${field('log-area', t('area'), `maxlength="60" required value="${esc(l.area)}"`)}
    <div class="two">${field('log-result', t('resultLabel'), 'type="number" inputmode="numeric" min="1" max="9999"', t('optional'))}<label class="field" for="log-result_kind"><span>${t('resultOf')}</span><select id="log-result_kind" name="result_kind">${RESULTS.map((r) => `<option value="${r}" ${r === l.result_kind ? 'selected' : ''}>${t('results')[r]}</option>`).join('')}</select></label></div>
    <button class="btn"><span>${t('send')}</span></button></form>`;
}
const logRing = () => ring(state.log.hours, 8, `<strong>${number(state.log.hours)}</strong><span>${t('hoursWord', state.log.hours)}</span>`);

const doneSheet = (d) => `<div class="finish"><div class="tick">${icon('check', 34)}</div><h2>${t('loggedTitle')}</h2><p class="quiet">${t('loggedText')}</p>${ring(d.week_hours, d.goal, `<strong>${number(d.week_hours)}</strong><span>${t('ofGoal', number(d.goal))}</span>`)}<p>${d.week_hours >= d.goal ? t('goalDone') : t('goalLeft', hoursText(d.goal - d.week_hours))}</p>${button(t('done'), 'close')}</div>`;

const organisationSheet = (o, ready) => `${sheetHead(esc(o.name))}<div class="about">${tile(CAUSE_ICON[o.cause])}<div><strong>${t('causes')[o.cause]}, ${esc(o.area)}</strong><p class="quiet">${t('volunteers', o.volunteers)}</p></div></div><p>${esc(o.about)}</p>
  <ol class="steps"><li>${t('step1')}</li><li>${t('step2')}</li><li>${t('step3')}</li></ol>
  ${o.status ? `<p class="chip ${o.status === 'active' ? 'good' : 'wait'}">${t(o.status === 'active' ? 'member' : 'asked')}</p>` : ready ? button(t('join'), 'join', { data: { id: o.id } }) : `<p class="quiet">${t('errors').details_first}</p><a class="btn" href="#profile" data-do="close-link"><span>${t('details')}</span></a>`}`;

const volunteerSheet = (r) => `${sheetHead(esc(r.name))}<p>${coverChip(r.cover)}</p><dl class="facts">${[
  [t('entryLabel'), r.number], [t('taxCode'), r.tax_code], [t('birthDate'), r.birth_date && dayText(r.birth_date, true)], [t('birthPlace'), r.birth_place], [t('residence'), r.residence],
  [t('start'), dayText(r.start, true)], [t('end'), r.end && dayText(r.end, true)], [t('confirmedHours'), hoursText(r.hours)], [t('insurer'), t(r.insurer_told ? 'toldYes' : 'toldNo')],
].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${r.end ? '' : `<p class="quiet">${t('endText')}</p>${button(t('endButton'), 'end', { kind: 'danger', data: { id: r.membership_id } })}`}`;

const policySheet = (last) => `${sheetHead(t('addPolicy'))}<p class="quiet">${t('policyText')}</p><form class="form" data-send="policy">${field('pol-insurer', t('insurerName'), `maxlength="80" required value="${esc(last?.insurer)}"`)}${field('pol-number', t('policyNumber'), 'maxlength="60" required')}<div class="two">${field('pol-starts_on', t('from'), `type="date" required value="${last ? plusDays(last.ends_on, 1) : state.today}"`)}${field('pol-ends_on', t('untilLabel'), `type="date" required value="${last ? plusDays(last.ends_on, 365) : plusDays(state.today, 364)}"`)}</div><button class="btn"><span>${t('save')}</span></button></form>`;

const shiftSheet = (org) => `${sheetHead(t('newShift'))}<form class="form" data-send="shift">${field('new-title', t('shiftTitle'), 'maxlength="120" required')}${field('new-area', t('area'), `maxlength="60" required value="${esc(org.area)}"`)}
  ${field('new-day', t('when'), `type="date" required min="${state.today}" value="${plusDays(state.today, 7)}"`)}<div class="two">${field('new-starts', t('starts'), 'type="time" required value="18:00"')}${field('new-ends', t('ends'), 'type="time" required value="21:00"')}</div>
  <div class="two">${field('new-places', t('places'), 'type="number" inputmode="numeric" min="1" max="200" required value="6"')}${field('new-weeks', t('repeat'), 'type="number" inputmode="numeric" min="1" max="12" required value="1"')}</div><button class="btn"><span>${t('create')}</span></button></form>`;
