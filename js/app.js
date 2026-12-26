'use strict';
/* ---------- Einstellungen ---------- */
function renderViewMode() {
  $('#view-mode')
    .querySelectorAll('button')
    .forEach(b => {
      const on = b.dataset.view === (settings.view || 'grid');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
}
function renderSettings() {
  renderViewMode();
  $('#owners-edit').innerHTML = settings.owners
    .map(
      (o, i) => `<div class="owner-edit">
    <input type="color" value="${esc(o.color)}" data-oc="${i}" aria-label="Farbe">
    <input class="t" value="${esc(o.name)}" data-on="${i}" aria-label="Name">
    <button class="iconbtn" type="button" data-od="${i}" aria-label="Entfernen">×</button></div>`
    )
    .join('');
  renderCloudPanel();
  renderFilePanel();
  renderBackupInfo();
  $('#admin-toggle').textContent = adminMode ? 'Admin-Modus beenden' : 'Admin-Modus';
  if (!isbnRun) renderIsbnPanel();
  renderDups();
  $('#me').innerHTML = ownerNames()
    .map(n => `<option ${n === settings.me ? 'selected' : ''}>${esc(n)}</option>`)
    .join('');
  $('#locs-edit').innerHTML = settings.locations
    .map(
      (n, i) => `<div class="owner-edit">
    <input class="t" value="${esc(n)}" data-ln="${i}" aria-label="Standort">
    <button class="iconbtn" type="button" data-ld="${i}" aria-label="Entfernen">×</button></div>`
    )
    .join('');
  $('#imp-owner').innerHTML =
    '<option value="">– keiner –</option>' +
    ownerNames()
      .map(n => `<option ${n === settings.currentOwner ? 'selected' : ''}>${esc(n)}</option>`)
      .join('');
}

/* ---------- Tabs & Ereignisse ---------- */
let currentTab = 'lib';
function showTab(t) {
  if (artMode() && t === 'scan') return openArt(null); // Kunst wird nicht gescannt, sondern fotografiert
  currentTab = t;
  const a = artMode();
  $('#libbar').hidden = a || t !== 'lib';
  $('#artbar').hidden = !a || t !== 'lib';
  $('#view-art').hidden = !a || t !== 'lib';
  $('#view-artlists').hidden = !a || t !== 'reading';
  ['lib', 'reading', 'scan', 'settings'].forEach(x => {
    $('#view-' + x).hidden = x !== t || (a && x !== 'settings');
    $(`.tabbar [data-tab="${x}"]`).classList.toggle('on', x === t);
  });
  if (t === 'scan') {
    renderScanOwners();
    renderRecent();
    Scanner.start();
  } else Scanner.stop();
  if (t === 'settings') renderSettings();
  if (t === 'reading') a ? renderArtLists() : renderReading();
  window.scrollTo(0, 0);
}
function openFilters() {
  renderFilters(viewList());
  $('#pick').showModal();
  $('#pick .sheet-inner').scrollTop = 0;
}
function bind() {
  bindArt();
  document.addEventListener(
    'error',
    e => {
      if (e.target.matches && e.target.matches('.cover img')) e.target.remove();
    },
    true
  ); // kaputtes Cover: Platzhalter zeigen
  new IntersectionObserver(
    es => {
      if (es.some(x => x.isIntersecting)) growGrid();
    },
    { rootMargin: '1500px' }
  ).observe($('#grid-more'));
  document.querySelector('.tabbar').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      actx.resume();
    } catch (err) {}
    showTab(b.dataset.tab);
  });
  $('#q').addEventListener('input', e => {
    state.q = e.target.value;
    resetGrid();
  });
  const clearFilters = (L = LIB) => {
    L.state.f = newFilters(L.groups);
  };
  $('#filterbtn').addEventListener('click', openFilters);
  $('#pick').addEventListener('click', e => {
    const t = e.target,
      b = t.closest('button');
    if (t === $('#pick') || (b && 'done' in b.dataset)) {
      $('#pick').close();
      return;
    }
    if (!b) return;
    const d = b.dataset,
      L = viewList();
    if (d.sort) L.state.sort = d.sort;
    else if (d.not) L.state.f[d.g].not = d.not === '1';
    else if (d.v) toggleFilter(d.g, d.v, L);
    else if ('clear' in d) clearFilters(L);
    else return;
    const box = $('#pick .sheet-inner'),
      top = box.scrollTop;
    renderFilters(L);
    box.scrollTop = top;
    if (artMode()) renderArt();
    else resetGrid();
  });
  $('#activef').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.v) toggleFilter(b.dataset.g, b.dataset.v);
    else clearFilters();
    resetGrid();
  });
  $('#genre-run').addEventListener('click', runGenres);
  $('#owner-filter').addEventListener('click', e => {
    const l = e.target.closest('[data-l]'),
      c = e.target.closest('[data-f]');
    if (!l && !c) return;
    if (l) {
      if (state.f.mark.not) state.f.mark = { not: false, v: [] };
      toggleFilter('mark', l.dataset.l);
    } else if (!c.dataset.f) clearFilters();
    else {
      const n = c.dataset.f,
        f = state.f.owner;
      state.f.owner = { not: false, v: !f.not && f.v.length === 1 && f.v[0] === n ? [] : [n] };
    }
    resetGrid();
  });
  const openFromList = e => {
    const c = e.target.closest('[data-id]');
    if (!c) return;
    const b = bookById(c.dataset.id);
    if (b) openSheet(b, false);
  };
  $('#grid').addEventListener('click', e => {
    const row = picked.on && e.target.closest('[data-id]');
    if (row) togglePicked(row);
    else openFromList(e);
  });
  bindBulk();
  $('#rtabs').addEventListener('click', e => {
    const b = e.target.closest('[data-rt]');
    if (b) {
      rTab = b.dataset.rt;
      renderReading();
      window.scrollTo(0, 0);
    }
  });
  $('#scan-mode').addEventListener('click', e => {
    const b = e.target.closest('[data-shop]');
    if (b) setShop(b.dataset.shop === '1');
  });
  setShop(false);
  $('#view-reading').addEventListener('submit', async e => {
    e.preventDefault();
    const v = $('#wish-in').value.trim();
    if (!v) return;
    $('#wish-in').value = '';
    const isbn = normIsbn(v);
    let b = { title: v };
    if (isbn) {
      b = { isbn };
      toast('Suche Buchdaten …');
      try {
        b = { ...(await lookup(isbn)), isbn };
      } catch (x) {}
      if (!b.title) b.title = 'ISBN ' + isbn;
    }
    const have = findMatches({ id: '', authors: '', ...b });
    if (
      have.length &&
      !confirm(`„${have[0].title}“ habt ihr schon (${[have[0].owner, have[0].location].filter(Boolean).join(', ')}). Trotzdem merken?`)
    )
      return;
    await addWish(b);
    renderReading();
  });
  $('#view-reading').addEventListener('click', async e => {
    const d = (e.target.closest('button') || { dataset: {} }).dataset,
      wr = e.target.closest('[data-wid]');
    if (d.lm) {
      settings.lentMonths = +d.lm;
      saveSettings();
      renderReading();
      renderStatus();
    } else if (d.yr) {
      yYear += +d.yr;
      renderReading();
    } else if (d.yw) {
      yWho = d.yw;
      renderReading();
    } else if ('srun' in d) runSeries();
    else if (d.shide) {
      lsSet(SHIDE, [...lsGet(SHIDE, []), d.shide]);
      renderReading();
    } else if ('sshow' in d) {
      lsSet(SHIDE, []);
      renderReading();
    } else if (d.vid) {
      const b = bookById(d.vid);
      if (b) openSheet(b, false);
    } else if (d.vwish) {
      await addWish({ title: d.name + ', Band ' + d.vwish });
      renderReading();
      toast('Auf der Wunschliste');
    } else if (d.wa && wr) {
      const w = wishes.find(x => x.id === wr.dataset.wid);
      if (!w) return;
      if (d.wa === 'drop') {
        await dropWish(w.id);
        renderReading();
      } else {
        const saved = await saveBook({ ...blankBook(), title: w.title, authors: w.authors, isbn: w.isbn, cover: w.cover, year: w.year });
        await dropWish(w.id);
        renderReading();
        openSheet(saved, false);
      }
    }
  });
  $('#view-reading').addEventListener('click', e => {
    const r = e.target.closest('[data-rid]');
    if (!r) return;
    const a = e.target.closest('[data-ra]');
    if (a) {
      readingAction(r.dataset.rid, a.dataset.ra);
      return;
    }
    const b = bookById(r.dataset.rid);
    if (b) openSheet(b, false);
  });
  $('#recent').addEventListener('click', openFromList);
  $('#presets').addEventListener('click', e => {
    const c = e.target.closest('[data-cowner]'),
      l = e.target.closest('[data-cloc]'),
      r = e.target.closest('[data-cread]');
    if (c) settings.currentOwner = c.dataset.cowner;
    else if (l) settings.currentLocation = settings.currentLocation === l.dataset.cloc ? '' : l.dataset.cloc;
    else if (r) settings.currentReadBy = splitNames(toggleName(joinNames(settings.currentReadBy || []), r.dataset.cread));
    else return;
    saveSettings();
    renderScanOwners();
  });
  $('#autosave').addEventListener('change', e => {
    settings.autoSave = e.target.checked;
    saveSettings();
  });
  $('#torch').addEventListener('click', () => Scanner.setTorch(!Scanner.torchOn));
  $('#cam-msg').addEventListener('click', e => {
    if (e.target.closest('[data-cam]')) Scanner.start();
  });
  $('#isbn-form').addEventListener('submit', e => {
    e.preventDefault();
    const isbn = normIsbn($('#isbn-input').value);
    if (!isbn) {
      if (cleanIsbn($('#isbn-input').value)) {
        $('#isbn-input').blur();
        showIsbnHint($('#isbn-input').value);
      }
      return;
    }
    clearIsbnHint();
    $('#isbn-input').value = '';
    $('#isbn-input').blur();
    handleIsbn(isbn);
  });
  $('#isbn-input').addEventListener('input', clearIsbnHint);
  $('#isbn-hint').addEventListener('click', e => {
    const b = e.target.closest('[data-fix]');
    if (!b) return;
    const i = b.dataset.fix;
    clearIsbnHint();
    $('#isbn-input').value = '';
    handleIsbn(i);
  });
  $('#quick-open').addEventListener('click', () => {
    qItems = [];
    renderQuick();
    openTool($('#quick'));
    $('#quick-in').focus();
  });
  $('#series-open').addEventListener('click', openSeries);
  $('#manual-add').addEventListener('click', () => openSheet(blankBook(), true));
  // Einstellungen
  const oe = $('#owners-edit');
  oe.addEventListener('change', async e => {
    const c = e.target.dataset.oc,
      n = e.target.dataset.on;
    if (c != null) {
      settings.owners[c].color = e.target.value;
    }
    if (n != null) {
      const oldN = settings.owners[n].name,
        newN = e.target.value.trim();
      if (!newN || settings.owners.some((o, i) => o.name === newN && i != n)) {
        e.target.value = oldN;
        toast('Name leer oder schon vergeben');
        return;
      }
      settings.owners[n].name = newN;
      if (settings.currentOwner === oldN) settings.currentOwner = newN;
      if (settings.me === oldN) settings.me = newN;
      settings.currentReadBy = (settings.currentReadBy || []).map(x => (x === oldN ? newN : x));
      for (const w of wishes.filter(w => w.by === oldN)) await putWish({ ...w, by: newN });
      const changed = [];
      for (const b of books) {
        const c = { ...b };
        let ch = false;
        if (c.owner === oldN) {
          c.owner = newN;
          ch = true;
        }
        for (const f of ['readBy', 'readingBy', 'wantBy', 'loveBy']) {
          const a = splitNames(c[f]);
          if (a.includes(oldN)) {
            c[f] = joinNames(a.map(x => (x === oldN ? newN : x)));
            ch = true;
          }
        }
        for (const k of personalKeys(c))
          if (k.slice(k.indexOf('@') + 1) === oldN) {
            c[k.slice(0, k.indexOf('@') + 1) + newN] = c[k];
            delete c[k];
            ch = true;
          }
        if (ch) changed.push(c);
      }
      if (changed.length) await saveMany(changed);
      if (settings.artOwner === oldN) settings.artOwner = newN;
      await patchArt(() => art.filter(a => a.owner === oldN).map(a => ({ id: a.id, owner: newN })));
    }
    saveSettings();
    recordCfg('owners', settings.owners);
    renderLib();
    renderSettings();
  });
  oe.addEventListener('click', e => {
    const d = e.target.dataset.od;
    if (d == null) return;
    const o = settings.owners[d];
    const n = books.filter(b => b.owner === o.name).length;
    if (!confirm(n ? `${o.name} entfernen? ${n} Bücher behalten den Namen, erscheinen aber grau.` : `${o.name} entfernen?`)) return;
    settings.owners.splice(d, 1);
    if (settings.currentOwner === o.name) settings.currentOwner = (settings.owners[0] || {}).name || '';
    saveSettings();
    recordCfg('owners', settings.owners);
    renderLib();
    renderSettings();
  });
  $('#owner-add').addEventListener('click', () => {
    let name = prompt('Name der Person:');
    name = (name || '').trim();
    if (!name) return;
    if (settings.owners.some(o => o.name === name)) return toast('Gibt es schon');
    ensureOwner(name);
    renderSettings();
    renderLib();
  });
  $('#me').addEventListener('change', e => {
    settings.me = e.target.value;
    saveSettings();
    renderLib();
    renderBackupInfo();
  });
  const le = $('#locs-edit');
  le.addEventListener('change', async e => {
    const i = e.target.dataset.ln;
    if (i == null) return;
    const oldN = settings.locations[i],
      newN = e.target.value.trim();
    if (!newN || settings.locations.some((x, j) => x === newN && j != i)) {
      e.target.value = oldN;
      toast('Name leer oder schon vergeben');
      return;
    }
    settings.locations[i] = newN;
    if (settings.currentLocation === oldN) settings.currentLocation = newN;
    const changed = books.filter(b => b.location === oldN).map(b => ({ ...b, location: newN }));
    if (changed.length) await saveMany(changed);
    if (settings.artLocation === oldN) settings.artLocation = newN;
    await patchArt(() => art.filter(a => a.location === oldN).map(a => ({ id: a.id, location: newN })));
    saveSettings();
    recordCfg('locations', settings.locations);
    renderLib();
    renderSettings();
  });
  le.addEventListener('click', e => {
    const i = e.target.dataset.ld;
    if (i == null) return;
    const n = settings.locations[i];
    if (!confirm(`Standort „${n}“ aus der Auswahl entfernen? Bücher behalten ihn.`)) return;
    settings.locations.splice(i, 1);
    if (settings.currentLocation === n) settings.currentLocation = '';
    saveSettings();
    recordCfg('locations', settings.locations);
    renderSettings();
  });
  $('#loc-add').addEventListener('click', () => {
    const n = (prompt('Neuer Standort:') || '').trim();
    if (!n) return;
    if (settings.locations.includes(n)) return toast('Gibt es schon');
    ensureLocation(n);
    renderSettings();
  });
  $('#view-mode').addEventListener('click', e => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    settings.view = b.dataset.view;
    saveSettings();
    renderViewMode();
    renderLib();
    renderArt();
  });
  $('#backup-btn').addEventListener('click', exportBackup);
  $('#backup-remind').addEventListener('change', e => {
    settings.backupRemind = e.target.checked;
    saveSettings();
    renderStatus();
  });
  $('#file-panel').addEventListener('click', e => {
    const t = e.target.closest('[data-file]');
    if (!t) return;
    if (t.dataset.file === 'save') saveLibrary();
    else pickLibraryFile();
  });
  $('#savepill').addEventListener('click', () => {
    if (!cloud || cloudState.st === 'auth') showChooser();
    else if (cloudState.st === 'empty') cloudClick('stand');
    else syncNow(true);
  });
  $('#cloud-panel').addEventListener('click', e => {
    const t = e.target.closest('[data-cl]');
    if (t) cloudClick(t.dataset.cl);
  });
  $('#stand-file').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) uploadStand(f);
  });
  $('#qr-close').addEventListener('click', () => {
    QrScan.stop();
  });
  $('#gr-close').addEventListener('click', hideGrant);
  $('#gr-me').addEventListener('change', drawGrant);
  $('#topbanners').addEventListener('click', e => {
    const t = e.target.closest('[data-tb]');
    if (!t) return;
    if (t.dataset.tb === 'lent') {
      rTab = 'lent';
      showTab('reading');
    } else if (t.dataset.tb === 'lent-later') {
      settings.lentSnooze = Date.now() + 14 * 864e5;
      saveSettings();
      renderStatus();
    } else if (t.dataset.tb === 'stand') cloudClick('stand');
    else if (t.dataset.tb === 'backup') exportBackup();
    else if (t.dataset.tb === 'admin-off') setAdmin(false);
    else if (t.dataset.tb === 'open') showChooser();
  });
  $('#admin-toggle').addEventListener('click', () => {
    if (adminMode) return setAdmin(false);
    if (
      confirm(
        'Bist du sicher, dass du in den Admin-Modus möchtest?\n\nDort kannst du Personen und Standorte ändern, Listen importieren, Doppelte zusammenführen und Bücher endgültig löschen. Der Modus endet, wenn du die App schließt.'
      )
    )
      setAdmin(true);
  });
  $('#ch-qr').addEventListener('click', () => QrScan.start());
  $('#ch-more').addEventListener('click', () => {
    $('#ch-form').hidden = !$('#ch-form').hidden;
  });
  $('#ch-go').addEventListener('click', async () => {
    $('#ch-go').disabled = true;
    try {
      if (await connectCloud({ repo: $('#ch-repo').value, token: $('#ch-token').value }, $('#ch-me').value)) $('#ch-token').value = '';
    } finally {
      $('#ch-go').disabled = false;
    }
  });
  $('#ch-later').addEventListener('click', hideChooser);
  $('#lib-file').addEventListener('change', async e => {
    const fs = [...e.target.files].sort((a, b) => a.lastModified - b.lastModified);
    if (!fs.length) return;
    if (fs.length === 1) {
      if (await openLibraryFile(fs[0])) hideChooser();
      return;
    }
    let ok = 0,
      news = 0;
    const who = new Set(),
      conf = new Set();
    let baseDirty = false;
    for (const f of fs) {
      const r = await openLibraryFile(f, true);
      if (r && r.ok) {
        ok++;
        news += r.news;
        r.who.forEach(w => who.add(w));
        r.conflicts.forEach(c => conf.add(c));
        baseDirty = baseDirty || r.baseDirty;
      }
    }
    if (!ok) return;
    hideChooser();
    if (fileMeta) {
      fileMeta.name = cleanFileName(fs[fs.length - 1].name);
      fileMeta.baseDirty = baseDirty || ok > 1;
      await DB.setMeta('file', fileMeta);
      renderStatus();
      renderFilePanel();
    }
    toast(`${ok} Dateien zusammengeführt · ${news} neue Änderungen${who.size ? ' von ' + [...who].join(', ') : ''}`, 5000);
    setTimeout(
      () =>
        alert(
          `${ok} Dateien zusammengeführt – nichts ist verloren gegangen.\n\nTipp: Jetzt einmal „Sichern“. Die neue Datei enthält dann alles, und du kannst die älteren Kopien im iCloud-Ordner löschen.` +
            (conf.size ? `\n\n${conf.size} Buch/Bücher wurden auf zwei Geräten gleichzeitig geändert – es gilt jeweils die neuere Änderung.` : '')
        ),
      300
    );
  });
  window.addEventListener('beforeunload', e => {
    if (!cloud && pendingCount > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  $('#imp-btn').addEventListener('click', () => {
    $('#imp-file').value = '';
    $('#imp-file').click();
  });
  $('#imp-file').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const text = await readFileText(f);
      let rows;
      if (/\.json$/i.test(f.name) || /^\s*[\[{]/.test(text)) {
        const j = JSON.parse(text);
        rows = Array.isArray(j) ? j : j.books || [];
        if (j.base) {
          toast('Das ist eine Familiendatei – bitte über „Bibliothek öffnen“ laden.', 5000);
          return;
        }
        if (j.owners)
          j.owners.forEach(o => {
            if (o && o.name && !settings.owners.some(x => x.name === o.name)) settings.owners.push({ name: o.name, color: o.color || '#8c8378' });
          });
        saveSettings();
        recordCfg('owners', settings.owners);
        for (const w of j.wishes || []) if (w && w.id && !wishes.some(x => x.id === w.id)) await putWish(w);
      } else rows = rowsToBooks(parseCsv(text));
      const r = await importBooks(rows, $('#imp-owner').value);
      toast(
        `${r.added} neu importiert${r.updated ? ', ' + r.updated + ' aktualisiert' : ''}${r.skipped ? ', ' + r.skipped + ' unverändert' : ''}`,
        4000
      );
      if (r.added && books.some(b => b.isbn && !b.title)) $('#enrich-status').textContent = 'Tipp: fehlende Titel jetzt nachladen.';
    } catch (err) {
      toast('Import fehlgeschlagen: ' + (err.message || err), 5000);
    }
  });
  $('#enrich').addEventListener('click', enrichMissing);
  $('#isbn-panel').addEventListener('click', isbnPanelClick);
  $('#dup-panel').addEventListener('click', dupClick);
  $('#wipe').addEventListener('click', async () => {
    if (
      !confirm(
        `Die Arbeitskopie (${books.length} Bücher${art.length ? ', ' + ARTS.count(art.length) + ' Kunst' : ''}) auf diesem Gerät löschen? ${cloud ? 'Danach wird alles neu aus der Familien-Bibliothek geladen.' : 'Achtung: Das Gerät ist nicht verbunden, ohne Backup ist alles weg!'}`
      )
    )
      return;
    if (openCount() && !confirm(`Achtung: ${openCount()} Änderungen sind noch nicht gesichert und gehen verloren. Trotzdem löschen?`)) return;
    if (syncing) return toast('Der Abgleich läuft gerade – bitte gleich noch einmal.');
    const at = new Date().toISOString();
    await DB.run(['books', 'log', 'meta'], (bs, ls, ms) => {
      bs.clear();
      ls.clear();
      ms.clear();
      ms.put({ id: 'b-' + uid(), at, books: [], cfg: { owners: settings.owners, locations: settings.locations }, cfgAt: '' }, 'base');
    });
    await wipeArt();
    books = [];
    wishes = [];
    pendingCount = 0;
    fileMeta = null;
    afterChange();
    renderSettings();
    toast('Lokale Daten gelöscht');
    if (cloud) syncNow();
    else showChooser();
  });
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      Scanner.stop();
      QrScan.stop();
      hideGrant();
      hiddenAt = Date.now();
      if (openCount()) syncNow();
    } else {
      if (adminMode && hiddenAt && Date.now() - hiddenAt > 30 * 60e3) setAdmin(false);
      fitText();
      renderStatus();
      syncNow();
      checkUpdate();
      if (currentTab === 'scan' && !anyDialog()) Scanner.start();
    }
  });
}

