'use strict';
/* ---------- Kunst: Sammlung, Listen, Stück bearbeiten ---------- */
const artDlg = $('#artsheet');
const ART_KINDS = {
  Gemälde: ['Öl', 'Acryl', 'Aquarell', 'Gouache', 'Tempera', 'Mischtechnik', 'Collage'],
  Zeichnung: ['Bleistift', 'Tusche', 'Kohle', 'Kreide', 'Pastell', 'Buntstift', 'Mischtechnik'],
  Druckgrafik: ['Lithografie', 'Radierung', 'Kupferstich', 'Holzschnitt', 'Linolschnitt', 'Siebdruck', 'Offsetdruck', 'Giclée'],
  Fotografie: ['C-Print', 'Silbergelatine', 'Pigmentdruck', 'Polaroid', 'Cyanotypie'],
  Skulptur: ['gegossen', 'geschnitzt', 'gehauen', 'modelliert', 'geschweißt'],
  Keramik: ['gedreht', 'glasiert', 'bemalt', 'Porzellan'],
  Glas: ['mundgeblasen', 'geschliffen', 'Hinterglasmalerei'],
  Textil: ['gewebt', 'geknüpft', 'gestickt', 'bedruckt'],
  Objekt: ['Assemblage', 'Installation', 'Ready-made'],
  Antiquität: ['Handarbeit', 'Intarsien', 'vergoldet', 'bemalt']
};
const FLAT = ['Leinwand', 'Malkarton', 'Holz', 'Papier', 'Karton'];
const SOLID = ['Bronze', 'Holz', 'Stein', 'Marmor', 'Gips', 'Metall', 'Glas'];
const ART_SUPPORTS = {
  Gemälde: [...FLAT, 'Metall', 'Glas'],
  Zeichnung: ['Papier', 'Bütten', 'Karton'],
  Druckgrafik: ['Papier', 'Bütten', 'Japanpapier', 'Leinwand'],
  Fotografie: ['Fotopapier', 'Barytpapier', 'Alu-Dibond', 'Acrylglas', 'Leinwand'],
  Skulptur: SOLID,
  Keramik: ['Ton', 'Steingut', 'Steinzeug', 'Porzellan'],
  Glas: ['Glas', 'Kristallglas'],
  Textil: ['Wolle', 'Seide', 'Baumwolle', 'Leinen'],
  Objekt: [...SOLID, 'Kunststoff', 'Papier'],
  Antiquität: ['Holz', 'Metall', 'Silber', 'Porzellan', 'Stein']
};
const ART_CONDITIONS = [
  ['Exzellent', 'Keine sichtbaren Schäden.'],
  ['Gut', 'Leichte Altersspuren, z. B. feine Risse oder kleine Kratzer am Rahmen.'],
  ['Beschädigt', 'Sichtbare Schäden wie Risse, Flecken oder Abplatzungen.'],
  ['Restauriert', 'Wurde fachgerecht ausgebessert.']
];
const CURRENCIES = ['EUR', 'PLN', 'CHF', 'USD', 'GBP'];
const PIC_NAMES = ['', 'Vorderseite', 'Rückseite', 'Signatur oder Detail'];
const OLD_VALUE_YEARS = 3;

