'use strict';
/* ---------- CSV / Import / Export ---------- */
const CSV_COLS = [
  ['id', 'id'],
  ['isbn', 'isbn'],
  ['title', 'titel'],
  ['authors', 'autor'],
  ['publisher', 'verlag'],
  ['year', 'jahr'],
  ['pages', 'seiten'],
  ['owner', 'besitzer'],
  ['location', 'standort'],
  ['readBy', 'gelesen von'],
  ['readingBy', 'lese gerade'],
  ['wantBy', 'will lesen'],
  ['genre', 'genre'],
  ['series', 'reihe'],
  ['condition', 'zustand'],
  ['summary', 'beschreibung'],
  ['*rate', 'bewertung'],
  ['*review', 'meinung'],
  ['*done', 'gelesen am'],
  ['lentTo', 'verliehen an'],
  ['lentOn', 'verliehen am'],
  ['note', 'notiz'],
  ['cover', 'cover_url'],
  ['added', 'hinzugefügt']
];
const ALIASES = {
  id: ['id'],
  isbn: ['isbn', 'isbn13', 'isbn-13', 'isbn 13', 'isbn10', 'isbn-10', 'ean'],
  title: ['titel', 'title', 'buchtitel', 'buch'],
  authors: ['autor', 'autoren', 'author', 'authors', 'verfasser', 'autor(en)', 'autorin'],
  publisher: ['verlag', 'publisher'],
  year: ['jahr', 'year', 'erscheinungsjahr'],
  pages: ['seiten', 'pages', 'seitenzahl'],
  owner: ['besitzer', 'owner', 'eigentümer', 'gehört', 'besitzerin'],
  location: ['standort', 'ort', 'location', 'regal'],
  readBy: ['gelesen von', 'gelesen', 'read', 'read by', 'gelesen?'],
  readingBy: ['lese gerade', 'liest gerade', 'currently reading'],
  wantBy: ['will lesen', 'leseliste', 'want to read'],
  loveBy: ['lieblingsbuch von', 'lieblingsbuch', 'liebling', 'favorit', 'favorite'],
  genre: ['genre', 'gebiet', 'kategorie'],
  series: ['reihe', 'serie', 'series'],
  condition: ['zustand', 'condition'],
  summary: ['beschreibung', 'inhalt', 'summary'],
  lentTo: ['verliehen an', 'ausgeliehen an', 'ausgeliehen', 'verliehen', 'lent to'],
  lentOn: ['verliehen am', 'lent on'],
  note: ['notiz', 'notizen', 'bemerkung', 'bemerkungen', 'note', 'notes', 'kommentar'],
  cover: ['cover_url', 'cover', 'bild', 'image'],
  added: ['hinzugefügt', 'added', 'erfasst', 'datum']
};
const personalText = (b, f) =>
  [...new Set([...settings.owners.map(o => o.name), ...personalKeys(b).map(k => k.slice(k.indexOf('@') + 1))])]
    .map(n => [n, f === 'rate' ? rating(b, n) || '' : pf(b, f, n)])
    .filter(x => x[1])
    .map(x => x[0] + ': ' + x[1])
    .join(' | ');
function csvText(rows) {
  const q = v => {
    v = String(v ?? '');
    return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  return '\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n');
}
const toCsv = list =>
  csvText([CSV_COLS.map(c => c[1]), ...list.map(b => CSV_COLS.map(c => (c[0][0] === '*' ? personalText(b, c[0].slice(1)) : b[c[0]])))]);
function parseCsv(text) {
  text = text.replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const cnt = ch => first.split(ch).length;
  const d = [';', ',', '\t'].sort((a, b) => cnt(b) - cnt(a))[0];
  const rows = [];
  let row = [],
    f = '',
    inq = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inq) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          f += '"';
          i++;
        } else inq = false;
      } else f += c;
    } else if (c === '"') inq = true;
    else if (c === d) {
      row.push(f);
      f = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f);
      rows.push(row);
      row = [];
      f = '';
    } else f += c;
  }
  if (f || row.length) {
    row.push(f);
    rows.push(row);
  }
  return rows.filter(r => r.some(x => x.trim()));
}
function rowsToBooks(rows) {
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim().toLowerCase());
  const idx = {};
  for (const k in ALIASES) {
    const i = head.findIndex(h => ALIASES[k].includes(h));
    if (i >= 0) idx[k] = i;
  }
  if (idx.title == null && idx.isbn == null) throw new Error('Keine Spalte „Titel“ oder „ISBN“ gefunden.');
  return rows.slice(1).map(r => {
    const b = {};
    for (const k in idx) b[k] = (r[idx[k]] || '').trim();
    return b;
  });
}
const dupKey = b =>
  (b.isbn
    ? 'i:' + b.isbn
    : 't:' +
      String(b.title || '')
        .toLowerCase()
        .trim() +
      '|' +
      String(b.authors || '')
        .toLowerCase()
        .trim()) +
  '|' +
  (b.owner || '');