/* ---------- Textgröße: folgt iOS, aber nur so weit, dass das Layout hält ---------- */
function fitText() {
  const h = document.documentElement;
  h.style.fontSize = '';
  if (parseFloat(getComputedStyle(h).fontSize) > 27) h.style.fontSize = '27px';
}

/* ---------- App-Icon ---------- */
function makeIcon() {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 180;
    const x = c.getContext('2d');
    x.fillStyle = '#2f5d50';
    x.fillRect(0, 0, 180, 180);
    const bk = [
      [38, 26, 88, '#f5f0e6'],
      [67, 30, 98, '#e7b45a'],
      [100, 22, 80, '#d9826a']
    ];
    bk.forEach(([px, w, h, col]) => {
      x.fillStyle = col;
      x.fillRect(px, 140 - h, w, h);
    });
    x.save();
    x.translate(126, 140);
    x.rotate(-0.2);
    x.fillStyle = '#f5f0e6';
    x.fillRect(0, -90, 24, 90);
    x.restore();
    x.fillStyle = '#f5f0e6';
    x.fillRect(28, 140, 124, 6);
    const url = c.toDataURL('image/png');
    ['apple-touch-icon', 'icon'].forEach(rel => {
      const l = document.createElement('link');
      l.rel = rel;
      l.href = url;
      document.head.appendChild(l);
    });
  } catch (e) {}
}

