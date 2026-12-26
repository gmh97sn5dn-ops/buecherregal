'use strict';
/* ---------- Datenbank (IndexedDB) ---------- */
const FIELDS = [
  'id',
  'isbn',
  'title',
  'authors',
  'publisher',
  'year',
  'pages',
  'owner',
  'location',
  'genre',
  'series',
  'condition',
  'summary',
  'readBy',
  'readingBy',
  'wantBy',
  'loveBy',
  'lentTo',
  'lentOn',
  'note',
  'cover',
  'photo',
  'added',
  'updated'
];
// stores = {Name: Schlüsselfeld oder null}; all() liest ohne Angabe den ersten
const makeDb = (name, version, stores) => ({
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(name, version);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const [n, keyPath] of Object.entries(stores))
          if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, keyPath ? { keyPath } : undefined);
      };
      r.onsuccess = () => {
        this.db = r.result;
        res();
      };
      r.onerror = () => rej(r.error);
    });
  },
  run(names, fn) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(names, 'readwrite');
      fn(...names.map(n => tx.objectStore(n)));
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  },
  read(store, key) {
    return new Promise((res, rej) => {
      const st = this.db.transaction(store).objectStore(store);
      const q = key === undefined ? st.getAll() : st.get(key);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  },
  all(store = Object.keys(stores)[0]) {
    return this.read(store);
  },
  getMeta(k) {
    return this.read('meta', k);
  },
  setMeta(k, v) {
    return this.run(['meta'], st => {
      st.put(v, k);
    });
  }
});
const DB = makeDb('buecherregal', 2, { books: 'id', log: 'id', meta: null });
let books = [];
const blankBook = () => ({
  id: uid(),
  isbn: '',
  title: '',
  authors: '',
  publisher: '',
  year: '',
  pages: '',
  owner: settings.currentOwner,
  location: settings.currentLocation || '',
  readBy: joinNames(settings.currentReadBy || []),
  lentTo: '',
  note: '',
  cover: '',
  photo: '',
  added: new Date().toISOString(),
  updated: ''
});
// persönliche Felder pro Person: rate@Name (Sterne), review@Name (Meinung), done@Name (gelesen am)
const PERSONAL = /^(rate|review|done)@./,
  personalKeys = b => Object.keys(b || {}).filter(k => PERSONAL.test(k));
const bookKeys = (...bs) => [...FIELDS, ...new Set(bs.flatMap(personalKeys))];
function cleanBook(b) {
  const o = {};
  FIELDS.forEach(k => {
    o[k] = b[k] == null ? '' : k === 'photo' || k === 'cover' ? String(b[k]) : String(b[k]).trim();
  });
  personalKeys(b).forEach(k => {
    const v = String(b[k] ?? '').trim();
    if (v && v !== '0') o[k] = v;
  });
  return o;
}

/* ---------- Änderungsprotokoll ----------
   Jede Änderung wird ein Eintrag: wer, auf welchem Gerät, wann, welches Buch, welche Felder.
   Stand = Ausgangsstand (base) + alle Einträge der Reihe nach. */
const DEVICE_ID = (() => {
  try {
    let d = localStorage.getItem('buecherregal.device');
    if (!d) {
      d = 'd-' + uid();
      localStorage.setItem('buecherregal.device', d);
    }
    return d;
  } catch (e) {
    return 'd-unbekannt';
  }
})();
let pendingCount = 0,
  adminMode = false,
  fileMeta = null,
  lastTs = '';