const ART_MARKS = {
  novalue: 'Ohne Bewertung',
  oldvalue: `Bewertung älter als ${OLD_VALUE_YEARS} Jahre`,
  noprice: 'Ohne Kaufpreis',
  photos: 'Fotos fehlen noch',
  gaps: 'Angaben fehlen'
};
const ART_MARK_HINTS = {
  novalue: 'Für die Versicherung zählt dann höchstens der Kaufpreis.',
  oldvalue: 'Eine neue Schätzung könnte sich lohnen.',
  noprice: 'Kaufbeleg suchen und nachtragen.',
  photos: 'Weniger als drei Fotos.',
  gaps: 'Titel, Künstler/in, Technik oder Maße sind leer.'
};
function artMarks(a) {
  const v = valuations(a)[0];
  return [
    !v && 'novalue',
    v && daysSince(v.date) > OLD_VALUE_YEARS * 365.25 && 'oldvalue',
    !a.price && 'noprice',
    picIds(a).length < 3 && 'photos',
    !(a.title && a.artist && a.technique && a.height) && 'gaps'
  ].filter(Boolean);
}
const ART_GROUPS = {
  owner: { title: 'Gehört', always: true, none: 'ohne Besitzer', base: () => [], of: a => [a.owner || '-'] },
  loc: { title: 'Standort', always: true, none: 'ohne Standort', base: () => settings.locations, of: a => [a.location || '-'] },
  mark: { title: 'Listen', always: true, base: () => Object.keys(ART_MARKS), of: artMarks },
  kind: { title: 'Art', none: 'ohne Art', base: () => [], of: a => [a.kind || '-'], sort: coll.compare },
  artist: { title: 'Künstler/in', none: 'unbekannt', base: () => [], of: a => [a.artist || '-'], sort: coll.compare },
  cond: { title: 'Zustand', none: 'ohne Zustand', base: () => [], of: a => [a.condition || '-'], sort: byCond(ART_CONDITIONS) }
};
const ARTS = {
  state: { q: '', sort: 'added', f: newFilters(ART_GROUPS) },
  groups: ART_GROUPS,
  marks: ART_MARKS,
  sorts: [
    ['added', 'Neueste'],
    ['title', 'Titel'],
    ['artist', 'Künstler/in'],
    ['value', 'Wert']
  ],
  items: () => art,
  count: n => (n === 1 ? '1 Stück' : n + ' Stücke'),
  text: a => Object.keys(ART_LABELS).map(k => a[k])
};
const artMode = () => settings.mode === 'art';
const viewList = () => (artMode() ? ARTS : LIB); // welche Sammlung der Filterdialog gerade zeigt
const money = (n, cur) => {
  try {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: cur, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  } catch (e) {
    return n + ' ' + cur;
  }
};
const dayText = d => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? d.split('-').reverse().join('.') : d || '');
function sumText(list) {
  const s = {};
  for (const v of list.map(artValue)) if (v) s[v.currency] = (s[v.currency] || 0) + v.amount;
  return Object.entries(s)
    .map(([c, n]) => money(n, c))
    .join(' + ');
}

