'use strict';
/* ---------- Mehrere Bücher auf einmal ändern ----------
   Schritt 1: in der Bibliothek auswählen (kompakte Liste, Suche und Filter gelten weiter, die Auswahl bleibt dabei erhalten)
   Schritt 2: Aktion wählen. Jede Aktion baut patches für patchBooks und lässt sich danach rückgängig machen. */
const picked = { on: false, ids: new Set() };
const bulk = $('#bulk');
let bulkAct = '',
  bulkForm = {},
  bulkUndo = null;
const nBooks = n => (n === 1 ? '1 Buch' : n + ' Bücher');

const pickCard = b =>
  `<button type="button" class="srow list-row prow" role="checkbox" aria-checked="${picked.ids.has(b.id)}" data-id="${esc(b.id)}"><span class="box">${picked.ids.has(b.id) ? '✓' : ''}</span>${coverHtml(b, false)}${rowInfo(b)}</button>`;
function setPicking(on) {
  picked.on = on;
  picked.ids.clear();
  document.body.classList.toggle('picking', on);
  resetGrid();
}
function togglePicked(row) {
  const id = row.dataset.id,
    on = !picked.ids.has(id);
  if (on) picked.ids.add(id);
  else picked.ids.delete(id);
  row.setAttribute('aria-checked', on);
  row.querySelector('.box').textContent = on ? '✓' : '';
  renderPickBar();
}
function renderPickBar() {
  $('#pick-start').hidden = picked.on || !books.length;
  $('#pickbar').hidden = $('#pickhead').hidden = !picked.on;
  if (!picked.on) return;
  for (const id of picked.ids) if (!bookById(id)) picked.ids.delete(id); // inzwischen gelöscht
  const n = picked.ids.size,
    shown = gridList.filter(b => picked.ids.has(b.id)).length,
    all = gridList.length > 0 && shown === gridList.length;
  $('#pick-n').textContent = n ? n + ' ausgewählt' + (n > shown ? ` (${n - shown} gerade ausgeblendet)` : '') : 'Bücher antippen';
  $('#pick-all').textContent = all ? 'Keine' : `Alle ${gridList.length}`;
  $('#pick-all').disabled = !gridList.length;
  $('#pickbar')
    .querySelectorAll('button')
    .forEach(b => (b.disabled = !n));
}
function pickAll() {
  const all = gridList.every(b => picked.ids.has(b.id));
  if (all) picked.ids.clear();
  else gridList.forEach(b => picked.ids.add(b.id));
  renderLib();
}

/* Felder zum Bearbeiten: Feld → [Name, Art] */
const BULK_FIELDS = {
  series: ['Reihe', 'text'],
  genre: ['Genre', 'genre'],
  owner: ['Gehört', 'owner'],
  location: ['Standort', 'loc'],
  condition: ['Zustand', 'cond'],
  authors: ['Autor', 'text'],
  publisher: ['Verlag', 'text'],
  year: ['Jahr', 'text'],
  lentTo: ['Verliehen an', 'text'],
  summary: ['Worum geht es?', 'area'],
  note: ['Notiz', 'area']
};
const pickedBooks = () => [...picked.ids].map(bookById).filter(Boolean);
const chip = (on, attr, text) => `<button type="button" class="chip sm ${on ? 'on' : ''}" aria-pressed="${!!on}" ${attr}>${text}</button>`;
const NONE = '-';
const locPick = v => locChips(v, 'data-bloc') + chip(v === NONE, `data-bloc="${NONE}"`, 'kein Standort');
const whoPick = () => `<label class="f">Für wen?</label><div class="chips wrap">${ownerChips(bulkForm.who, 'data-bwho')}</div>`;

