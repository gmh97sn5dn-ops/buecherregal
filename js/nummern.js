'use strict';
/* ---------- Schnelleingabe und Reihen abhaken ---------- */
const presetHtml = () =>
  `<div class="plabel">Gehört</div><div class="chips wrap">${ownerChips(settings.currentOwner, 'data-downer')}</div><div class="plabel">Standort</div><div class="chips wrap">${locChips(settings.currentLocation, 'data-dloc')}</div>`;
function presetClick(e) {
  const o = e.target.closest('[data-downer]'),
    l = e.target.closest('[data-dloc]');
  if (!o && !l) return false;
  if (o) settings.currentOwner = o.dataset.downer;
  else settings.currentLocation = settings.currentLocation === l.dataset.dloc ? '' : l.dataset.dloc;
  saveSettings();
  renderScanOwners();
  return true;
}
function openTool(d) {
  Scanner.stop();
  d.showModal();
}
for (const id of ['#quick', '#series']) {
  $(id).addEventListener('click', e => {
    if (e.target === $(id) || e.target.closest('[data-close]')) $(id).close();
  });
  $(id).addEventListener('close', () => {
    if (currentTab === 'scan') Scanner.start();
  });
}
/* Nummern tippen: Anfang bleibt stehen, Prüfziffer wird berechnet, Suche startet von selbst */
const PREFIXES = ['97883237', '978837123'];
const prefixes = () => [...PREFIXES, ...(settings.prefixes || [])];
const prettyPrefix = p =>
  p.slice(0, 3) + '-' + (/^97883/.test(p) ? '83' + (p.length > 5 ? '-' + p.slice(5) : '') : p.slice(3, 4) + (p.length > 4 ? '-' + p.slice(4) : ''));
let qPrefix = '',
  qItems = [],
  qDone = 0,
  qSeq = 0;
function renderQuick() {
  if (!prefixes().includes(qPrefix)) qPrefix = settings.lastPrefix && prefixes().includes(settings.lastPrefix) ? settings.lastPrefix : PREFIXES[0];
  const need = 12 - qPrefix.length;
  $('#quick-body').innerHTML = `<h2 id="quick-title" style="margin:0 0 4px">Nummern schnell tippen</h2>
    <p class="muted small" style="margin:0">Nur die ${need} Ziffern nach dem Anfang tippen. Die Prüfziffer rechnet die App aus, dann sucht und speichert sie von selbst.</p>
    <div class="plabel">Anfang der Nummer</div><div class="chips wrap">${prefixes()
      .map(p => `<button type="button" class="chip ${p === qPrefix ? 'on' : ''}" data-prefix="${p}">${prettyPrefix(p)}</button>`)
      .join('')}<button type="button" class="chip" data-newprefix>+ anderer</button></div>
    <div class="qrow"><label for="quick-in">${prettyPrefix(qPrefix)}-</label><input id="quick-in" inputmode="numeric" autocomplete="off" placeholder="${'·'.repeat(need)}" aria-label="Die nächsten ${need} Ziffern"><span>-</span><span class="chk" id="quick-chk" aria-live="polite">?</span></div>
    <p class="muted small" style="margin:0 0 6px">Die Ziffer rechts muss mit der letzten Ziffer im Buch übereinstimmen.</p>
    <details class="presets"><summary><span>Speichern für <b id="quick-for"></b></span></summary><div id="quick-preset"></div></details>
    <div id="quick-list"></div>
    <div class="row" style="margin-top:14px"><button type="button" class="btn sec" data-close>Fertig</button></div>`;
  renderQuickFor();
  renderQuickList();
}
function renderQuickFor() {
  $('#quick-for').textContent = settings.currentOwner + (settings.currentLocation ? ' · ' + settings.currentLocation : '');
  $('#quick-preset').innerHTML = presetHtml();
}
function renderQuickList() {
  const el = $('#quick-list');
  if (!el) return;
  el.innerHTML = qItems
    .map(
      q => `<div class="qitem"><span class="m ${q.st === 'ok' ? 'ok' : ''}">${{ load: '…', ok: '✓', dup: '=', none: '?' }[q.st]}</span><div><b>${esc(q.st === 'none' ? 'Nicht gefunden' : q.title || q.isbn)}</b><div class="muted small">${esc([q.st === 'dup' ? 'schon da: ' + q.where : '', q.year, q.isbn].filter(Boolean).join(' · '))}</div>
    ${q.st === 'load' ? '' : `<div class="row" style="margin-top:6px">${q.st === 'ok' ? `<button type="button" class="btn ghost sm" data-q="undo" data-id="${q.n}">Rückgängig</button><button type="button" class="btn ghost sm" data-q="edit" data-id="${q.n}">Bearbeiten</button>${altHtml(q)}` : q.st === 'dup' ? `<button type="button" class="btn ghost sm" data-q="again" data-id="${q.n}">Zweites Exemplar hinzufügen</button>${altHtml(q)}<button type="button" class="btn ghost sm" data-q="other" data-id="${q.n}">Anderer Titel</button>` : `<button type="button" class="btn sec sm" data-q="hand" data-id="${q.n}">Titel selbst eintragen</button>`}</div>`}</div></div>`
    )
    .join('');
}
// Der Klub hat manche Nummern zweimal vergeben: die anderen Titel zur Auswahl anbieten
const altHtml = q =>
  (q.alts || [])
    .map((r, i) => `<button type="button" class="btn sec sm" data-q="alt" data-alt="${i}" data-id="${q.n}">Es ist „${esc(r.title)}“</button>`)
    .join('');
