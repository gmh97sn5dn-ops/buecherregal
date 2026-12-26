'use strict';
/* ---------- Bearbeiten-Dialog ---------- */
let sheetBook = null,
  sheetOrig = null,
  sheetNew = false;
const dlg = $('#sheet');
const setSheet = b => {
  sheetBook = { ...b };
  sheetOrig = { ...b };
};
const sheetDirty = () => {
  collectSheet();
  return bookKeys(sheetOrig, sheetBook).some(k => (sheetOrig[k] || '') !== (sheetBook[k] || ''));
};
function leaveSheet() {
  if (!sheetDirty() || confirm('Änderungen verwerfen?')) dlg.close();
} // daneben getippt oder Escape
function openSheet(b, isNew) {
  setSheet(b);
  sheetNew = isNew;
  renderSheet();
  if (!dlg.open) dlg.showModal();
}
function collectSheet() {
  dlg.querySelectorAll('[name]').forEach(i => {
    sheetBook[i.name] = i.value;
  });
}
const othersHtml = b =>
  settings.owners
    .map(o => o.name)
    .filter(n => n !== settings.me && (rating(b, n) || pf(b, 'review', n)))
    .map(
      n =>
        `<div class="opinion"><b>${esc(n)}</b> ${rating(b, n) ? `<span class="starline" role="img" aria-label="${rating(b, n)} von 5 Sternen">${starText(rating(b, n))}</span>` : ''}${pf(b, 'review', n) ? '\n' + esc(pf(b, 'review', n)) : ''}</div>`
    )
    .join('');
