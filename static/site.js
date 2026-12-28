// The front door: what people see before they sign in. The previews use the same pieces as the app, so they cannot go out of date.
const REPO = 'https://github.com/pvJustin16/Impact';
const isDemo = () => Boolean(window.impactServer);
const outside = (href, label, kind = '') => `<a class="${kind}" href="${esc(href)}" target="_blank" rel="noopener">${label}</a>`;
const languages = () => `<div class="segment" role="group" aria-label="${t('language')}"><button type="button" data-do="language" data-value="en" lang="en" aria-pressed="${state.lang === 'en'}">EN<span class="hide"> English</span></button><button type="button" data-do="language" data-value="it" lang="it" aria-pressed="${state.lang === 'it'}">IT<span class="hide"> Italiano</span></button></div>`;
const enter = () => (isDemo() ? button(t('openDemo'), 'demo') : button(t('signUp'), 'account', { data: { value: 'signup' } }));

function site() {
  state.today ||= toDay(new Date());
  const shift = { id: 0, org_id: 0, title: 'Evening kitchen shift', org: 'Cucina Ponente', area: 'Ostiense', day: plusDays(state.today, 2), starts: '18:00', ends: '21:00', places: 8, taken: 5, member: true, insured: true };
  const done = { id: 0, who: 'Marco R.', org: 'Cucina Ponente', cause: 'food', title: 'Evening kitchen shift', area: 'Ostiense', done_on: plusDays(state.today, -1), hours: 3, result: 46, result_kind: 'meals', status: 'confirmed', thanks: 4, thanked: true };
  const entries = [['Marco Riva', 1, 'covered'], ['Elena Parisi', 2, 'covered'], ['Omar Haddad', 3, 'starts_tonight'], ['Paolo Serra', 4, 'ended']];
  const preview = (html, kind = '') => `<div class="preview ${kind}" inert aria-hidden="true">${html}</div>`;
  const part = (n, html) => `<li><h3>${t(`flow${n}`)}</h3><p>${t(`flow${n}Text`)}</p>${preview(html)}</li>`;
  return `<div class="site">
    <div class="hero bleed"><header class="top inner"><span class="brand">${mark}Impact</span>
        <nav aria-label="Impact">${[['volunteers', 'forVolunteers'], ['organisations', 'forOrgs'], ['questions', 'questions']].map(([to, key]) => `<button type="button" data-do="jump" data-to="${to}">${t(key)}</button>`).join('')}</nav>
        ${languages()}${button(t('signIn'), 'account', { kind: 'light', data: { value: 'signin' } })}</header>
      <section class="pitch inner"><div><h1>${t('welcomeTitle')}</h1><p>${t('siteText')}</p><div class="acts">${enter()}</div>${isDemo() ? `<p class="note">${t('demoNote')}</p>` : ''}</div>
        ${preview(`<div class="screen">${ring(4, 5, `<span>${t('thisWeek')}</span><strong>4</strong><span>${t('ofGoal', 5)}</span>`, 'big')}<strong class="left">${t('goalLeft', hoursText(1))}</strong>
          <div class="card glass line">${dateBlock(shift.day)}<div><p class="quiet">${t('nextShift')}</p><strong>${shift.title}</strong><p class="quiet">${shift.starts}–${shift.ends}</p></div></div><ul>${feedCard(done)}</ul></div>`, 'phone')}</section></div>
    <section class="band inner" id="volunteers"><h2>${t('flowTitle')}</h2><ol class="flow">${part(1, `<ul>${shiftCard(shift)}</ul>`)}${part(2, `<div class="card line">${tile('shield-check')}<div><strong>${t('cover').covered}</strong><p class="quiet">${t('insuredUntil', dayText(plusDays(state.today, 180), true))}</p></div></div>`)}${part(3, `<div class="card">${results([{ kind: 'meals', total: 46 }, { kind: 'plants', total: 12 }, { kind: 'visits', total: 3 }])}</div>`)}</ol></section>
    <section class="night bleed"><div class="inner"><h2>${t('nightTitle')}</h2><p>${t('nightText')}</p><ol class="hours">${[1, 2, 3, 4].map((n) => `<li><strong>${t(`night${n}`)}</strong><span>${t(`night${n}Text`)}</span></li>`).join('')}</ol></div></section>
    <section class="band inner two-up" id="organisations"><div><h2>${t('orgTitle')}</h2><p>${t('orgText')}</p><dl>${[1, 2, 3].map((n) => `<div><dt>${t(`org${n}`)}</dt><dd>${t(`org${n}Text`)}</dd></div>`).join('')}</dl></div>
      ${preview(`<ul class="list people">${entries.map(([name, n, cover]) => `<li class="card line">${avatar(name)}<div><strong>${name}</strong><p class="quiet">${t('entry', n)}</p></div>${coverChip(cover)}</li>`).join('')}</ul>`)}</section>
    <section class="band inner two-up" id="questions"><div><h2>${t('neverTitle')}</h2><ul class="never">${[1, 2, 3, 4].map((n) => `<li>${icon('x', 20)}${t(`never${n}`)}</li>`).join('')}</ul></div>
      <div><h2>${t('questions')}</h2>${[1, 2, 3, 4].map((n) => `<details><summary>${t(`ask${n}`)}${icon('plus')}</summary><p>${t(`answer${n}`)}</p></details>`).join('')}</div></section>
    <section class="last bleed"><div class="inner"><h2>${t('lastTitle')}</h2>${enter()}</div></section>
    <div class="base inner"><span class="brand">${mark}Impact</span><nav aria-label="GitHub">${outside(REPO, t('sourceCode'))}${outside(`${REPO}/blob/main/docs/design.md`, t('designNotes'))}${outside(`${REPO}/blob/main/docs/roadmap.md`, t('roadmap'))}${isDemo() ? `<button type="button" data-do="legal" data-value="privacy">${t('privacy')}</button><button type="button" data-do="legal" data-value="terms">${t('terms')}</button>` : ''}</nav></div></div>`;
}

