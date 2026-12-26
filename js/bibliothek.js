'use strict';
/* ---------- Darstellung ---------- */
const newFilters = (groups = GROUPS) => Object.fromEntries(Object.keys(groups).map(k => [k, { not: false, v: [] }]));
/* Filter: je Gruppe mehrere Werte, als „nur“ (einer davon trifft zu) oder „nicht“ (keiner davon); '-' = ohne Angabe */
const MARKS = {
  want: '🔖 Will ich lesen',
  reading: '📖 Lese ich gerade',
  love: '★ Lieblinge',
  read: '✓ Gelesen',
  unread: '○ Ungelesen',
  lent: 'Verliehen'
};
const byCond = list => (a, b) => list.findIndex(c => c[0] === a) - list.findIndex(c => c[0] === b);
const GROUPS = {
  owner: { title: 'Gehört', always: true, none: 'ohne Besitzer', base: () => ownerNames().filter(Boolean), of: b => [b.owner || '-'] },
  mark: {
    title: 'Meine Listen',
    always: true,
    base: () => Object.keys(MARKS),
    of: b =>
      [
        mine(b, 'wantBy') && 'want',
        mine(b, 'readingBy') && 'reading',
        rating(b) >= 4 && 'love',
        readByMe(b) ? 'read' : 'unread',
        b.lentTo && 'lent'
      ].filter(Boolean)
  },
  loc: { title: 'Standort', always: true, none: 'ohne Standort', base: () => settings.locations, of: b => [b.location || '-'] },
  genre: {
    title: 'Genre',
    none: 'ohne Genre',
    always: true,
    sort: (a, b) => a.localeCompare(b, 'de'),
    base: () => [],
    of: b => {
      const g = splitNames(b.genre);
      return g.length ? g : ['-'];
    }
  },
  cond: { title: 'Zustand', none: 'ohne Zustand', base: () => [], of: b => [b.condition || '-'], sort: byCond(CONDITIONS) }
};
const state = { q: '', sort: 'added', f: newFilters() };
const SORTS = [
  ['added', 'Neueste'],
  ['title', 'Titel'],
  ['author', 'Autor'],
  ['rating', 'Bewertung']
];
// Beschreibung einer Sammlung für Suche und Filter; die Kunst hat ihre eigene (ARTS in kunst.js)
const LIB = {
  state,
  groups: GROUPS,
  sorts: SORTS,
  marks: MARKS,
  items: () => books,
  count: n => (n === 1 ? '1 Buch' : n + ' Bücher'),
  text: b => [
    b.title,
    b.authors,
    b.isbn,
    b.publisher,
    b.note,
    b.location,
    b.lentTo,
    b.readBy ? 'gelesen ' + b.readBy : 'ungelesen',
    mine(b, 'wantBy') ? 'leseliste' : '',
    b.genre,
    b.series,
    b.condition,
    b.summary,
    pf(b, 'review')
  ]
};
const fName = (k, v, L = LIB) => (v === '-' ? L.groups[k].none : k === 'mark' ? L.marks[v] : v);
const fCount = (L = LIB) => Object.values(L.state.f).reduce((n, f) => n + f.v.length, 0);
function fOk(k, b, L = LIB) {
  const f = L.state.f[k];
  if (!f.v.length) return true;
  const has = L.groups[k].of(b);
  return f.not ? !f.v.some(x => has.includes(x)) : k === 'mark' ? f.v.every(x => has.includes(x)) : f.v.some(x => has.includes(x)); // Listen müssen alle zutreffen
}
function libList(skip, L = LIB) {
  // alle Filter außer „skip“
  const q = L.state.q.trim().toLowerCase();
  return L.items().filter(b => Object.keys(L.groups).every(k => k === skip || fOk(k, b, L)) && (!q || L.text(b).join(' ').toLowerCase().includes(q)));
}
function fOptions(k, L = LIB) {
  // Zahlen passend zu den übrigen Filtern, z. B. nur Sanjas Bücher
  const g = L.groups[k],
    n = {},
    all = new Set(g.base());
  L.state.f[k].v.forEach(x => all.add(x));
  L.items().forEach(b => g.of(b).forEach(x => all.add(x)));
  libList(k, L).forEach(b => g.of(b).forEach(x => (n[x] = (n[x] || 0) + 1)));
  const o = [...all].filter(x => x !== '-');
  if (g.sort) o.sort(g.sort);
  if (all.has('-')) o.push('-');
  return o.map(v => [v, n[v] || 0]);
}
function toggleFilter(k, v, L = LIB) {
  const f = L.state.f[k],
    on = f.v.includes(v);
  f.v = on ? f.v.filter(x => x !== v) : [...f.v, v];
  if (!on && k === 'mark' && !f.not && (v === 'read' || v === 'unread')) f.v = f.v.filter(x => x === v || (x !== 'read' && x !== 'unread'));
  if (!f.v.length) f.not = false;
}
// Werte entfernen, die es nicht mehr gibt (z. B. umbenannter Standort)
function pruneFilters(L = LIB) {
  for (const k in L.groups) {
    const f = L.state.f[k];
    if (!f.v.length) continue;
    const known = new Set([...L.groups[k].base(), ...L.items().flatMap(L.groups[k].of)]);
    f.v = f.v.filter(x => known.has(x));
    if (!f.v.length) f.not = false;
  }
}
const activeFilters = (L = LIB) => Object.keys(L.groups).flatMap(k => L.state.f[k].v.map(v => [k, v]));
const activeHtml = (L = LIB) =>
  activeFilters(L)
    .map(
      ([k, v]) =>
        `<button type="button" class="chip" data-g="${k}" data-v="${esc(v)}" aria-label="Filter ${esc(fName(k, v, L))} entfernen">${L.state.f[k].not ? 'nicht ' : ''}${esc(fName(k, v, L))} <span aria-hidden="true">✕</span></button>`
    )
    .join('') + (fCount(L) > 1 ? '<button type="button" class="chip plain" data-clear>Zurücksetzen</button>' : '');
