'use strict';
/* ---------- Helfer ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const bookById = id => books.find(b => b.id === id);
const lsGet = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k) || 'null') || d;
  } catch (e) {
    return d;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch (e) {}
};
const localDay = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
};
const coll = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
// Text zum Vergleichen: klein, ohne Akzente und Sonderzeichen
const fold = t =>
  String(t || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const nrm = t =>
  fold(t)
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function shade(hex, f = -0.28) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#555';
  const n = parseInt(m[1], 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * (1 + f))));
  return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('');
}

/* ---------- Einstellungen ---------- */
const DEFAULT_OWNERS = [
  { name: 'Marcel', color: '#2f5d50' },
  { name: 'Magda', color: '#a4442f' },
  { name: 'Klara', color: '#c48a1d' },
  { name: 'Delia', color: '#6a4c93' },
  { name: 'Lilo', color: '#2a7ab0' },
  { name: 'Sanja', color: '#8a6d4b' }
];
const EXTRA_COLORS = ['#3e7c6b', '#b5572f', '#557a2c', '#8f3f6b', '#4b5fa8', '#9a7b2f', '#5e6b73'];
const LS_KEY = 'buecherregal.settings.v1';
const DEFAULT_LOCATIONS = ['Büro', 'Wohnzimmer', 'Schlafzimmer', 'Kinderzimmer', 'Dachboden', 'Kärnten EG', 'Kärnten OG'];
let settings = {
  owners: DEFAULT_OWNERS,
  currentOwner: 'Marcel',
  locations: DEFAULT_LOCATIONS,
  currentLocation: '',
  me: 'Marcel',
  currentReadBy: [],
  autoSave: true,
  lastBackup: 0
};
function loadSettings() {
  settings = { ...settings, ...lsGet(LS_KEY, {}) };
}
function saveSettings() {
  lsSet(LS_KEY, settings);
}
function ownerColor(n) {
  const c = (settings.owners.find(o => o.name === n) || {}).color;
  return /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#8c8378';
}
function ensureLocation(name) {
  if (!name || settings.locations.includes(name)) return;
  settings.locations.push(name);
  saveSettings();
  recordCfg('locations', settings.locations);
}
function ensureOwner(name) {
  if (!name || settings.owners.some(o => o.name === name)) return;
  settings.owners.push({ name, color: EXTRA_COLORS[settings.owners.length % EXTRA_COLORS.length] });
  saveSettings();
  recordCfg('owners', settings.owners);
}
const splitNames = v =>
  String(v || '')
    .split(/\s*[,;]\s*/)
    .map(x => x.trim())
    .filter(Boolean);
const joinNames = a => [...new Set(a)].join(', ');
const dropName = (list, n = settings.me) => joinNames(splitNames(list).filter(x => x !== n));
const toggleName = (list, n) => (splitNames(list).includes(n) ? dropName(list, n) : joinNames([...splitNames(list), n]));
function normReadBy(v) {
  const t = String(v || '').trim();
  if (/^(ja|yes|true|1|x|gelesen|✓)$/i.test(t)) return settings.me || '';
  if (/^(nein|no|false|0|-)?$/i.test(t)) return '';
  return joinNames(splitNames(t));
}
const readByMe = b => splitNames(b.readBy).includes(settings.me);
const mine = (b, f) => splitNames(b[f]).includes(settings.me);
const pf = (b, f, n = settings.me) => (b && b[f + '@' + n]) || '';
const rating = (b, n = settings.me) => +pf(b, 'rate', n) || (splitNames(b.loveBy).includes(n) ? 5 : 0); // frühere ♥ zählen als 5 Sterne
const starText = r => '★'.repeat(r) + '☆'.repeat(5 - r);
function setRating(b, r) {
  b['rate@' + settings.me] = r ? String(r) : '';
  b.loveBy = dropName(b.loveBy);
}
const starButtons = r =>
  `<div class="stars" role="group" aria-label="Meine Bewertung">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="${n} ${n === 1 ? 'Stern' : 'Sterne'}" aria-pressed="${n === r}">${n <= r ? '★' : '☆'}</button>`).join('')}<span class="txt">${['noch nicht bewertet', 'gar nicht meins', 'geht so', 'gut', 'sehr gut', 'Lieblingsbuch'][r]}</span></div>`;
const CONDITIONS = [
  ['Exzellent', 'Wie neu, höchstens minimale Spuren.'],
  ['Sehr gut', 'Leichte Spuren, z. B. ein kleiner Knick oder eine Markierung.'],
  ['Gut', 'Deutliche Spuren: größere Knicke, Markierungen, abgegriffener Umschlag.'],
  ['Stark genutzt', 'Schäden wie Flecken, lose Seiten oder gebrochener Rücken, aber lesbar.']
];
const condChips = v =>
  CONDITIONS.map(([n]) => `<button type="button" class="chip sm ${v === n ? 'on' : ''}" data-scond="${n}">${n}</button>`).join('');