const accountSheet = () => `${sheetHead(t(state.show.account === 'signin' ? 'signIn' : 'signUp'))}${segment('account', [['signin', t('signIn')], ['signup', t('signUp')]])}${state.show.account === 'signin'
  ? `<form class="form" data-send="login">${field('in-email', t('email'), 'type="email" autocomplete="email" required')}${field('in-password', t('password'), 'type="password" autocomplete="current-password" required')}<button class="btn"><span>${t('signIn')}</span></button></form>`
  : `<form class="form" data-send="signup">${field('up-name', t('name'), 'autocomplete="name" maxlength="80" required')}${field('up-email', t('email'), 'type="email" autocomplete="email" required')}${field('up-password', t('password'), 'type="password" autocomplete="new-password" minlength="10" required', t('passwordHint'))}<button class="btn"><span>${t('signUp')}</span></button></form>`}`;

// The notices cover the demo only. A real service has to write its own.
const legalSheet = (name) => `${sheetHead(t(name))}<p class="quiet">${t('legalDate')}</p><div class="legal">${[1, 2, 3, 4, 5].map((n) => `<h3>${t(`${name}${n}`)}</h3><p>${t(`${name}${n}Text`)}</p>`).join('')}</div>${outside(name === 'privacy' ? REPO : `${REPO}/tree/main/static`, t('sourceCode'), 'btn second')}`;

// ---------- One shift, and the way into your calendar ----------

const stamp = (day, time) => `${day.replaceAll('-', '')}T${time.replace(':', '')}00`;
const calendarLink = (s) => `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: `${s.title}, ${s.org}`, dates: `${stamp(s.day, s.starts)}/${stamp(s.day, s.ends)}`, ctz: 'Europe/Rome', location: `${s.area}, Roma` })}`;
function calendarFile(s) {
  const safe = (v) => String(v).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, ' ');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Impact//EN', 'BEGIN:VEVENT', `UID:shift-${s.id}@impact`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${stamp(s.day, s.starts)}`, `DTEND:${stamp(s.day, s.ends)}`, `SUMMARY:${safe(`${s.title}, ${s.org}`)}`, `LOCATION:${safe(`${s.area}, Roma`)}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

function visitSheet(s, booked) {
  const free = s.places - s.taken;
  const facts = [[t('when'), `${friendlyDay(s.day)}, ${s.starts}–${s.ends}`], [t('time'), hoursText(shiftHours(s))], [t('area'), esc(s.area)], [t('places'), free > 0 ? t('placesLeft', free) : t('full')]];
  const change = state.view !== 'explore' ? '' : booked ? button(t('giveBack'), 'book', { kind: 'second', data: { id: s.id } })
    : s.member && s.insured && free > 0 ? button(t('book'), 'book', { data: { id: s.id } }) : '';
  return `${sheetHead(esc(s.title))}<div class="about">${tile(CAUSE_ICON[s.cause] || 'calendar')}<div><strong>${esc(s.org)}</strong>${booked ? `<p class="quiet">${t('bookedText')}</p>` : ''}</div></div>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <div class="acts">${booked ? outside(calendarLink(s), `${icon('calendar-plus', 18)}<span>${t('addGoogle')}</span>`, 'btn') + (isDemo() ? '' : button(t('addFile'), 'calendar-file', { kind: 'second', data: { id: s.id }, before: 'download' })) : ''}${change}
    ${outside(`https://www.openstreetmap.org/search?query=${encodeURIComponent(`${s.area}, Roma`)}`, `${icon('compass', 18)}<span>${t('seeArea')}</span>`, 'btn second')}</div>`;
}