function renderFilters(L = LIB) {
  const cnt = libList('', L).length;
  const group = k => {
    const f = L.state.f[k],
      o = fOptions(k, L),
      title = L.groups[k].title;
    if (o.length < 2 && !L.groups[k].always) return '';
    return `<section class="fgroup"><div class="fhead"><h3>${title}</h3><div class="seg" role="group" aria-label="${title}: nur oder nicht"><button type="button" class="${f.not ? '' : 'on'}" data-g="${k}" data-not="0" aria-pressed="${!f.not}">nur</button><button type="button" class="${f.not ? 'on' : ''}" data-g="${k}" data-not="1" aria-pressed="${f.not}">nicht</button></div></div>
      <div class="chips wrap">${o
        .map(([v, n]) => {
          const on = f.v.includes(v);
          return `<button type="button" class="chip ${on ? 'on' + (f.not ? ' off' : '') : ''}${n ? '' : ' zero'}" data-g="${k}" data-v="${esc(v)}" aria-pressed="${on}">${k === 'owner' && v !== '-' ? `<span class="dot" style="background:${ownerColor(v)}"></span>` : ''}${esc(fName(k, v, L))} <span class="n">${n}</span></button>`;
        })
        .join('')}</div></section>`;
  };
  $('#pick-body').innerHTML = `<h2 id="pick-title" style="margin:0 0 8px">Filtern und sortieren</h2>
    <section class="fgroup"><div class="fhead"><h3>Sortieren</h3></div><div class="chips wrap">${L.sorts.map(([v, t]) => `<button type="button" class="chip ${L.state.sort === v ? 'on' : ''}" data-sort="${v}" aria-pressed="${L.state.sort === v}">${t}</button>`).join('')}</div></section>
    ${Object.keys(L.groups).map(group).join('')}
    <div id="pick-foot" class="dfoot"><button type="button" class="btn ghost" data-clear ${fCount(L) ? '' : 'disabled'}>Zurücksetzen</button><button type="button" class="btn" data-done>${L.count(cnt)} anzeigen</button></div>`;
}
const firstAuthor = a =>
  String(a || '')
    .split(/[,;]/)[0]
    .trim();
