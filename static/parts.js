// Small building blocks that return HTML text. Views put them together.
const icon = (name, size = 20) => `<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${ICONS[name]}</svg>`;
const mark = '<svg class="mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><rect width="32" height="32" rx="9"/><path d="M16 7a9 9 0 1 0 9 9"/><circle cx="16" cy="16" r="3.4"/></svg>';
const avatar = (name, cause = '') => `<span class="avatar" aria-hidden="true">${esc(initials(name))}${cause ? `<i>${icon(CAUSE_ICON[cause], 13)}</i>` : ''}</span>`;
const tile = (name) => `<span class="tile" aria-hidden="true">${icon(name)}</span>`;
const button = (label, act, { kind = '', data = {}, before = '', disabled = false, label2 = '' } = {}) =>
  `<button type="button" class="btn ${kind}" data-do="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')} ${label2 ? `aria-label="${label2}"` : ''} ${disabled ? 'disabled' : ''}>${before ? icon(before, 18) : ''}<span>${label}</span></button>`;

const field = (id, label, attributes = '', hint = '') =>
  `<label class="field" for="${id}"><span>${label}</span><input id="${id}" name="${id.split('-').pop()}" ${attributes}>${hint && `<small>${hint}</small>`}</label>`;

const segment = (key, options) => `<div class="segment" role="group">${options.map(([value, label, count]) =>
  `<button type="button" data-do="show" data-key="${key}" data-value="${value}" aria-pressed="${state.show[key] === value}">${label}${count ? ` <b>${count}</b>` : ''}</button>`).join('')}</div>`;

// A progress ring. The number inside is the real message, the ring shows how close it is.
function ring(value, goal, inside, extra = '') {
  const length = 2 * Math.PI * 52;
  const part = Math.min(1, goal ? value / goal : 0);
  const arc = `cx="60" cy="60" r="52" stroke-dasharray="${length}" ${part === 0 ? 'opacity="0"' : ''}`;
  // The big ring also lights the hero: the same arc again, blurred. More hours, more light, and never quite dark.
  const lamp = extra === 'big' ? `<svg class="lamp" viewBox="0 0 120 120" aria-hidden="true"><circle class="pilot" cx="60" cy="60" r="52"/><circle class="halo" ${arc}/><circle class="glow" ${arc}/></svg>` : '';
  return `<div class="ring ${extra}" role="img" style="--p:${part};--full:${length};--rest:${length * (1 - part)}" aria-label="${esc(t('ringLabel', number(value), number(goal)))}">${lamp}<svg class="track" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/><circle class="done" ${arc}/></svg><div>${inside}</div></div>`;
}

const coverChip = (cover) => {
  const good = ['covered', 'ends_tonight'].includes(cover);
  const kind = good ? 'good' : cover === 'ended' ? '' : cover === 'starts_tonight' ? 'wait' : 'bad';
  return `<span class="chip ${kind}">${cover === 'ended' ? '' : icon(good ? 'shield-check' : cover === 'starts_tonight' ? 'clock' : 'shield-alert', 15)}${t('cover')[cover]}</span>`;
};

// Twelve weeks as bars. Press one to read it.
function weekBars(weeks, { goal = 0, detail }) {
  const top = Math.max(goal * 1.15, 1, ...weeks.map((w) => w.hours));
  const picked = weeks[state.show.week] || weeks.at(-1);
  const months = weeks.map((w, i) => (i === 0 || w.start.slice(5, 7) !== weeks[i - 1].start.slice(5, 7) ? format(w.start, { month: 'short' }) : ''));
  return `<div class="picked"><strong>${hoursText(picked.hours)}</strong>${goal ? `<em>${t('goalLine', number(goal))}</em>` : ''}<span>${detail(picked)}${picked === weeks.at(-1) ? `, ${t('soFar')}` : ''}</span></div>
    <div class="bars">${goal ? `<i class="goal" style="bottom:${goal / top * 100}%"></i>` : ''}
    ${weeks.map((w, i) => `<button type="button" data-do="show" data-key="week" data-value="${i}" aria-pressed="${w === picked}" aria-label="${esc(`${weekRange(w.start)}: ${hoursText(w.hours)}`)}"><i style="height:${w.hours / top * 100}%"></i></button>`).join('')}</div>
    <div class="months" aria-hidden="true">${months.map((m) => `<span>${m}</span>`).join('')}</div>`;
}

// Half a year, one square per day.
function calendar(from, days) {
  const hours = Object.fromEntries(days.map((d) => [d.day, d.hours]));
  const level = (h) => (!h ? 0 : h <= 2 ? 1 : h <= 3 ? 2 : h <= 4 ? 3 : 4);
  const cells = [];
  for (let day = from, i = 0; i < 26 * 7; i += 1, day = plusDays(day, 1)) {
    cells.push(day > state.today ? '<i class="later"></i>' : `<i class="l${level(hours[day])}" title="${esc(`${dayText(day)}: ${hoursText(hours[day] || 0)}`)}"></i>`);
  }
  const months = Array.from({ length: 26 }, (_, w) => plusDays(from, w * 7))
    .map((day, w, all) => (w && day.slice(5, 7) !== all[w - 1].slice(5, 7) ? `<span style="grid-column:${w + 1}">${format(day, { month: 'short' })}</span>` : '')).join('');
  return `<div class="calendar" role="img" aria-label="${esc(t('calendarLabel', days.length))}"><div class="cells">${cells.join('')}</div><div class="names">${months}</div></div>`;
}

const results = (list) => `<ul class="results">${list.map((r) => `<li>${tile(RESULT_ICON[r.kind])}<strong>${number(r.total)}</strong><span>${t('results')[r.kind]}</span></li>`).join('')}</ul>`;

const dateBlock = (day) => `<span class="date"><b>${format(day, { day: 'numeric' })}</b><small>${format(day, { month: 'short' })}</small></span>`;
const people = (names) => `<span class="stack" aria-hidden="true">${names.slice(0, 4).map((n) => `<i>${esc(initials(n))}</i>`).join('')}${names.length > 4 ? `<i>+${names.length - 4}</i>` : ''}</span>`;
const empty = (name, text, action = '') => `<div class="empty">${tile(name)}<p>${text}</p>${action}</div>`;
const skeleton = '<div class="page"><div class="bone tall"></div><div class="bone"></div><div class="bone"></div></div>';