/* ---------- Update-Hinweis ---------- */
const APP_VERSION = document.querySelector('meta[name="app-version"]').content;
let updateShown = false;
async function checkUpdate() {
  if (updateShown || !/^https?:/.test(location.protocol)) return;
  try {
    const r = await fetch(location.pathname + '?u=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const m = (await r.text()).match(/name="app-version" content="([^"]+)"/);
    if (m && m[1] !== APP_VERSION) {
      updateShown = true;
      const d = document.createElement('div');
      d.className = 'banner';
      d.innerHTML = '<span>Neue Version verfügbar.</span><button class="btn sm" type="button">Aktualisieren</button>';
      d.querySelector('button').onclick = () => location.replace(location.pathname + '?v=' + m[1]);
      $('main').prepend(d);
    }
  } catch (e) {}
}
/* ---------- Start ---------- */
(async () => {
  loadSettings();
  makeIcon();
  bind();
  fitText();
  $('#app-version').textContent = 'Version ' + APP_VERSION;
  try {
    adminMode = sessionStorage.getItem('buecherregal.admin') === '1';
  } catch (e) {}
  document.body.classList.toggle('admin', adminMode);
  renderMode();
  try {
    await DB.open();
    books = await DB.all();
    fileMeta = (await DB.getMeta('file')) || null;
    if (!(await DB.getMeta('base'))) {
      // Umstellung: bisheriger Bestand wird der Ausgangsstand
      const at = new Date().toISOString();
      await DB.setMeta('base', {
        id: 'b-' + uid(),
        at,
        books: books.map(b => ({ ...b, updated: b.updated || b.added || at })),
        cfg: { owners: settings.owners, locations: settings.locations },
        cfgAt: books.length ? at : ''
      });
    }
    const log = await DB.all('log');
    pendingCount = countOpen(log);
    takeWishes(
      materialize(
        { ...(await DB.getMeta('base')), books: [] },
        log.filter(e => e.e === 'cfg')
      ).cfg
    );
    if ((await DB.getMeta('schema')) !== 4) {
      // neue Felder aus dem Protokoll übernehmen, die eine ältere Version nicht kannte
      const st = takeState(await DB.getMeta('base'), log);
      await DB.run(['books', 'meta'], (bs, ms) => {
        bs.clear();
        st.books.forEach(b => bs.put(b));
        ms.put(4, 'schema');
      });
    }
    lastTs = newestTs(log);
    await loadArt();
  } catch (e) {
    books = [];
    toast('Speicher nicht verfügbar – privater Modus?', 5000);
  }
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (e) {}
  renderLib();
  renderArt();
  if (artMode()) showTab('lib');
  renderRecent();
  renderStatus();
  checkUpdate();
  if (!cloud) showChooser();
  else syncNow();
  setInterval(() => {
    if (!document.hidden) syncNow();
  }, 120000);
  window.addEventListener('online', () => syncNow());
})();