function lastName(a) {
  const f = String(a || '').split(';')[0];
  if (f.includes(',') && f.split(',').length === 2 && !/\s/.test(f.split(',')[0].trim())) return f.split(',')[0].trim();
  const w = firstAuthor(a).split(/\s+/);
  return w[w.length - 1] || '';
}
function coverHtml(b, tag = true) {
  const src = b.photo || b.cover;
  const col = ownerColor(b.owner);
  return (
    `<div class="cover"><div class="ph" style="background:linear-gradient(140deg,${shade(col, -0.15)},${shade(col, -0.5)})"><span>${esc(b.title || 'Ohne Titel')}</span><small>${esc(firstAuthor(b.authors))}</small></div>` +
    (src ? `<img loading="lazy" src="${esc(src)}" alt="">` : '') +
    (b.lentTo ? '<span class="lent">verliehen</span>' : '') +
    (tag && readByMe(b) ? '<span class="readmark" title="von mir gelesen">✓</span>' : '') +
    (tag && (mine(b, 'readingBy') || mine(b, 'wantBy') || rating(b))
      ? '<span class="flags">' +
        (mine(b, 'readingBy') ? '<span class="flag reading" title="lese ich gerade">📖</span>' : '') +
        (mine(b, 'wantBy') ? '<span class="flag want" title="will ich lesen">🔖</span>' : '') +
        (rating(b) ? `<span class="flag rate" title="${rating(b)} von 5 Sternen">★${rating(b)}</span>` : '') +
        '</span>'
      : '') +
    (tag && b.owner ? `<span class="owner-tag" style="background:${shade(col, -0.15)}">${esc(b.owner)}</span>` : '') +
    '</div>'
  );
}
function ownerNames() {
  const names = settings.owners.map(o => o.name);
  [...books, ...art].forEach(b => {
    if (b.owner && !names.includes(b.owner)) names.push(b.owner);
  });
  return names;
}
/* Lange Listen stückweise: zuerst ein paar Reihen, beim Scrollen der Rest */
const GRID_STEP = 120;
let gridList = [],
  gridShown = GRID_STEP;
const asList = () => picked.on || settings.view === 'list';
const rowInfo = b =>
  `<span class="info"><span class="btitle">${esc(b.title || 'Ohne Titel')}</span><span class="bauthor">${esc([b.authors, b.series].filter(Boolean).join(' · '))}</span><span class="bauthor">${esc([b.owner, b.location].filter(Boolean).join(' · '))}</span></span>`;
const rowMarks = b =>
  [b.lentTo && 'verliehen', mine(b, 'readingBy') && '📖', mine(b, 'wantBy') && '🔖', rating(b) && '★' + rating(b), readByMe(b) && '✓']
    .filter(Boolean)
    .join(' ');
const bookRow = b =>
  `<div class="list-row brow" data-id="${esc(b.id)}">${coverHtml(b, false)}${rowInfo(b)}<span class="muted small marks">${rowMarks(b)}</span></div>`;
const gridCard = b =>
  picked.on
    ? pickCard(b)
    : asList()
      ? bookRow(b)
      : `<div class="book" data-id="${esc(b.id)}">${coverHtml(b)}<div class="btitle">${esc(b.title || 'Ohne Titel')}</div><div class="bauthor">${esc(b.authors)}</div></div>`;