async function quickAdd(isbn) {
  const q = { n: ++qSeq, isbn, st: 'load', b: { ...blankBook(), isbn } };
  qItems.unshift(q);
  renderQuickList();
  let info = null;
  try {
    info = await lookup(isbn);
  } catch (e) {}
  if (info) Object.assign(q.b, info);
  q.title = q.b.title;
  q.year = q.b.year;
  if (q.b.title) q.alts = (await loadSeries().catch(() => [])).filter(r => r.isbn === isbn && !sameTitle(r.title, q.b.title));
  const have = findMatches(q.b),
    d = have.find(x => x.isbn === isbn) || have[0];
  if (!q.b.title) q.st = 'none';
  else if (d) {
    q.st = 'dup';
    q.where = [d.owner, d.location].filter(Boolean).join(', ') + (d.isbn && d.isbn !== isbn ? ` (gleicher Titel, aber ISBN ${d.isbn})` : '');
  } else {
    q.b = await saveBook(q.b);
    q.st = 'ok';
  }
  renderQuickList();
  renderRecent();
}
$('#quick').addEventListener('input', e => {
  if (e.target.id !== 'quick-in') return;
  const inp = e.target,
    need = 12 - qPrefix.length;
  let v = inp.value.replace(/\D/g, '');
  if (Date.now() - qDone < 1500 && v.length === 1) {
    inp.value = '';
    return;
  } // versehentlich mitgetippte Prüfziffer
  if (v.startsWith(qPrefix)) v = v.slice(qPrefix.length);
  v = v.slice(0, need);
  inp.value = v;
  if (v.length < need) {
    $('#quick-chk').textContent = '?';
    return;
  }
  const b = qPrefix + v,
    isbn = b + check13(b);
  $('#quick-chk').textContent = isbn[12];
  inp.value = '';
  inp.placeholder = v;
  qDone = Date.now();
  beep();
  quickAdd(isbn);
});
$('#quick').addEventListener('click', async e => {
  if (presetClick(e)) {
    renderQuickFor();
    return;
  }
  const p = e.target.closest('[data-prefix]'),
    a = e.target.closest('[data-q]');
  if (p) {
    qPrefix = settings.lastPrefix = p.dataset.prefix;
    saveSettings();
    renderQuick();
    $('#quick-in').focus();
    return;
  }
  if (e.target.closest('[data-newprefix]')) {
    let v = cleanIsbn(prompt('Anfang der ISBN, z. B. 978-83-7278 oder 83-7278') || '');
    if (!v) return;
    if (!/^97[89]/.test(v)) v = '978' + v;
    if (!/^\d{5,11}$/.test(v)) {
      toast('Bitte 2 bis 8 Ziffern nach der 978 eingeben');
      return;
    }
    if (!prefixes().includes(v)) settings.prefixes = [...(settings.prefixes || []), v];
    qPrefix = settings.lastPrefix = v;
    saveSettings();
    renderQuick();
    $('#quick-in').focus();
    return;
  }
  if (!a) return;
  const q = qItems.find(x => String(x.n) === a.dataset.id);
  if (!q) return;
  if (a.dataset.q === 'undo') {
    await deleteBook(q.b.id);
    qItems = qItems.filter(x => x !== q);
    renderQuickList();
    renderRecent();
  } else if (a.dataset.q === 'alt') {
    const r = q.alts[a.dataset.alt],
      neu = { ...blankBook(), ...rowToBook(r) },
      wrong = q.st === 'ok' ? q.b : null;
    const have = books.find(b => b.isbn === r.isbn && sameTitle(b.title, r.title));
    if (have && !confirm(`„${have.title}“ habt ihr schon (${[have.owner, have.location].filter(Boolean).join(', ')}). Zweites Exemplar hinzufügen?`))
      return;
    q.b = await saveBook(neu);
    if (wrong) await deleteBook(wrong.id);
    Object.assign(q, { st: 'ok', title: r.title, year: r.year, alts: [] });
    renderQuickList();
    renderRecent();
  } else if (a.dataset.q === 'again') {
    q.b = await saveBook(q.b);
    q.st = 'ok';
    renderQuickList();
    renderRecent();
  } else {
    const isNew = a.dataset.q !== 'edit';
    if (a.dataset.q === 'other') q.b = { ...blankBook(), isbn: q.isbn };
    qItems = qItems.filter(x => x !== q);
    $('#quick').close();
    openSheet(isNew ? q.b : bookById(q.b.id) || q.b, isNew);
  }
});
/* Reihe abhaken: Liste aus dem polnischen Katalog (pl/liste-….txt) */
const SERIES = { file: 'pl/liste-disney-klub.txt', name: 'Klub Książek Disneya', genre: 'Kinder & Jugend' };
let sRows = null,
  sSel = new Set(),
  sQ = '';