async function importBooks(incoming, defaultOwner) {
  const ids = new Set(books.map(b => b.id)),
    keys = new Set(books.map(dupKey));
  const add = [],
    upd = [];
  let skip = 0;
  for (const r of incoming) {
    const b = cleanBook({ ...blankBook(), ...r, id: r.id || uid() });
    b.isbn = normIsbn(b.isbn) || cleanIsbn(b.isbn);
    b.owner = b.owner || defaultOwner || '';
    b.readBy = normReadBy(r.readBy != null ? r.readBy : r.read);
    b.wantBy = normReadBy(r.wantBy);
    b.readingBy = normReadBy(r.readingBy);
    b.loveBy = normReadBy(r.loveBy);
    if (!b.added) b.added = new Date().toISOString();
    if (r.id && ids.has(b.id)) {
      // schon vorhanden: mit Angaben aus der Datei aktualisieren, Cover/Fotos behalten
      const ex = bookById(b.id),
        c = { ...ex };
      let ch = false;
      // nur, was wirklich in der Datei steht
      for (const k of bookKeys(b)) {
        if (['id', 'added', 'updated'].includes(k) || r[k] == null || !b[k] || ex[k] === b[k]) continue;
        c[k] = b[k];
        ch = true;
      }
      if (ch) upd.push(c);
      else skip++;
      continue;
    }
    if ((!b.title && !b.isbn) || ids.has(b.id) || (!r.id && keys.has(dupKey(b)))) {
      skip++;
      continue;
    }
    ids.add(b.id);
    keys.add(dupKey(b));
    add.push(b);
  }
  if (add.length || upd.length) await saveMany([...add, ...upd]);
  renderSettings();
  return { added: add.length, updated: upd.length, skipped: skip };
}
const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function downloadFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}
async function shareFiles(files, title) {
  try {
    if (isMobile() && navigator.canShare && navigator.canShare({ files })) {
      await navigator.share({ files, title });
      return true;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
  }
  files.forEach((f, i) => setTimeout(() => downloadFile(f), i * 400));
  return true;
}
async function exportBackup() {
  if (!books.length) return toast('Noch keine Bücher');
  const d = localDay();
  const json = JSON.stringify({
    app: 'buecherregal',
    version: 2,
    kind: 'snapshot',
    exported: new Date().toISOString(),
    exportedBy: settings.me || '',
    owners: settings.owners,
    locations: settings.locations,
    wishes,
    books
  });
  const files = [
    new File([json], 'bibliothek-stand-' + d + '.json', { type: 'application/json' }),
    new File([toCsv(books)], 'bibliothek-stand-' + d + '.csv', { type: 'text/csv' })
  ];
  if (!(await shareFiles(files, 'Bibliothek-Stand ' + d))) return toast('Abgebrochen – kein Backup gespeichert.');
  settings.lastBackup = Date.now();
  saveSettings();
  renderStatus();
  renderBackupInfo();
  toast('Backup-Stand exportiert');
}
async function readFileText(file) {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\ufffd')) {
    try {
      text = new TextDecoder('windows-1252').decode(buf);
    } catch (e) {}
  }
  return text;
}
/* ---------- Familiendatei: öffnen, zusammenführen, sichern ---------- */
const FILE_APP = 'buecherregal',
  FILE_VERSION = 2;
