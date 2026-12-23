// State, server calls, words, numbers and dates. Nothing here draws anything.
const $ = (selector) => document.querySelector(selector);
const CAUSES = ['food', 'green', 'learning', 'care'];
const RESULTS = ['meals', 'kg', 'plants', 'children', 'visits'];
const CAUSE_ICON = { food: 'utensils', green: 'sprout', learning: 'book-open', care: 'heart-handshake' };
const RESULT_ICON = { meals: 'utensils', kg: 'weight', plants: 'leaf', children: 'smile', visits: 'footprints' };

const state = {
  me: null, org: null, tasks: 0, today: '', lang: 'en',
  view: '', data: null,
  show: { feed: 'all', cause: '', search: '', insights: 'you', tab: 'inbox', register: '', week: 11, account: 'signin' },
  log: null,
};
const drafts = {}; // what people have typed but not sent, by field id

try { state.lang = localStorage.getItem('impact-lang') || (navigator.language.startsWith('it') ? 'it' : 'en'); } catch { /* storage can be blocked */ }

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

const t = (key, ...values) => { const word = WORDS[state.lang][key]; return typeof word === 'function' ? word(...values) : word; };
const problem = (error) => { const list = t('errors'); return list[error.message] || list.other; };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const number = (n) => new Intl.NumberFormat(t('locale'), { maximumFractionDigits: 1 }).format(n);
const percent = (part, whole) => (whole ? Math.round(part / whole * 100) : 0);
const hoursText = (n) => t('hours', n, number(n));

const toDate = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
const toDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (day, n) => { const d = toDate(day); d.setDate(d.getDate() + n); return toDay(d); };
const daysAgo = (day) => Math.round((toDate(state.today) - toDate(day)) / 864e5);
const format = (day, options) => new Intl.DateTimeFormat(t('locale'), options).format(toDate(day));
const dayText = (day, year = false) => format(day, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
const friendlyDay = (day) => ({ 0: t('today'), 1: t('yesterday'), '-1': t('tomorrow') })[daysAgo(day)] || format(day, { weekday: 'short', day: 'numeric', month: 'short' });
// Inside a sentence, 'Yesterday' becomes 'yesterday'. Weekday names keep their own capital.
const dayInText = (day) => { const words = friendlyDay(day); return [-1, 0, 1].includes(daysAgo(day)) ? words.toLowerCase() : words; };
const weekRange = (start) => new Intl.DateTimeFormat(t('locale'), { day: 'numeric', month: 'short' }).formatRange(toDate(start), toDate(plusDays(start, 6)));
const shiftHours = (s) => { const m = (time) => { const [h, min] = time.split(':').map(Number); return h * 60 + min; }; return Math.max(0.5, Math.round((m(s.ends) - m(s.starts)) / 30) / 2); };
const initials = (name) => { const p = name.replace('.', '').split(/\s+/); return ((p[0]?.[0] || '') + (p.length > 1 ? p.at(-1)[0] : '')).toUpperCase(); };