function nextTs() {
  let t = new Date().toISOString();
  if (t <= lastTs) t = new Date(Date.parse(lastTs) + 1).toISOString();
  lastTs = t;
  return t;
}
// neuester Zeitstempel; Geräte mit weit vorgehender Uhr zählen nicht
function newestTs(log, from = '') {
  const lim = new Date(Date.now() + 864e5).toISOString();
  return log.reduce((m, e) => (e.ts > m && e.ts < lim ? e.ts : m), from);
}
const entryId = () => 'c-' + uid() + Math.random().toString(36).slice(2, 6);
function makeEntry(op, e, eid, f) {
  const x = { id: entryId(), ts: nextTs(), dev: DEVICE_ID, user: settings.me || '', op, e, eid, pending: 1 };
  if (f) x.f = f;
  if (adminMode) x.admin = true;
  return x;
}
function bookDiff(prev, c) {
  const f = {};
  for (const k of bookKeys(prev, c)) {
    if (k === 'id' || k === 'updated') continue;
    if (prev ? (prev[k] || '') !== (c[k] || '') : c[k] !== '') f[k] = c[k] || '';
  }
  return f;
}
let lockTail = Promise.resolve();
function withLock(fn) {
  const p = lockTail.then(fn, fn);
  lockTail = p.catch(() => {});
  return p;
} // Schreiben immer nacheinander
// list darf eine Funktion sein: Sie läuft erst, wenn frühere Änderungen gespeichert sind, und sieht deshalb den neuesten Stand
const commitBooks = list => withLock(() => commitInner(typeof list === 'function' ? list() : list));
async function commitInner(list) {
  const entries = [],
    out = [],
    changed = [];
  for (const b of list) {
    const c = cleanBook(b);
    const prev = bookById(c.id) || changed.find(x => x.id === c.id);
    if (!c.lentTo) c.lentOn = '';
    else if (!c.lentOn && prev && !prev.lentTo) c.lentOn = localDay(); // Verleihdatum
    if (!c.added) c.added = (prev && prev.added) || new Date().toISOString();
    const f = bookDiff(prev, c);
    if (!Object.keys(f).length) {
      out.push(prev || c);
      continue;
    }
    const en = makeEntry('put', 'book', c.id, f);
    c.updated = en.ts;
    entries.push(en);
    out.push(c);
    changed.push(c);
  }
  if (entries.length) {
    await DB.run(['books', 'log'], (bs, ls) => {
      changed.forEach(c => bs.put(c));
      entries.forEach(e => ls.put(e));
    });
    pendingCount += entries.length;
    for (const c of changed) {
      const i = books.findIndex(x => x.id === c.id);
      if (i >= 0) books[i] = c;
      else books.unshift(c);
    }
    for (const c of changed) {
      ensureOwner(c.owner);
      ensureLocation(c.location);
    }
  }
  return out;
}
function afterChange() {
  if (pendingCount) scheduleSync();
  renderLib();
  renderRecent();
  if (currentTab === 'reading') renderReading();
  renderStatus();
}
// orig = Stand, von dem die Bearbeitung ausging; dann werden nur die Unterschiede dazu gespeichert
async function saveBook(b, orig) {
  const neu = !books.some(x => x.id === b.id),
    [c] = await commitBooks(() => [orig ? rebase(orig, b) : b]);
  if (neu) await fulfilWishes([c]);
  afterChange();
  return c;
}
async function saveMany(list) {
  const old = new Set(books.map(x => x.id)),
    r = await commitBooks(list);
  await fulfilWishes(r.filter(c => !old.has(c.id)));
  afterChange();
  return r;
}
// Nur die geänderten Felder auf den aktuellen Stand übertragen: Was ein anderes Gerät inzwischen geändert hat, bleibt erhalten
function rebase(orig, edited) {
  const cur = bookById(edited.id);
  if (!cur) return edited;
  const c = { ...cur };
  for (const k of bookKeys(orig, edited)) if ((orig[k] || '') !== (edited[k] || '')) c[k] = edited[k] || '';
  return c;
}
// Ergebnisse aus Hintergrundläufen: patches = [{id, feld: wert, …}]
const patchBooks = patches =>
  saveMany(() =>
    patches
      .map(({ id, ...ch }) => {
        const cur = bookById(id);
        return cur && { ...cur, ...ch };
      })
      .filter(Boolean)
  );
/* Wunschliste: eigene Einträge neben den Büchern (cfg „wish:<id>“), zählen also nirgends als Buch mit */
let wishes = [];
function takeWishes(cfg) {
  wishes = Object.entries(cfg || {})
    .filter(([k, v]) => k.startsWith('wish:') && v && (v.title || v.isbn))
    .map(([k, v]) => ({ ...v, id: k.slice(5) }))
    .sort((a, b) => String(b.added).localeCompare(String(a.added)));
}
async function putWish(w) {
  const { id, ...v } = w;
  wishes = [w, ...wishes.filter(x => x.id !== id)];
  await recordCfg('wish:' + id, v);
}
async function dropWish(id) {
  wishes = wishes.filter(x => x.id !== id);
  await recordCfg('wish:' + id, null);
}
const wishesFor = b =>
  wishes.filter(
    w =>
      (b.isbn && w.isbn === b.isbn) ||
      (sameTitle(b.title, w.title) && (!w.authors || !b.authors || lastName(w.authors).toLowerCase() === lastName(b.authors).toLowerCase()))
  );