async function saveSheet() {
  const sent = { ...sheetBook },
    saved = await saveBook(sent, sheetOrig);
  if (sheetBook.id === saved.id) {
    if (dlg.open) collectSheet();
    const typed = Object.entries(sheetBook).filter(([k, v]) => (v || '') !== (sent[k] || '')); // während des Speicherns weitergetippt
    setSheet(saved);
    Object.assign(sheetBook, Object.fromEntries(typed));
  }
  if (pending && pending.id === saved.id) {
    pending = { ...saved };
    pendingSaved = true;
    renderScanCard();
    updatePause();
  }
}
async function saveSheetNow() {
  if (!sheetNew) await saveSheet();
}
dlg.addEventListener('change', e => {
  if (e.target.id !== 'add-genre' || !e.target.value) return;
  collectSheet();
  sheetBook.genre = joinNames([...splitNames(sheetBook.genre), e.target.value]);
  renderSheet();
});
function renderSheet() {
  const b = sheetBook;
  const ex = !sheetNew;
  $('#sheet-body').innerHTML = `
  <div style="display:flex;gap:14px">
    <div style="width:104px;flex:none">${coverHtml(b, false)}
      <button type="button" class="btn sec sm" data-act="photo" style="width:100%;margin-top:8px">${b.photo ? 'Neues Foto' : 'Foto machen'}</button>
      ${b.photo ? '<button type="button" class="btn ghost sm" data-act="rmphoto" style="width:100%;margin-top:6px">Foto entfernen</button>' : ''}
    </div>
    <div style="flex:1;min-width:0">
      <label class="f" style="margin-top:0">Titel</label><textarea class="t" name="title" rows="2" style="min-height:0">${esc(b.title)}</textarea>
      <label class="f">Autor</label><input class="t" name="authors" value="${esc(b.authors)}">
    </div>
  </div>
  <div class="mylists">
    <button type="button" class="btn toggle ${mine(b, 'readingBy') ? 'on-reading' : ''}" data-act="reading">📖 Lese ich</button>
    <button type="button" class="btn toggle ${mine(b, 'wantBy') ? 'on-want' : ''}" data-act="want">🔖 Will lesen</button>
  </div>
  ${
    settings.me
      ? `<label class="f">Meine Bewertung</label>${starButtons(rating(b))}
  <label class="f">Meine Meinung</label><textarea class="t" name="review@${esc(settings.me)}" placeholder="Wie hat es dir gefallen?">${esc(pf(b, 'review'))}</textarea>
  ${readByMe(b) ? `<label class="f">Gelesen am</label><input class="t" type="date" name="done@${esc(settings.me)}" value="${esc(pf(b, 'done'))}">` : ''}`
      : ''
  }
  ${othersHtml(b)}
  <label class="f">Worum geht es?</label><textarea class="t" name="summary" placeholder="Kurze Beschreibung, für alle sichtbar">${esc(b.summary)}</textarea>
  <label class="f">Genre</label><div class="chips wrap">${splitNames(b.genre)
    .map(g => `<button type="button" class="chip sm on" data-sgenre="${esc(g)}" aria-label="${esc(g)} entfernen">${esc(g)} ×</button>`)
    .join('')}</div>
  <select class="t" id="add-genre" aria-label="Genre hinzufügen"><option value="">+ Genre hinzufügen</option>${GENRES.map(x => x[0])
    .filter(g => !splitNames(b.genre).includes(g))
    .sort((a, c) => a.localeCompare(c, 'de'))
    .map(g => `<option>${esc(g)}</option>`)
    .join('')}</select>
  <label class="f">Zustand</label><div class="chips wrap">${condChips(b.condition)}</div>
  ${b.condition ? `<p class="hint">${esc((CONDITIONS.find(x => x[0] === b.condition) || [])[1] || '')}</p>` : ''}
  <label class="f">Gehört</label><div class="chips wrap">${ownerChips(b.owner, 'data-sowner')}</div>
  <div class="two"><div><label class="f">ISBN</label><input class="t" name="isbn" inputmode="numeric" value="${esc(b.isbn)}"></div>
  <div><label class="f">Jahr</label><input class="t" name="year" inputmode="numeric" value="${esc(b.year)}"></div></div>
  <label class="f">Reihe</label><input class="t" name="series" value="${esc(b.series)}">
  <label class="f">Verlag</label><input class="t" name="publisher" value="${esc(b.publisher)}">
  <label class="f">Standort</label><div class="chips wrap">${locChips(b.location, 'data-sloc')}</div>
  <label class="f">Gelesen von</label><div class="chips wrap">${readChips(b.readBy, 'data-sread')}</div>
  <div class="two"><div><label class="f">Verliehen an</label><input class="t" name="lentTo" value="${esc(b.lentTo)}" placeholder="Name"></div>
  <div><label class="f">seit</label><input class="t" type="date" name="lentOn" value="${esc(b.lentOn)}"></div></div>
  ${b.lentTo ? '<div class="row" style="margin-top:8px"><button type="button" class="btn sec sm" data-act="lentback">✓ Ist zurück</button></div>' : ''}
  <label class="f">Notiz</label><textarea class="t" name="note">${esc(b.note)}</textarea>
  <div class="row" style="margin-top:16px">
    <button type="button" class="btn" data-act="save" style="flex:1">Speichern</button>
    <button type="button" class="btn ghost" data-act="close">Abbrechen</button>
  </div>
  ${
    ex
      ? findMatches(b)
          .map(
            d => `<div class="warn" style="margin-top:14px"><b>Gleiches Buch:</b> ${esc(d.title)} · ${esc(d.owner || '?')}${d.location ? ' · ' + esc(d.location) : ''}
     <div class="row" style="margin-top:6px"><button type="button" class="btn sec sm" data-mergeto="${esc(d.id)}">Zu einem Eintrag zusammenführen</button></div></div>`
          )
          .join('')
      : ''
  }
  ${ex ? '<div class="row" style="margin-top:10px"><button type="button" class="btn danger sm admin-only" data-act="delete">Buch löschen</button></div>' : ''}`;
}
dlg.addEventListener('cancel', e => {
  e.preventDefault();
  leaveSheet();
});
dlg.addEventListener('close', () => {
  if (currentTab === 'scan') Scanner.start();
});
dlg.addEventListener('click', async e => {
  if (e.target === dlg) {
    leaveSheet();
    return;
  }
  const o = e.target.closest('[data-sowner]');
  if (o) {
    collectSheet();
    sheetBook.owner = o.dataset.sowner;
    renderSheet();
    return;
  }
  const st = e.target.closest('[data-star]');
  if (st) {
    collectSheet();
    const r = +st.dataset.star;
    setRating(sheetBook, r === rating(sheetBook) ? 0 : r);
    await saveSheetNow();
    renderSheet();
    return;
  }
  const gx = e.target.closest('[data-sgenre]');
  if (gx) {
    collectSheet();
    sheetBook.genre = toggleName(sheetBook.genre, gx.dataset.sgenre);
    renderSheet();
    return;
  }
  const cd = e.target.closest('[data-scond]');
  if (cd) {
    collectSheet();
    sheetBook.condition = sheetBook.condition === cd.dataset.scond ? '' : cd.dataset.scond;
    renderSheet();
    return;
  }
  const l = e.target.closest('[data-sloc]');
  if (l) {
    collectSheet();
    sheetBook.location = sheetBook.location === l.dataset.sloc ? '' : l.dataset.sloc;
    renderSheet();
    return;
  }
  const rd = e.target.closest('[data-sread]');
  if (rd) {
    collectSheet();
    sheetBook.readBy = toggleName(sheetBook.readBy, rd.dataset.sread);
    if (splitNames(sheetBook.readBy).includes(rd.dataset.sread))
      for (const f of ['wantBy', 'readingBy']) sheetBook[f] = dropName(sheetBook[f], rd.dataset.sread);
    renderSheet();
    return;
  }
  const mt = e.target.closest('[data-mergeto]');
  if (mt) {
    collectSheet();
    const t = bookById(mt.dataset.mergeto);
    if (!t) return;
    const loc = sheetBook.location || t.location;
    if (
      !confirm(
        `Zu einem Eintrag zusammenführen?\n\nEs bleibt: „${t.title}“, gehört ${t.owner || '?'}, Standort ${loc || '–'}.\nDiese Kopie wird gelöscht, fehlende Angaben (ISBN, Cover …) werden übernommen.`
      )
    )
      return;
    const saved = await mergeInto(t, sheetBook);
    dlg.close();
    toast('Zusammengeführt');
    if (pending && pending.id === sheetBook.id) {
      pending = { ...saved };
      pendingSaved = true;
      renderScanCard();
      updatePause();
    }
    return;
  }
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const act = a.dataset.act;
  if (act === 'close') dlg.close();
  else if (act === 'want' || act === 'reading') {
    if (!settings.me) {
      toast('Bitte zuerst in den Einstellungen „Ich bin“ wählen');
      return;
    }
    collectSheet();
    const f = act + 'By';
    sheetBook[f] = toggleName(sheetBook[f], settings.me);
    const on = mine(sheetBook, f);
    if (act === 'reading' && on) sheetBook.wantBy = dropName(sheetBook.wantBy);
    await saveSheetNow();
    toast(
      act === 'reading'
        ? on
          ? 'Unter „Listen“ eingetragen'
          : 'Nicht mehr bei „Lese ich“'
        : on
          ? 'Auf deiner Leseliste'
          : 'Von der Leseliste entfernt'
    );
    renderSheet();
  } else if (act === 'photo') {
    collectSheet();
    const p = await pickPhoto();
    if (p) {
      sheetBook.photo = p;
      renderSheet();
    }
  } else if (act === 'rmphoto') {
    collectSheet();
    sheetBook.photo = '';
    renderSheet();
  } else if (act === 'lentback') {
    collectSheet();
    sheetBook.lentTo = sheetBook.lentOn = '';
    await saveSheetNow();
    renderSheet();
    toast('Schön, dass es zurück ist');
  } else if (act === 'save') {
    collectSheet();
    if (sheetBook.lentTo && !sheetBook.lentOn && sheetNew) sheetBook.lentOn = localDay();
    if (!sheetBook.title.trim() && !sheetBook.photo) {
      toast('Bitte einen Titel eingeben oder ein Foto machen');
      return;
    }
    if (sheetBook.isbn) sheetBook.isbn = normIsbn(sheetBook.isbn) || cleanIsbn(sheetBook.isbn);
    await saveSheet();
    dlg.close();
    toast('Gespeichert');
  } else if (act === 'delete') {
    if (!confirm('„' + (sheetBook.title || 'Ohne Titel') + '“ wirklich löschen?')) return;
    await deleteBook(sheetBook.id);
    dlg.close();
    toast('Gelöscht');
    if (pending && pending.id === sheetBook.id) {
      pending = null;
      renderScanCard();
      updatePause();
    }
  }
});