/* ---------- Umschalten zwischen Büchern und Kunst ---------- */
function setMode(mode) {
  if (picked.on) setPicking(false);
  settings.mode = mode;
  saveSettings();
  renderMode();
  renderLib();
  renderArt();
  showTab(currentTab === 'scan' ? 'lib' : currentTab);
}
function renderMode() {
  document.body.classList.toggle('art', artMode());
  document.querySelectorAll('[data-mode]').forEach(b => {
    const on = (b.dataset.mode === 'art') === artMode();
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
}

/* ---------- Sammlung ---------- */
const artImg = a => (a.thumb1 ? `<img loading="lazy" src="${esc(a.thumb1)}" alt="">` : '<span class="nopic">kein Foto</span>');
const artLine = a => [a.artist, a.year].filter(Boolean).join(', ');
const artCard = a =>
  settings.view === 'list'
    ? `<button type="button" class="list-row artrow" data-aid="${esc(a.id)}"><span class="artpic">${artImg(a)}</span><span class="info"><span class="btitle">${esc(a.title || 'Ohne Titel')}</span><span class="bauthor">${esc(artLine(a))}</span><span class="bauthor">${esc([a.owner, a.location].filter(Boolean).join(' · '))}</span></span><span class="small muted">${esc(sumText([a]))}</span></button>`
    : `<button type="button" class="artcard" data-aid="${esc(a.id)}"><span class="artpic">${artImg(a)}</span><span class="btitle">${esc(a.title || 'Ohne Titel')}</span><span class="bauthor">${esc(artLine(a))}</span><span class="bauthor"><span class="dot" style="background:${ownerColor(a.owner)}"></span> ${esc([a.owner, a.location].filter(Boolean).join(' · '))}</span></button>`;
const ART_SORTS = {
  title: (a, b) => coll.compare(a.title, b.title),
  artist: (a, b) => coll.compare(lastName(a.artist), lastName(b.artist)) || coll.compare(a.title, b.title),
  value: (a, b) => ((artValue(b) || {}).amount || 0) - ((artValue(a) || {}).amount || 0),
  added: (a, b) => String(b.added).localeCompare(String(a.added))
};
function renderArt() {
  if (!artMode()) return;
  $('#count').textContent = ARTS.count(art.length);
  pruneFilters(ARTS);
  const st = ARTS.state,
    nf = fCount(ARTS),
    list = libList('', ARTS).sort(ART_SORTS[st.sort]);
  const owners = ownerNames().filter(n => art.some(a => a.owner === n)),
    only = n => nf === 1 && !st.f.owner.not && st.f.owner.v[0] === n;
  $('#art-owners').innerHTML =
    `<button type="button" class="chip ${nf ? '' : 'on'}" data-f="">Alle <span class="n">${art.length}</span></button>` +
    owners
      .map(
        n =>
          `<button type="button" class="chip ${only(n) ? 'on' : ''}" data-f="${esc(n)}"><span class="dot" style="background:${ownerColor(n)}"></span>${esc(n)} <span class="n">${art.filter(a => a.owner === n).length}</span></button>`
      )
      .join('');
  $('#art-filtern').textContent = nf;
  $('#art-filtern').hidden = !nf;
  $('#art-filterbtn').classList.toggle('on', nf > 0);
  $('#art-filterbtn').setAttribute('aria-label', nf ? `Filter, ${nf} aktiv` : 'Filter');
  $('#art-activef').hidden = !nf || owners.some(only);
  $('#art-activef').innerHTML = activeHtml(ARTS);
  $('#art-sum').textContent = art.length
    ? [st.q || nf ? `${list.length} von ${art.length} Stücken` : '', sumText(list)].filter(Boolean).join(' · ')
    : '';
  $('#art-grid').className = settings.view === 'list' ? '' : 'artgrid';
  $('#art-grid').innerHTML =
    list.map(artCard).join('') ||
    `<div class="empty" style="grid-column:1/-1">${art.length ? 'Nichts gefunden.' : '<div class="big">Noch keine Kunst erfasst</div>Tippe unten auf „Erfassen“ und fotografiere das erste Stück.'}</div>`;
  if (currentTab === 'reading') renderArtLists();
}

/* ---------- Listen: Gesamtwert, offene Punkte, Aufteilung ---------- */
function renderArtLists() {
  const el = $('#view-artlists');
  if (!art.length) {
    el.innerHTML =
      '<div class="empty"><div class="big">Noch keine Kunst erfasst</div>Hier siehst du dann Gesamtwert, Standorte und was noch fehlt.</div>';
    return;
  }
  const row = (g, v, name, hint, list) =>
    `<button type="button" class="list-row artrow" data-g="${g}" data-v="${esc(v)}" ${list.length ? '' : 'disabled'}><span class="info"><span class="btitle">${esc(name)}</span><span class="bauthor">${esc(hint)}</span></span><b>${list.length}</b></button>`;
  const split = g => {
    const m = new Map();
    for (const a of art) for (const v of ART_GROUPS[g].of(a)) m.set(v, [...(m.get(v) || []), a]);
    return [...m]
      .sort((x, y) => y[1].length - x[1].length || coll.compare(x[0], y[0]))
      .map(([v, l]) => row(g, v, fName(g, v, ARTS), sumText(l) || 'ohne Wert', l))
      .join('');
  };
  const vals = art.map(artValue),
    bought = vals.filter(v => v && v.bought).length,
    none = vals.filter(v => !v).length;
  el.innerHTML = `<div class="filebox"><div class="big">${esc(sumText(art) || 'Noch keine Werte')}</div>${ARTS.count(art.length)}. Gezählt wird je Stück die neueste Bewertung${bought ? `, bei ${bought} mangels Bewertung der Kaufpreis` : ''}.${none ? ` ${none} ohne jede Angabe.` : ''}</div>
    <h2>Offene Punkte</h2>${Object.keys(ART_MARKS)
      .map(m =>
        row(
          'mark',
          m,
          ART_MARKS[m],
          ART_MARK_HINTS[m],
          art.filter(a => artMarks(a).includes(m))
        )
      )
      .join('')}
    <h2>Nach Standort</h2>${split('loc')}<h2>Nach Person</h2>${split('owner')}<h2>Nach Künstler/in</h2>${split('artist')}`;
}

/* ---------- Stück erfassen und bearbeiten ---------- */
let artItem = null,
  artOrig = null,
  artNew = false,
  artStep = 0, // beim Erfassen: 1–3 = Foto aufnehmen, 0 = Angaben
  artFresh = new Map(), // neue Fotos, noch nicht gespeichert
  artVal = {};
const blankVal = () => ({ date: localDay(), amount: '', currency: 'EUR', source: '' });
function openArt(a) {
  artNew = !a;
  artItem = { ...(a || { id: uid(), owner: settings.artOwner || settings.me, location: settings.artLocation || '', currency: 'EUR' }) };
  artOrig = { ...artItem };
  artStep = artNew ? 1 : 0;
  artFresh = new Map();
  artVal = blankVal();
  renderArtSheet();
  if (!artDlg.open) artDlg.showModal();
  $('#artsheet .sheet-inner').scrollTop = 0;
}
function collectArt() {
  artDlg.querySelectorAll('[name]').forEach(i => {
    if (i.name.startsWith('v:')) artVal[i.name.slice(2)] = i.value;
    else artItem[i.name] = i.value;
  });
}
const artDirty = () => {
  collectArt();
  return !!artVal.amount || artKeys(artOrig, artItem).some(k => (artOrig[k] || '') !== (artItem[k] || ''));
};
function leaveArt() {
  if (!artDirty() || confirm('Änderungen verwerfen?')) artDlg.close();
}
// Vorschläge zum Antippen; schon benutzte Werte kommen dazu
function suggest(field, list) {
  const has = splitNames(artItem[field]).map(fold),
    used = art.filter(a => a.kind === artItem.kind).flatMap(a => splitNames(a[field]));
  return `<div class="chips wrap">${[...new Set([...list, ...used])]
    .map(
      v =>
        `<button type="button" class="chip sm ${has.includes(fold(v)) ? 'on' : ''}" data-sug="${field}" data-v="${esc(v)}" aria-pressed="${has.includes(fold(v))}">${esc(v)}</button>`
    )
    .join('')}</div>`;
}
const aInput = (k, extra = '') =>
  `<label class="f" for="a-${k}">${ART_LABELS[k]}</label><input class="t" id="a-${k}" name="${k}" value="${esc(artItem[k])}" autocomplete="off" ${extra}>`;
const aArea = (k, hint = '') =>
  `<label class="f" for="a-${k}">${ART_LABELS[k]}</label><textarea class="t" id="a-${k}" name="${k}" placeholder="${esc(hint)}">${esc(artItem[k])}</textarea>`;
const aMoney = v => String(v || '').replace('.', ',');
const curSelect = (name, v) =>
  `<select class="t" name="${name}" aria-label="Währung">${[...new Set([...CURRENCIES, v || 'EUR'])].map(c => `<option ${c === (v || 'EUR') ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
function renderArtSheet() {
  const a = artItem,
    body = $('#artsheet-body');
  if (artStep) {
    const n = artStep;
    body.innerHTML = `<h2 id="artsheet-title" style="margin:0">Foto ${n} von 3: ${PIC_NAMES[n]}</h2>
      <p class="muted">${['', 'Das ganze Stück, gerade von vorn und ohne Blitz.', 'Dort stehen oft Etiketten, Stempel oder Widmungen.', 'Signatur, Nummerierung oder eine Besonderheit aus der Nähe.'][n]}</p>
      <div class="artprev">${PIC_SLOTS.map(i => `<span class="artpic ${i === n ? 'now' : ''}">${a['thumb' + i] ? `<img src="${esc(a['thumb' + i])}" alt="${PIC_NAMES[i]}">` : i}</span>`).join('')}</div>
      <button type="button" class="btn" data-pic="${n}" style="width:100%">Foto aufnehmen oder auswählen</button>
      <div class="row" style="margin-top:10px"><button type="button" class="btn ghost" data-act="close">Abbrechen</button>${n > 1 ? '<button type="button" class="btn sec" data-act="skip" style="flex:1">Überspringen</button>' : ''}</div>`;
    return;
  }
  const vals = valuations(a);
  body.innerHTML = `<h2 id="artsheet-title" style="margin:0 0 10px">${artNew ? 'Neues Stück' : esc(a.title || 'Ohne Titel')}</h2>
    <div class="artprev">${PIC_SLOTS.map(
      n =>
        `<button type="button" class="artpic" data-${a['pic' + n] ? 'show' : 'pic'}="${n}" aria-label="${PIC_NAMES[n]}${a['pic' + n] ? ' ansehen' : ' aufnehmen'}">${a['thumb' + n] ? `<img src="${esc(a['thumb' + n])}" alt="">` : `<span class="small">+ ${PIC_NAMES[n]}</span>`}</button>`
    ).join('')}</div>
    ${aInput('title')}
    ${aInput('artist', 'list="art-artists"')}<datalist id="art-artists">${[...new Set(art.map(x => x.artist).filter(Boolean))]
      .sort(coll.compare)
      .map(n => `<option value="${esc(n)}">`)
      .join('')}</datalist>
    ${aArea('artistInfo', 'z. B. geboren 1965 in Graz, Schule, Galerie')}
    <label class="f">Art</label><div class="chips wrap">${Object.keys(ART_KINDS)
      .map(k => `<button type="button" class="chip sm ${a.kind === k ? 'on' : ''}" data-kind="${k}" aria-pressed="${a.kind === k}">${k}</button>`)
      .join('')}</div>
    ${aInput('technique', 'placeholder="antippen oder eintippen"')}${suggest('technique', ART_KINDS[a.kind] || ART_KINDS.Gemälde)}
    ${aInput('support', 'placeholder="antippen oder eintippen"')}${suggest('support', ART_SUPPORTS[a.kind] || FLAT)}
    <div class="three"><div>${aInput('height', 'inputmode="decimal"')}</div><div>${aInput('width', 'inputmode="decimal"')}</div><div>${aInput('depth', 'inputmode="decimal"')}</div></div>
    <div class="two"><div>${aInput('year', 'placeholder="z. B. um 1970"')}</div><div>${aInput('edition', 'placeholder="z. B. 12/50"')}</div></div>
    ${aInput('signature', 'placeholder="z. B. unten rechts signiert und datiert"')}
    ${aInput('frame')}
    ${aArea('description', 'Was ist zu sehen? Besonderheiten?')}
    <label class="f">Zustand</label><div class="chips wrap">${ART_CONDITIONS.map(([c]) => `<button type="button" class="chip sm ${a.condition === c ? 'on' : ''}" data-scond="${c}" aria-pressed="${a.condition === c}">${c}</button>`).join('')}</div>
    ${a.condition ? `<p class="hint">${esc((ART_CONDITIONS.find(c => c[0] === a.condition) || [])[1] || '')}</p>` : ''}
    <label class="f">Gehört</label><div class="chips wrap">${ownerChips(a.owner, 'data-sowner')}</div>
    <label class="f">Standort</label><div class="chips wrap">${locChips(a.location, 'data-sloc')}<button type="button" class="chip sm" data-act="newloc">+ Neu</button></div>
    <h2>Kauf und Wert</h2>
    <div class="mrow"><div><label class="f" for="a-price">Kaufpreis</label><input class="t" id="a-price" name="price" inputmode="decimal" autocomplete="off" value="${esc(aMoney(a.price))}"></div>${curSelect('currency', a.currency)}</div>
    <div class="two"><div>${aInput('boughtOn', 'type="date"')}</div><div>${aInput('boughtFrom', 'placeholder="Galerie, Person …"')}</div></div>
    <label class="f">Bewertungen</label>
    ${
      vals
        .map(
          v =>
            `<div class="valrow"><span><b>${esc(money(+v.amount, v.currency || 'EUR'))}</b><span class="muted small"> ${esc([dayText(v.date), v.source].filter(Boolean).join(' · '))}</span></span><button type="button" class="iconbtn" data-valdel="${esc(v.id)}" aria-label="Bewertung entfernen">×</button></div>`
        )
        .join('') || '<p class="hint">Noch keine. Jede neue kommt dazu, die alten bleiben als Verlauf stehen.</p>'
    }
    <div class="card" style="margin-top:8px"><div class="mrow"><div><label class="f" for="v-amount" style="margin-top:0">Neuer Wert</label><input class="t" id="v-amount" name="v:amount" inputmode="decimal" autocomplete="off" value="${esc(artVal.amount)}"></div>${curSelect('v:currency', artVal.currency)}</div>
      <div class="two"><div><label class="f" for="v-date">Bewertet am</label><input class="t" id="v-date" type="date" name="v:date" value="${esc(artVal.date)}"></div><div><label class="f" for="v-source">Quelle</label><input class="t" id="v-source" name="v:source" placeholder="Gutachten, Auktion …" autocomplete="off" value="${esc(artVal.source)}"></div></div>
      <button type="button" class="btn sec sm" data-act="addval" style="margin-top:10px">Bewertung hinzufügen</button></div>
    ${aInput('insurance', 'placeholder="Gesellschaft, Polizzennummer"')}
    ${aArea('provenance', 'Frühere Besitzer, Ausstellungen, Belege')}
    <h2>Hintergrund</h2>
    ${aArea('insights', 'Erkenntnisse zu Werk und Künstler/in, z. B. von Claude ergänzt')}
    ${aArea('note')}
    ${artNew ? '' : '<div class="row" style="margin-top:14px"><button type="button" class="btn danger sm admin-only" data-act="delete">Stück löschen</button></div>'}
    <div class="dfoot"><button type="button" class="btn ghost" data-act="close">Abbrechen</button><button type="button" class="btn" data-act="save">Speichern</button></div>`;
}
function addVal() {
  const amount = parseMoney(artVal.amount);
  if (!amount) return false;
  artItem['val@' + uid()] = JSON.stringify({ date: artVal.date || localDay(), amount, currency: artVal.currency, source: artVal.source.trim() });
  artVal = blankVal();
  return true;
}
function pickArtPhoto(slot) {
  const inp = $('#art-photo');
  inp.value = '';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f || !artDlg.open) return;
    const forId = artItem.id;
    toast('Foto wird vorbereitet …', 15000);
    try {
      const p = await makePic(f, slot);
      if (!artDlg.open || artItem.id !== forId) return;
      collectArt();
      artFresh.set(p.id, { id: p.id, buf: p.buf });
      artItem['pic' + slot] = p.id;
      artItem['thumb' + slot] = p.thumb;
      if (artStep) artStep = slot < 3 ? slot + 1 : 0;
      renderArtSheet();
      toast('Foto übernommen', 1200);
    } catch (e) {
      toast('Dieses Foto lässt sich nicht lesen. Bitte ein anderes wählen.', 5000);
    }
  };
  inp.click();
}
async function saveArtSheet(btn) {
  collectArt();
  if (artVal.amount && !addVal()) return toast('Der neue Wert ist keine Zahl');
  if (artItem.price && !parseMoney(artItem.price)) return toast('Der Kaufpreis ist keine Zahl');
  artItem.price = parseMoney(artItem.price);
  if (!artItem.pic1 && !artItem.title.trim()) return toast('Bitte einen Titel eingeben oder ein Foto machen');
  btn.disabled = true;
  const { id } = artItem,
    used = picIds(artItem);
  try {
    // nur die Unterschiede zum Öffnen speichern: Was ein anderes Gerät inzwischen geändert hat, bleibt
    await patchArt(
      () => {
        const p = { id };
        for (const k of artKeys(artOrig, artItem)) if (!artById(id) || (artOrig[k] || '') !== (artItem[k] || '')) p[k] = artItem[k] || '';
        if (!artById(id) && !p.added) p.added = new Date().toISOString();
        return [p];
      },
      [...artFresh.values()].filter(p => used.includes(p.id))
    );
  } catch (e) {
    btn.disabled = false;
    return alert(
      e && e.name === 'QuotaExceededError'
        ? 'Der Speicher auf diesem Gerät ist voll. Das Stück ist noch nicht gespeichert. Bitte Platz schaffen und noch einmal speichern.'
        : 'Speichern hat nicht geklappt. Bitte noch einmal versuchen.'
    );
  }
  settings.artOwner = artItem.owner;
  settings.artLocation = artItem.location;
  saveSettings();
  artDlg.close();
  toast('Gespeichert');
}

/* ---------- Foto groß ansehen ---------- */
const picDlg = $('#artview');
let picUrl = '';
async function showPic(slot) {
  const id = artItem['pic' + slot],
    img = $('#artview-img');
  $('#artview-title').textContent = PIC_NAMES[slot];
  picDlg.dataset.slot = slot;
  picDlg.dataset.pic = id;
  img.src = artItem['thumb' + slot];
  picDlg.showModal();
  const buf = artFresh.has(id) ? artFresh.get(id).buf : await picBytes(id).catch(() => null);
  if (!picDlg.open || picDlg.dataset.pic !== id) return;
  if (!buf) return toast('Das große Foto lässt sich gerade nicht laden. Bitte mit Internet noch einmal öffnen.', 5000);
  picUrl = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
  img.src = picUrl;
}

/* ---------- Export und Import in den Einstellungen ---------- */
let artFiles = null;
const sizeText = n => (n > 1e6 ? (n / 1e6).toFixed(n > 1e7 ? 0 : 1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB');
async function prepareArtExport(btn) {
  if (!art.length) return toast('Noch keine Kunst erfasst');
  const st = $('#art-export-info');
  btn.disabled = true;
  $('#art-share').hidden = true;
  try {
    const { files, missing } = await exportArt($('#art-withpics').checked, (i, n) => (st.textContent = `Stück ${i + 1} von ${n} …`));
    artFiles = files;
    st.textContent = `${files.length} Dateien, zusammen ${sizeText(files.reduce((n, f) => n + f.size, 0))}.${missing ? ` Achtung: ${missing} ${missing === 1 ? 'Foto fehlt' : 'Fotos fehlen'} darin, weil sie gerade nicht geladen werden konnten.` : ''}`;
    $('#art-share').hidden = false;
  } catch (e) {
    st.textContent = 'Export hat nicht geklappt. Bitte noch einmal versuchen.';
  }
  btn.disabled = false;
}
async function importArtFiles(files) {
  try {
    const plan = await planArtImport(await Promise.all(files.map(f => f.text())));
    const kept = plan.kept ? `\n\n${plan.kept} Angaben bleiben, weil sie in der App neuer sind als die Datei.` : '';
    if (!plan.patches.length) return alert('Die Datei enthält nichts Neues.' + kept);
    const more = plan.changes.length - 12;
    if (
      !confirm(
        `${plan.added} neu, ${plan.updated} geändert:\n\n${plan.changes.slice(0, 12).join('\n')}${more > 0 ? `\n… und ${more} weitere` : ''}${kept}\n\nÜbernehmen?`
      )
    )
      return;
    await patchArt(plan.patches, plan.pics);
    toast(`Übernommen: ${plan.added} neu, ${plan.updated} geändert`, 4000);
  } catch (e) {
    toast('Import nicht möglich: ' + (e instanceof SyntaxError ? 'Die Datei ist beschädigt.' : e.message || e), 6000);
  }
}

/* ---------- Ereignisse ---------- */
function bindArt() {
  const st = ARTS.state,
    top = () => {
      renderArt();
      window.scrollTo(0, 0);
    };
  $('h1').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]');
    if (b && (b.dataset.mode === 'art') !== artMode()) setMode(b.dataset.mode);
  });
  $('#art-q').addEventListener('input', e => {
    st.q = e.target.value;
    top();
  });
  $('#art-filterbtn').addEventListener('click', openFilters);
  $('#art-owners').addEventListener('click', e => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    const n = b.dataset.f,
      was = st.f.owner.v.length === 1 && st.f.owner.v[0] === n && !st.f.owner.not;
    if (!n) st.f = newFilters(ART_GROUPS);
    else st.f.owner = { not: false, v: was ? [] : [n] };
    top();
  });
  $('#art-activef').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.v) toggleFilter(b.dataset.g, b.dataset.v, ARTS);
    else st.f = newFilters(ART_GROUPS);
    top();
  });
  $('#art-grid').addEventListener('click', e => {
    const b = e.target.closest('[data-aid]'),
      a = b && artById(b.dataset.aid);
    if (a) openArt(a);
  });
  $('#view-artlists').addEventListener('click', e => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    st.q = $('#art-q').value = '';
    st.f = newFilters(ART_GROUPS);
    toggleFilter(b.dataset.g, b.dataset.v, ARTS);
    showTab('lib');
    renderArt();
  });
  artDlg.addEventListener('cancel', e => {
    e.preventDefault();
    leaveArt();
  });
  artDlg.addEventListener('close', () => artFresh.clear());
  artDlg.addEventListener('change', e => {
    // bekannte Person: Angaben zu ihr übernehmen
    if (e.target.name !== 'artist') return;
    collectArt();
    const known = art.find(a => a.artist === artItem.artist && a.artistInfo);
    if (known && !artItem.artistInfo) $('#a-artistInfo').value = known.artistInfo;
  });
  artDlg.addEventListener('click', async e => {
    if (e.target === artDlg) return leaveArt();
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset,
      flip = (k, v) => (artItem[k] = artItem[k] === v ? '' : v);
    if (d.pic) return pickArtPhoto(+d.pic);
    if (d.act === 'close') return leaveArt();
    if (d.act === 'save') return saveArtSheet(b);
    collectArt();
    if (d.show) return showPic(+d.show);
    if (d.act === 'skip') artStep = artStep < 3 ? artStep + 1 : 0;
    else if (d.kind) flip('kind', d.kind);
    else if (d.sug) {
      const list = splitNames(artItem[d.sug]),
        on = list.some(x => fold(x) === fold(d.v));
      artItem[d.sug] = joinNames(on ? list.filter(x => fold(x) !== fold(d.v)) : [...list, d.v]);
    } else if (d.scond) flip('condition', d.scond);
    else if (d.sowner) flip('owner', d.sowner);
    else if (d.sloc) flip('location', d.sloc);
    else if (d.act === 'newloc') {
      const n = (prompt('Neuer Standort:') || '').trim();
      if (!n) return;
      artItem.location = n;
    } else if (d.valdel) {
      if (!confirm('Diese Bewertung entfernen?')) return;
      artItem['val@' + d.valdel] = '';
    } else if (d.act === 'addval') {
      if (!addVal()) return toast('Bitte einen Betrag eingeben');
    } else if (d.act === 'delete') {
      if (!confirm(`„${artItem.title || 'Ohne Titel'}“ wirklich löschen?`)) return;
      await deleteArt(artItem.id);
      artDlg.close();
      return toast('Gelöscht');
    } else return;
    renderArtSheet();
  });
  picDlg.addEventListener('close', () => {
    URL.revokeObjectURL(picUrl);
    $('#artview-img').removeAttribute('src');
  });
  picDlg.addEventListener('click', e => {
    const act = (e.target.closest('button') || { dataset: {} }).dataset.pv,
      slot = +picDlg.dataset.slot;
    if (act === 'close') picDlg.close();
    else if (act === 'new') {
      picDlg.close();
      pickArtPhoto(slot);
    } else if (act === 'drop' && confirm('Dieses Foto entfernen?')) {
      artItem['pic' + slot] = artItem['thumb' + slot] = '';
      picDlg.close();
      renderArtSheet();
    }
  });
  $('#art-export').addEventListener('click', e => prepareArtExport(e.currentTarget));
  $('#art-share').addEventListener('click', async () => {
    if (await shareFiles(artFiles, 'Kunstsammlung ' + localDay())) toast('Kunst exportiert');
  });
  $('#art-import').addEventListener('click', () => {
    $('#art-file').value = '';
    $('#art-file').click();
  });
  $('#art-file').addEventListener('change', e => {
    if (e.target.files.length) importArtFiles([...e.target.files]);
  });
}