function openBulk(act) {
  bulkAct = act;
  bulkUndo = null;
  bulkForm = { who: settings.me, fields: [], v: {}, read: true, list: 'wantBy', add: true, date: '', keepNo: true };
  renderBulk();
  if (!bulk.open) bulk.showModal();
}
function bulkField(k) {
  const [name, type] = BULK_FIELDS[k],
    v = bulkForm.v[k] || '';
  let html = '';
  if (type === 'owner') html = `<div class="chips wrap">${ownerChips(v, 'data-bowner')}</div>`;
  else if (type === 'loc') html = `<div class="chips wrap">${locPick(v)}</div>`;
  else if (type === 'cond') html = `<div class="chips wrap">${condChips(v)}</div>`;
  else if (type === 'genre') {
    const sel = splitNames(v);
    html = `<div class="chips wrap">${GENRES.map(g => g[0])
      .sort(coll.compare)
      .map(g => chip(sel.includes(g), `data-bgenre="${esc(g)}"`, esc(g)))
      .join('')}</div>`;
  } else if (type === 'area') html = `<textarea class="t" name="${k}" aria-label="${name}">${esc(v)}</textarea>`;
  else
    html = `<input class="t" name="${k}" aria-label="${name}" value="${esc(v)}" autocomplete="off" ${k === 'year' ? 'inputmode="numeric"' : ''} ${k === 'series' ? 'list="bulk-series"' : ''}>`;
  if (k === 'series') {
    const names = [...new Set(books.map(b => (b.series ? seriesOf(b).name : '')).filter(Boolean))].sort(coll.compare);
    html += `<datalist id="bulk-series">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
    const n = pickedBooks().filter(b => (seriesOf(b) || {}).no).length;
    if (n)
      html += `<label class="switch"><input type="checkbox" id="bulk-no" ${bulkForm.keepNo ? 'checked' : ''}> Bandnummern behalten (bei ${nBooks(n).replace('Bücher', 'Büchern')} bekannt)</label>`;
  }
  return `<label class="f">${name}</label>${html}`;
}
function renderBulk() {
  const n = pickedBooks().length,
    f = bulkForm,
    titles = { edit: 'Bearbeiten', read: 'Gelesen', list: 'Auf eine Liste', move: 'Verschieben' };
  let body = '',
    label = 'Ändern',
    ready = true;
  if (bulkAct === 'edit') {
    body = `<label class="f">Welche Felder?</label><div class="chips wrap">${Object.entries(BULK_FIELDS)
      .map(([k, [name]]) => chip(f.fields.includes(k), `data-bfield="${k}"`, name))
      .join('')}</div>${f.fields.map(bulkField).join('')}
      ${f.fields.length ? '<p class="hint">Der Wert ersetzt bei allen ausgewählten Büchern, was dort bisher steht. Ein leeres Feld löscht den Eintrag.</p>' : ''}`;
    ready = f.fields.length > 0;
  } else if (bulkAct === 'move') {
    body = `<label class="f">Wohin?</label><div class="chips wrap">${locPick(f.v.location || '')}</div>`;
    label = 'Verschieben';
    ready = !!f.v.location;
  } else if (bulkAct === 'read') {
    body = `<div class="seg wide" style="margin-top:12px"><button type="button" data-bread="1" class="${f.read ? 'on' : ''}" aria-pressed="${f.read}">Gelesen</button><button type="button" data-bread="" class="${f.read ? '' : 'on'}" aria-pressed="${!f.read}">Ungelesen</button></div>${whoPick()}
      ${f.read ? `<label class="f">Gelesen am (kann leer bleiben)</label><input class="t" type="date" name="date" value="${esc(f.date)}">` : '<p class="hint">Entfernt auch das Datum bei „Gelesen am“. Sterne und Meinung bleiben.</p>'}`;
    ready = !!f.who;
  } else if (bulkAct === 'list') {
    body = `<label class="f">Welche Liste?</label><div class="chips wrap">${chip(f.list === 'wantBy', 'data-blist="wantBy"', '🔖 Will ich lesen')}${chip(f.list === 'readingBy', 'data-blist="readingBy"', '📖 Lese ich gerade')}</div>${whoPick()}
      <div class="seg wide" style="margin-top:14px"><button type="button" data-badd="1" class="${f.add ? 'on' : ''}" aria-pressed="${f.add}">Dazu</button><button type="button" data-badd="" class="${f.add ? '' : 'on'}" aria-pressed="${!f.add}">Herunter</button></div>`;
    ready = !!f.who;
  }
  $('#bulk-body').innerHTML =
    `<h2 id="bulk-title" style="margin:0">${titles[bulkAct]}</h2><p class="muted small" style="margin:2px 0 0">${nBooks(n)} ausgewählt</p>${body}
    <div class="dfoot"><button type="button" class="btn ghost" data-close>Abbrechen</button><button type="button" class="btn" id="bulk-go" ${ready && n ? '' : 'disabled'}>${nBooks(n)} ${label.toLowerCase()}</button></div>`;
}
function collectBulk() {
  bulk.querySelectorAll('[name]').forEach(i => {
    if (i.name === 'date') bulkForm.date = i.value;
    else bulkForm.v[i.name] = i.value.trim();
  });
  if ($('#bulk-no')) bulkForm.keepNo = $('#bulk-no').checked;
}
function bulkPatch(b) {
  const f = bulkForm,
    p = {},
    who = f.who;
  if (bulkAct === 'move') p.location = f.v.location === NONE ? '' : f.v.location;
  if (bulkAct === 'edit')
    for (const k of f.fields) {
      p[k] = f.v[k] === NONE ? '' : f.v[k] || '';
      if (k === 'series' && p[k] && f.keepNo) {
        const no = (seriesOf(b) || {}).no;
        if (no) p[k] += ', Band ' + no;
      }
      if (k === 'lentTo') p.lentOn = p[k] ? localDay() : '';
    }
  if (bulkAct === 'read') {
    p.readBy = f.read ? joinNames([...splitNames(b.readBy), who]) : dropName(b.readBy, who);
    if (f.read) for (const k of ['wantBy', 'readingBy']) p[k] = dropName(b[k], who);
    if (!f.read || f.date) p['done@' + who] = f.read ? f.date : '';
  }
  if (bulkAct === 'list') {
    p[f.list] = f.add ? joinNames([...splitNames(b[f.list]), who]) : dropName(b[f.list], who);
    if (f.add && f.list === 'readingBy') p.wantBy = dropName(b.wantBy, who);
  }
  return p;
}
async function applyBulk() {
  collectBulk();
  const before = [],
    patches = [];
  for (const b of pickedBooks()) {
    const p = bulkPatch(b),
      keys = Object.keys(p).filter(k => (b[k] || '') !== (p[k] || ''));
    if (!keys.length) continue;
    patches.push({ id: b.id, ...p });
    before.push({ id: b.id, ...Object.fromEntries(keys.map(k => [k, b[k] || ''])) });
  }
  if (patches.length) await patchBooks(patches);
  bulkDone(patches.length ? nBooks(patches.length) + ' geändert' : 'Es war schon alles so', patches.length ? () => patchBooks(before) : null);
}
async function deletePicked() {
  const list = pickedBooks().map(b => ({ ...b }));
  if (!adminMode || !list.length || !confirm(`${nBooks(list.length)} wirklich löschen?`)) return;
  for (const b of list) await removeBook(b.id);
  afterChange();
  bulkDone(nBooks(list.length) + ' gelöscht', () => saveMany(list));
}
function bulkDone(text, undo) {
  bulkUndo = undo;
  $('#bulk-body').innerHTML = `<h2 id="bulk-title" style="margin:0" role="status">✓ ${text}</h2>
    <div class="row" style="margin-top:16px">${undo ? '<button type="button" class="btn ghost" id="bulk-undo">Rückgängig</button>' : ''}<button type="button" class="btn ghost" data-close>Weiter auswählen</button><button type="button" class="btn" id="bulk-end">Fertig</button></div>`;
  if (!bulk.open) bulk.showModal();
}
function bindBulk() {
  new ResizeObserver(() => document.documentElement.style.setProperty('--hdrh', $('header').offsetHeight + 'px')).observe($('header'));
  $('#pick-start').addEventListener('click', () => setPicking(true));
  $('#pick-cancel').addEventListener('click', () => setPicking(false));
  $('#pick-all').addEventListener('click', pickAll);
  $('#pickbar').addEventListener('click', e => {
    const b = e.target.closest('[data-bulk]');
    if (!b) return;
    if (b.dataset.bulk === 'delete') deletePicked();
    else openBulk(b.dataset.bulk);
  });
  bulk.addEventListener('click', async e => {
    if (e.target === bulk || e.target.closest('[data-close]')) return bulk.close();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'bulk-go') {
      b.disabled = true;
      return applyBulk();
    }
    if (b.id === 'bulk-end') {
      bulk.close();
      return setPicking(false);
    }
    if (b.id === 'bulk-undo') {
      b.disabled = true;
      await bulkUndo();
      bulk.close();
      return toast('Rückgängig gemacht');
    }
    collectBulk();
    const d = b.dataset,
      f = bulkForm,
      flip = (k, v) => (f.v[k] = f.v[k] === v ? '' : v);
    if (d.bfield) f.fields = f.fields.includes(d.bfield) ? f.fields.filter(k => k !== d.bfield) : [...f.fields, d.bfield];
    else if (d.bowner) flip('owner', d.bowner);
    else if (d.bloc) flip('location', d.bloc);
    else if (d.scond) flip('condition', d.scond);
    else if (d.bgenre) f.v.genre = toggleName(f.v.genre, d.bgenre);
    else if (d.bwho) f.who = d.bwho;
    else if (d.blist) f.list = d.blist;
    else if ('bread' in d) f.read = !!d.bread;
    else if ('badd' in d) f.add = !!d.badd;
    else return;
    renderBulk();
    if (d.bfield && f.fields.includes(d.bfield)) (bulk.querySelector(`[name=${d.bfield}]`) || b).focus();
  });
}