/* ---------- Foto ---------- */
function pickPhoto() {
  return new Promise(res => {
    const inp = $('#photo-input');
    inp.value = '';
    const wasRunning = Scanner.running;
    if (wasRunning) Scanner.stop();
    const done = v => {
      inp.onchange = inp.oncancel = null;
      if (wasRunning && currentTab === 'scan') Scanner.start();
      res(v);
    };
    inp.onchange = async () => {
      const f = inp.files[0];
      done(f ? await resizeImage(f, 400).catch(() => null) : null);
    };
    inp.oncancel = () => done(null);
    inp.click();
  });
}
const resizeImage = async (file, max) => (await imageCanvas(file, max)).toDataURL('image/jpeg', 0.75);
async function imageCanvas(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, err) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = err;
      i.src = url;
    });
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * s);
    c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- Gleiche Bücher finden & zusammenführen ---------- */
const mainTitle = t =>
  fold(t)
    .split(/\s[–-]\s|:|\(/)[0]
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
const fullTitle = t =>
  fold(t)
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
// gleich, wenn ganzer Titel gleich – oder einer nur einen Untertitel mehr hat als der andere
function sameTitle(a, b) {
  const fa = fullTitle(a),
    fb = fullTitle(b);
  if (fa.length < 3 || fb.length < 3) return false;
  return fa === fb || mainTitle(a) === fb || mainTitle(b) === fa;
}
function findMatches(b) {
  const ln = lastName(b.authors).toLowerCase();
  return books.filter(
    x =>
      x.id !== b.id &&
      ((b.isbn && x.isbn === b.isbn) || (sameTitle(b.title, x.title) && (!ln || !x.authors || lastName(x.authors).toLowerCase() === ln)))
  );
}
const genitive = n => (/[sßxz]$/i.test(n) ? n + '’' : n + 's');
// src geht in target auf: fehlende Angaben ergänzen, Standort von src übernehmen, src löschen
async function mergeInto(target, src, keepLocation = false) {
  const t = { ...target };
  for (const k of [
    'isbn',
    'title',
    'authors',
    'publisher',
    'year',
    'pages',
    'cover',
    'photo',
    'note',
    'lentTo',
    'lentOn',
    'genre',
    'series',
    'condition',
    'summary',
    ...personalKeys(src)
  ])
    if (!t[k] && src[k]) t[k] = src[k];
  if (src.location && (!keepLocation || !t.location)) t.location = src.location;
  for (const f of ['readBy', 'readingBy', 'wantBy', 'loveBy']) t[f] = joinNames([...splitNames(t[f]), ...splitNames(src[f])]);
  const saved = await saveBook(t);
  if (books.some(x => x.id === src.id)) await deleteBook(src.id);
  return saved;
}