function fillGrid() {
  $('#grid').className = asList() ? '' : 'grid';
  $('#grid').innerHTML = gridList.slice(0, gridShown).map(gridCard).join('');
  $('#grid-more').hidden = gridShown >= gridList.length;
}
function growGrid() {
  if (gridShown >= gridList.length) return;
  $('#grid').insertAdjacentHTML(
    'beforeend',
    gridList
      .slice(gridShown, gridShown + GRID_STEP)
      .map(gridCard)
      .join('')
  );
  gridShown += GRID_STEP;
  $('#grid-more').hidden = gridShown >= gridList.length;
}
function resetGrid() {
  gridShown = GRID_STEP;
  renderLib();
  window.scrollTo(0, 0);
} // nach Suche, Filter oder Sortierung
function renderLib() {
  if (settings.mode !== 'art') $('#count').textContent = LIB.count(books.length);
  const counts = {};
  books.forEach(b => (counts[b.owner] = (counts[b.owner] || 0) + 1));
  const nWant = books.filter(b => mine(b, 'wantBy')).length,
    nLove = books.filter(b => rating(b) >= 4).length,
    nUnread = books.filter(b => !readByMe(b)).length;
  pruneFilters();
  const nf = fCount(),
    only = (k, v) => !state.f[k].not && state.f[k].v.length === 1 && state.f[k].v[0] === v;
  const quick = (l, n) =>
    `<button class="chip list ${!state.f.mark.not && state.f.mark.v.includes(l) ? 'on' : ''}" data-l="${l}">${MARKS[l]} <span class="n">${n}</span></button>`;
  $('#owner-filter').innerHTML =
    `<button class="chip ${nf ? '' : 'on'}" data-f="">Alle <span class="n">${books.length}</span></button>` +
    quick('want', nWant) +
    quick('love', nLove) +
    quick('unread', nUnread) +
    '<span class="sep"></span>' +
    ownerNames()
      .map(
        n =>
          `<button class="chip ${only('owner', n) ? 'on' : ''}" data-f="${esc(n)}"><span class="dot" style="background:${ownerColor(n)}"></span>${esc(n)} <span class="n">${counts[n] || 0}</span></button>`
      )
      .join('');
  $('#filtern').textContent = nf;
  $('#filtern').hidden = !nf;
  $('#filterbtn').classList.toggle('on', nf > 0);
  $('#filterbtn').setAttribute('aria-label', nf ? `Filter, ${nf} aktiv` : 'Filter');
  const act = activeFilters(),
    plain = nf === 1 && !state.f[act[0][0]].not && (act[0][0] === 'owner' || ['want', 'love', 'unread'].includes(act[0][1]));
  $('#activef').hidden = !nf || plain;
  $('#activef').innerHTML = activeHtml();
  const list = libList();
  if (state.sort === 'title') list.sort((a, b) => coll.compare(a.title, b.title));
  else if (state.sort === 'author') list.sort((a, b) => coll.compare(lastName(a.authors), lastName(b.authors)) || coll.compare(a.title, b.title));
  else if (state.sort === 'rating') list.sort((a, b) => rating(b) - rating(a) || coll.compare(a.title, b.title));
  else list.sort((a, b) => String(b.added).localeCompare(String(a.added)));
  const filtered = state.q || nf,
    lone = nf === 1 && !state.q && only('mark', act[0][1]) ? act[0][1] : '';
  $('#resultcount').textContent = filtered && books.length ? `${list.length} von ${books.length} Büchern` : '';
  const g = $('#grid');
  if (!books.length) {
    g.innerHTML =
      '<div class="empty" style="grid-column:1/-1"><div class="big">Noch keine Bücher</div>Tippe unten auf „Scannen“ und halte die Kamera auf den ISBN-Barcode.</div>';
  } else if (!list.length) {
    g.innerHTML =
      '<div class="empty" style="grid-column:1/-1">' +
      (lone === 'want' || lone === 'love'
        ? lone === 'want'
          ? 'Deine Leseliste ist leer.<br>Öffne ein Buch und tippe auf „🔖 Will ich lesen“.'
          : 'Noch keine Lieblinge.<br>Hier erscheinen Bücher, denen du 4 oder 5 Sterne gibst.'
        : 'Nichts gefunden.') +
      '</div>';
  } else {
    gridList = list;
    fillGrid();
    renderPickBar();
    return renderStatus();
  }
  gridList = [];
  $('#grid-more').hidden = true;
  renderPickBar();
  renderStatus();
}
function renderRecent() {
  const list = [...books].sort((a, b) => String(b.added).localeCompare(String(a.added))).slice(0, 6);
  $('#recent').innerHTML = list.length
    ? list
        .map(
          b =>
            `<div class="list-row" data-id="${esc(b.id)}">${coverHtml(b, false)}<div class="info"><div class="btitle" style="margin:0">${esc(b.title || 'Ohne Titel')}</div><div class="bauthor">${esc(b.authors)}</div></div><span class="dot" style="background:${ownerColor(b.owner)}"></span><span class="small muted">${esc(b.owner)}</span></div>`
        )
        .join('')
    : '<p class="muted">Noch nichts erfasst.</p>';
}
function locChips(selected, attr) {
  const list = [...settings.locations];
  if (selected && !list.includes(selected)) list.push(selected);
  return list.map(n => `<button type="button" class="chip sm ${selected === n ? 'on' : ''}" ${attr}="${esc(n)}">${esc(n)}</button>`).join('');
}
function readChips(val, attr) {
  const sel = splitNames(val);
  return ownerNames()
    .map(
      n => `<button type="button" class="chip sm ${sel.includes(n) ? 'on' : ''}" ${attr}="${esc(n)}">${sel.includes(n) ? '✓ ' : ''}${esc(n)}</button>`
    )
    .join('');
}
function readText(val) {
  const a = splitNames(val);
  return a.length ? '✓ gelesen: ' + a.join(', ') : 'ungelesen';
}
function ownerChips(selected, attr) {
  return ownerNames()
    .map(
      n =>
        `<button type="button" class="chip ${selected === n ? 'on' : ''}" ${attr}="${esc(n)}"><span class="dot" style="background:${ownerColor(n)}"></span>${esc(n)}</button>`
    )
    .join('');
}