const shared = r => sRows.some(x => x !== r && x.isbn === r.isbn); // dieselbe ISBN für zwei verschiedene Bücher
const sOwned = r =>
  books.find(
    b =>
      (r.isbn && b.isbn === r.isbn && (!shared(r) || sameTitle(b.title, r.title))) ||
      (!r.isbn && nrm(b.title) === nrm(r.title) && nrm(b.series).includes('disney'))
  );
function renderSeriesRows() {
  const q = nrm(sQ),
    list = sRows.filter(r => !q || nrm(r.title + ' ' + r.year + ' ' + r.isbn).includes(q));
  $('#series-rows').innerHTML =
    list
      .map(r => {
        const o = sOwned(r),
          on = sSel.has(r.k);
        return `<button type="button" class="srow" role="checkbox" aria-checked="${!!o || on}" data-k="${r.k}" ${o ? 'disabled' : ''}><span class="box">${o || on ? '✓' : ''}</span><span><b>${esc(r.title)}</b><span class="muted small" style="display:block">${esc([o ? 'schon da: ' + [o.owner, o.location].filter(Boolean).join(', ') : '', r.year, r.isbn || 'ohne ISBN'].filter(Boolean).join(' · '))}</span></span></button>`;
      })
      .join('') || '<p class="muted">Nichts gefunden.</p>';
}
function renderSeriesFoot() {
  const n = sSel.size,
    b = $('#series-add');
  b.disabled = !n;
  b.textContent = n ? (n === 1 ? '1 Buch' : n + ' Bücher') + ' hinzufügen' : 'Bücher antippen';
  $('#series-for').textContent = settings.currentOwner + (settings.currentLocation ? ' · ' + settings.currentLocation : '');
  $('#series-preset').innerHTML = presetHtml();
}
function rowToBook(r) {
  const g = splitNames(genrePl(r.kw)).filter(x => x !== SERIES.genre && x !== 'Roman' && x !== 'Sachbuch');
  return {
    isbn: r.isbn,
    title: r.title,
    series: r.series || SERIES.name,
    authors: r.authors,
    publisher: r.publisher,
    year: r.year,
    pages: r.pages,
    genre: joinNames([SERIES.genre, ...g].slice(0, 2))
  };
}
async function loadSeries() {
  if (!sRows)
    sRows = (await fetchText(SERIES.file, 15000))
      .split('\n')
      .filter(Boolean)
      .map((l, i) => {
        const [isbn, title, series, authors, publisher, year, pages, kw] = l.split('\t');
        return {
          k: 'r' + i,
          isbn,
          title,
          series,
          authors,
          publisher: publisher.replace(/^\[?["„”]|["„”]?\]?$/g, ''),
          year,
          pages,
          kw
        };
      })
      .sort((a, b) => a.title.localeCompare(b.title, 'pl') || a.year.localeCompare(b.year));
  return sRows;
}
async function openSeries() {
  const el = $('#series-body');
  el.innerHTML = `<h2 id="series-title" style="margin:0">${SERIES.name}</h2><p class="muted">Liste wird geladen …</p>`;
  openTool($('#series'));
  try {
    await loadSeries();
  } catch (e) {
    el.innerHTML = `<h2 id="series-title" style="margin:0">${SERIES.name}</h2><p>Die Liste konnte nicht geladen werden. Bitte später noch einmal versuchen.</p><button type="button" class="btn sec" data-close>Schließen</button>`;
    return;
  }
  el.innerHTML = `<h2 id="series-title" style="margin:0 0 4px">${SERIES.name}</h2><p class="muted small" style="margin:0 0 10px">${sRows.length} Ausgaben aus dem polnischen Bibliothekskatalog. Gleiche Titel mit anderem Jahr sind Neuauflagen: Jahr oder ISBN im Buch vergleichen.</p>
    <details class="presets"><summary><span>Speichern für <b id="series-for"></b></span></summary><div id="series-preset"></div></details>
    <input id="series-q" class="search" type="search" placeholder="Titel suchen …" autocomplete="off" value="${esc(sQ)}" style="margin:10px 0"><div id="series-rows"></div>
    <div class="dfoot"><button type="button" class="btn ghost" data-close>Schließen</button><button type="button" class="btn" id="series-add"></button></div>`;
  renderSeriesRows();
  renderSeriesFoot();
}
$('#series').addEventListener('input', e => {
  if (e.target.id === 'series-q') {
    sQ = e.target.value;
    renderSeriesRows();
  }
});
$('#series').addEventListener('click', async e => {
  if (presetClick(e)) {
    renderSeriesFoot();
    return;
  }
  const r = e.target.closest('.srow');
  if (r) {
    const k = r.dataset.k,
      on = !sSel.has(k);
    if (on) sSel.add(k);
    else sSel.delete(k);
    r.setAttribute('aria-checked', on);
    r.querySelector('.box').textContent = on ? '✓' : '';
    renderSeriesFoot();
    return;
  }
  if (!e.target.closest('#series-add')) return;
  e.target.closest('#series-add').disabled = true;
  const saved = await saveMany(sRows.filter(r => sSel.has(r.k) && !sOwned(r)).map(r => ({ ...blankBook(), ...rowToBook(r) })));
  sSel = new Set();
  $('#series').close();
  toast(saved.length === 1 ? '1 Buch hinzugefügt' : saved.length + ' Bücher hinzugefügt');
  renderRecent();
  let batch = [];
  const flush = async () => {
    const x = batch.filter(p => !(bookById(p.id) || {}).cover);
    batch = [];
    if (x.length) await patchBooks(x);
  };
  for (const b of saved) {
    if (!b.isbn) continue;
    const c = await findCover(b.isbn);
    if (c) batch.push({ id: b.id, cover: c });
    if (batch.length >= 10) await flush();
  }
  await flush(); // Cover im Hintergrund
});