const cleanFileName = n => String(n || 'bibliothek.json').replace(/(?:[ _-]\d{1,2}|\s?\(\d{1,3}\))(?=\.json$)/i, '');
const fmtTime = iso => {
  try {
    return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return iso;
  }
};
const daysSince = iso => (iso ? (Date.now() - Date.parse(iso)) / 864e5 : Infinity);
const needsSave = () => pendingCount > 0 || !fileMeta || !!fileMeta.baseDirty;
function pickLibraryFile() {
  const i = $('#lib-file');
  i.value = '';
  i.click();
}
// Familiendatei und Arbeitskopie zusammenlegen: Jede Änderung zählt genau einmal
async function mergeLibrary(j, name) {
  const localBase = await DB.getMeta('base'),
    localLog = await DB.all('log');
  const fileLog = Array.isArray(j.log) ? j.log : [];
  const fileIds = new Set(fileLog.map(e => e.id)),
    knownIds = new Set(localLog.map(e => e.id));
  const newRemote = fileLog.filter(e => !knownIds.has(e.id));
  // Konflikte: dasselbe Buch und Feld hier (noch ungesichert) und woanders geändert
  const own = new Map();
  for (const e of localLog)
    if (e.pending && !fileIds.has(e.id) && e.e === 'book') {
      const s = own.get(e.eid) || new Set();
      (e.f ? Object.keys(e.f) : ['*']).forEach(k => s.add(k));
      own.set(e.eid, s);
    }
  const conflicts = new Set();
  for (const e of newRemote)
    if (e.e === 'book' && own.has(e.eid)) {
      const s = own.get(e.eid);
      if (!e.f || s.has('*') || Object.keys(e.f).some(k => s.has(k))) conflicts.add(e.eid);
    }
  const merged = new Map();
  const cOf = new Map(localLog.map(e => [e.id, e.c]));
  for (const e of fileLog) {
    const x = { ...stripEntry(e), pending: 0 };
    if (cOf.get(e.id)) x.c = cOf.get(e.id);
    merged.set(e.id, x);
  }
  for (const e of localLog) if (!merged.has(e.id)) merged.set(e.id, e);
  const mlog = [...merged.values()];
  const mbase = mergeBases(localBase, j.base);
  const fileBaseIds = new Map((j.base.books || []).map(x => [x.id, x.updated || '']));
  const baseDirty = (mbase.books || []).some(x => !fileBaseIds.has(x.id) || (x.updated || '') > fileBaseIds.get(x.id));
  const now = new Date().toISOString();
  fileMeta = {
    name,
    openedAt: now,
    savedAt: (fileMeta && fileMeta.savedAt) || '',
    fileSavedAt: j.savedAt || '',
    fileSavedBy: j.savedBy || '',
    baseDirty
  };
  const st = takeState(mbase, mlog);
  await DB.run(['books', 'log', 'meta'], (bs, ls, ms) => {
    bs.clear();
    st.books.forEach(b => bs.put(b));
    ls.clear();
    mlog.forEach(e => ls.put(e));
    ms.put(mbase, 'base');
    ms.put(fileMeta, 'file');
    ms.delete('sync'); // danach neu mit der Familien-Bibliothek abgleichen
  });
  return { newRemote, conflicts, baseDirty };
}
async function openLibraryFile(file, quiet) {
  let j;
  try {
    j = JSON.parse(await readFileText(file));
  } catch (e) {
    toast('Die Datei lässt sich nicht lesen – beschädigt oder lädt iCloud sie noch?', 6000);
    return false;
  }
  if (!j || j.app !== FILE_APP) {
    toast('Das ist keine Bücherregal-Datei.', 5000);
    return false;
  }
  if (+j.version > FILE_VERSION) {
    toast('Die Datei stammt von einer neueren App-Version – bitte erst die App aktualisieren.', 6000);
    return false;
  }
  if (!j.base) {
    if (!confirm('Das ist ein Backup-Stand oder eine Liste, keine Familiendatei. Die Bücher daraus importieren?')) return false;
    const r = await importBooks(Array.isArray(j) ? j : j.books || [], '');
    toast(`${r.added} neu importiert${r.updated ? ', ' + r.updated + ' aktualisiert' : ''}`, 4000);
    return false;
  }
  const { newRemote, conflicts, baseDirty } = await withLock(() => mergeLibrary(j, cleanFileName(file.name)));
  scheduleSync(500);
  afterChange();
  renderSettings();
  const who = [...new Set(newRemote.map(e => e.user).filter(u => u && u !== settings.me))];
  if (quiet) return { ok: true, news: newRemote.length, who, conflicts: [...conflicts], baseDirty };
  let msg = newRemote.length
    ? `${newRemote.length} neue Änderungen${who.length ? ' von ' + who.join(', ') : ''} übernommen`
    : 'Bibliothek geöffnet – alles aktuell';
  if (pendingCount || baseDirty) msg += ` · ${pendingCount || 'einige'} eigene noch sichern`;
  toast(msg, 5000);
  if (conflicts.size)
    setTimeout(
      () =>
        alert(
          `${conflicts.size} ${conflicts.size === 1 ? 'Buch wurde' : 'Bücher wurden'} hier und auf einem anderen Gerät gleichzeitig geändert. Es gilt jeweils die neuere Änderung:\n\n` +
            [...conflicts]
              .slice(0, 8)
              .map(id => '• ' + ((bookById(id) || {}).title || id))
              .join('\n')
        ),
      400
    );
  return true;
}
async function saveLibrary() {
  const base = await DB.getMeta('base'),
    log = await DB.all('log');
  const now = new Date().toISOString();
  const data = {
    app: FILE_APP,
    version: FILE_VERSION,
    kind: 'library',
    savedAt: now,
    savedBy: settings.me || '',
    device: DEVICE_ID,
    base,
    log: log.map(stripEntry)
  };
  const name = (fileMeta && fileMeta.name) || 'bibliothek.json';
  const ok = await shareFiles([new File([JSON.stringify(data)], name, { type: 'application/json' })], name);
  if (!ok) {
    toast('Nicht gesichert – die Änderungen bleiben vorgemerkt.', 4000);
    return false;
  }
  fileMeta = { ...(fileMeta || {}), name, savedAt: now, baseDirty: false, openedAt: (fileMeta && fileMeta.openedAt) || now };
  await DB.run(['log', 'meta'], (ls, ms) => {
    log.forEach(e => {
      if (e.pending) ls.put({ ...e, pending: 0 });
    });
    ms.put(fileMeta, 'file');
  });
  pendingCount = countOpen(await DB.all('log'));
  renderStatus();
  renderFilePanel();
  toast('Gesichert.', 4000);
  return true;
}
function renderStatus() {
  const pill = $('#savepill');
  if (!pill) return;
  pill.hidden = false;
  const cs = cloudState.st;
  if (!cloud) {
    pill.className = 'savepill';
    pill.textContent = 'Nicht verbunden';
  } else if (['auth', 'perm', 'missing', 'version', 'public', 'empty'].includes(cs)) {
    pill.className = 'savepill';
    pill.textContent = cs === 'empty' ? 'Backup fehlt' : '⚠ Zugang prüfen';
    if (cs === 'version') pill.textContent = '⚠ Update nötig';
  } else if (openCount()) {
    pill.className = 'savepill';
    pill.textContent = `${cs === 'busy' ? '↻' : '●'} ${openCount()} ${cs === 'offline' ? 'offline' : 'offen'}`;
  } else if (cs === 'offline' || cs === 'error') {
    pill.className = 'savepill';
    pill.textContent = 'offline';
  } else {
    pill.className = 'savepill ok';
    pill.textContent = cs === 'busy' ? '↻ Abgleich' : '✓ gesichert';
  }
  const tb = $('#topbanners');
  if (!tb) return;
  let h = '';
  if (adminMode)
    h += '<div class="adminbar"><span>Admin-Modus aktiv</span><button class="btn sm" type="button" data-tb="admin-off">Beenden</button></div>';
  if (!cloud && (books.length || art.length))
    h +=
      '<div class="banner"><span>Deine Daten liegen nur auf diesem Gerät.</span><button class="btn sm" type="button" data-tb="open">Verbinden</button></div>';
  if (cloud && ['auth', 'perm', 'missing'].includes(cloudState.st))
    h += `<div class="banner"><span>${esc(CLOUD_MSG[cloudState.st])}. Deine Bücher sind hier sicher gespeichert.</span><button class="btn sm" type="button" data-tb="open">Neu verbinden</button></div>`;
  if (cloud && cs === 'public') h += `<div class="banner"><span>${esc(CLOUD_MSG.public)}.</span></div>`;
  if (cloud && cloudState.st === 'empty')
    h +=
      '<div class="banner"><span>Die Familien-Bibliothek ist noch leer.</span><button class="btn sm" type="button" data-tb="stand">Backup hochladen</button></div>';
  if (backupRemindOn() && books.length && daysSince(settings.lastBackup ? new Date(settings.lastBackup).toISOString() : '') > 70)
    h += `<div class="banner"><span>${settings.lastBackup ? 'Zeit für einen neuen Backup-Stand (alle 10 Wochen).' : 'Noch kein Backup-Stand exportiert.'}</span><button class="btn sm" type="button" data-tb="backup">Exportieren</button></div>`;
  const od = overdue();
  if (od.length && Date.now() > (settings.lentSnooze || 0))
    h += `<div class="banner"><span>⏰ „${esc(od[0].title)}“ ist ${esc(sinceText(od[0].lentOn))} bei ${esc(od[0].lentTo)}${od.length > 1 ? ` (und ${od.length - 1} ${od.length === 2 ? 'weiteres' : 'weitere'})` : ''}.</span><span class="row" style="flex:none;gap:6px"><button class="btn ghost sm" type="button" data-tb="lent-later">Später</button><button class="btn sm" type="button" data-tb="lent">Ansehen</button></span></div>`;
  tb.innerHTML = h;
}
const backupRemindOn = () => (settings.backupRemind === undefined ? settings.me === 'Marcel' : !!settings.backupRemind);
function renderBackupInfo() {
  const cb = $('#backup-remind');
  if (cb) cb.checked = backupRemindOn();
  const el = $('#backup-info');
  if (el)
    el.textContent = settings.lastBackup
      ? 'Letzter Backup-Stand: ' + fmtTime(new Date(settings.lastBackup).toISOString())
      : 'Noch kein Backup-Stand exportiert.';
}
function renderFilePanel() {
  const el = $('#file-panel');
  if (!el) return;
  if (!fileMeta) {
    el.innerHTML = `<div class="filebox"><div class="big">Noch nicht verbunden</div>Öffne die Familiendatei aus dem geteilten iCloud-Ordner – oder lege sie an, wenn es sie noch nicht gibt.</div>
    <div class="row" style="margin-top:10px"><button class="btn" type="button" data-file="open">Bibliothek öffnen …</button><button class="btn sec" type="button" data-file="save">Neue Familiendatei anlegen</button></div>`;
    return;
  }
  el.innerHTML = `<div class="filebox"><div class="big">${esc(fileMeta.name)}</div>
    Zuletzt geöffnet: ${fileMeta.openedAt ? fmtTime(fileMeta.openedAt) : '–'}<br>
    Zuletzt gesichert: ${fileMeta.savedAt ? fmtTime(fileMeta.savedAt) : '–'}${fileMeta.fileSavedBy ? ` · Datei zuletzt von ${esc(fileMeta.fileSavedBy)}` : ''}<br>
    <b>${needsSave() ? (pendingCount ? (pendingCount === 1 ? '1 Änderung' : pendingCount + ' Änderungen') + ' noch nicht gesichert' : 'Noch nicht gesichert') : '✓ Alles gesichert'}</b></div>
    <div class="row" style="margin-top:10px"><button class="btn" type="button" data-file="save">Sichern</button><button class="btn sec" type="button" data-file="open">Bibliothek öffnen …</button></div>
    <p class="muted small" style="margin-top:8px">Sichern auf iPhone/iPad: im Teilen-Menü „In Dateien sichern“ → geteilten Ordner. Legt iOS dabei eine Kopie an (<i>bibliothek 2.json</i> …), ist das kein Problem: Beim Öffnen einfach <b>alle</b> Bibliotheks-Dateien im Ordner auswählen – die App führt sie zusammen. Danach einmal sichern und die älteren Kopien löschen.</p>`;
}
function showChooser() {
  $('#ch-me').innerHTML = ownerNames()
    .map(n => `<option ${n === settings.me ? 'selected' : ''}>${esc(n)}</option>`)
    .join('');
  $('#ch-repo').value = (cloud && cloud.repo) || defaultRepo();
  $('#ch-token').value = '';
  $('#ch-form').hidden = true;
  $('#chooser').hidden = false;
}
function hideChooser() {
  $('#chooser').hidden = true;
}
function setAdmin(on) {
  adminMode = !!on;
  try {
    on ? sessionStorage.setItem('buecherregal.admin', '1') : sessionStorage.removeItem('buecherregal.admin');
  } catch (e) {}
  document.body.classList.toggle('admin', adminMode);
  renderStatus();
  if (currentTab === 'settings') renderSettings();
  toast(adminMode ? 'Admin-Modus aktiv' : 'Admin-Modus beendet');
}