async function addWish(b) {
  const w = {
    id: uid(),
    title: b.title || '',
    authors: b.authors || '',
    isbn: b.isbn || '',
    cover: b.cover || '',
    year: b.year || '',
    by: settings.me || '',
    added: new Date().toISOString()
  };
  await putWish(w);
  return w;
}
async function fulfilWishes(list) {
  const hit = wishes.length ? [...new Set(list.flatMap(wishesFor))] : [];
  for (const w of hit) await dropWish(w.id);
  if (hit.length)
    setTimeout(
      () =>
        toast(
          hit.length === 1
            ? `„${hit[0].title || hit[0].isbn}“ stand auf der Wunschliste${hit[0].by ? ' von ' + hit[0].by : ''} – erledigt`
            : hit.length + ' Wünsche erfüllt',
          4000
        ),
      600
    );
}
async function deleteBook(id) {
  await removeBook(id);
  afterChange();
}
async function removeBook(id) {
  if (!books.some(b => b.id === id)) return;
  await withLock(async () => {
    const en = makeEntry('del', 'book', id);
    await DB.run(['books', 'log'], (bs, ls) => {
      bs.delete(id);
      ls.put(en);
    });
    pendingCount++;
    books = books.filter(b => b.id !== id);
  });
}
async function recordCfg(key, value) {
  if (!DB.db) return;
  const en = makeEntry('put', 'cfg', key, { value: JSON.parse(JSON.stringify(value)) });
  try {
    await withLock(async () => {
      await DB.run(['log'], ls => {
        ls.put(en);
      });
      pendingCount++;
    });
    renderStatus();
    scheduleSync();
  } catch (e) {}
}
// zwei Ausgangsstände vereinen: pro Buch gewinnt der neuere
function mergeBases(a, b) {
  if (!a) return b;
  if (!b) return a;
  const m = new Map();
  for (const x of [...(a.books || []), ...(b.books || [])]) {
    const cur = m.get(x.id);
    if (!cur || (x.updated || '') > (cur.updated || '')) m.set(x.id, x);
  }
  const c = (b.cfgAt || '') >= (a.cfgAt || '') ? b : a;
  return { id: b.id, at: (a.at || '') > (b.at || '') ? a.at : b.at, books: [...m.values()], cfg: c.cfg || {}, cfgAt: c.cfgAt || '' };
}
// Ausgangsstand + Protokoll → aktueller Stand
function materialize(base, log) {
  const m = new Map((base.books || []).map(x => [x.id, x]));
  const cfg = { ...(base.cfg || {}) },
    cfgTs = {};
  const sorted = [...log].sort((x, y) => (x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : x.id < y.id ? -1 : 1));
  for (const e of sorted) {
    if (e.e === 'cfg') {
      if (e.ts > (cfgTs[e.eid] || base.cfgAt || '')) {
        cfg[e.eid] = e.f && e.f.value;
        cfgTs[e.eid] = e.ts;
      }
      continue;
    }
    if (e.e !== 'book') continue;
    const cur = m.get(e.eid);
    if (cur && (cur.updated || '') >= e.ts) continue; // der Stand ist schon neuer
    if (e.op === 'del') {
      m.set(e.eid, { id: e.eid, deleted: e.ts, updated: e.ts });
      continue;
    }
    if (!cur || cur.deleted) {
      // neu angelegt (oder nach Löschen neu)
      if (!e.f || !(e.f.title || e.f.isbn || e.f.photo)) continue;
      m.set(e.eid, { ...cleanBook({}), ...e.f, id: e.eid, updated: e.ts });
      continue;
    }
    m.set(e.eid, { ...cur, ...e.f, updated: e.ts });
  }
  return { books: [...m.values()].filter(x => !x.deleted).map(x => cleanBook(x)), cfg };
}
