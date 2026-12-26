'use strict';
/* ---------- Kunst: Speicher, Abgleich, Export und Import ----------
   Eigene Datenbank und eigene Dateien, getrennt von den Büchern:
   kunst/log/<gerät>/*.json   Änderungen mit kleinen Vorschaubildern
   kunst/bilder/<id>.jpg      Fotos in hoher Auflösung, je Foto eine Datei, die sich nie mehr ändert */
const ART = makeDb('buecherregal-kunst', 1, { items: 'id', log: 'id', pics: 'id', meta: null });
const ART_APP = 'buecherregal-kunst',
  ART_VERSION = 1;
const PIC_SLOTS = [1, 2, 3];
const PIC_MAX = 2400,
  PIC_QUALITY = 0.86;
// Feld → Bezeichnung (auch für CSV, Import-Vorschau und die Anleitung in der Exportdatei)
const ART_LABELS = {
  title: 'Titel',
  artist: 'Künstler/in',
  artistInfo: 'Über die Person',
  kind: 'Art',
  technique: 'Technik',
  support: 'Material',
  height: 'Höhe cm',
  width: 'Breite cm',
  depth: 'Tiefe cm',
  year: 'Jahr',
  edition: 'Auflage',
  signature: 'Signatur',
  frame: 'Rahmen',
  condition: 'Zustand',
  description: 'Beschreibung',
  owner: 'Gehört',
  location: 'Standort',
  price: 'Kaufpreis',
  currency: 'Währung',
  boughtOn: 'Gekauft am',
  boughtFrom: 'Gekauft bei',
  provenance: 'Herkunft',
  insurance: 'Versicherung',
  insights: 'Einordnung',
  note: 'Notiz'
};
const ART_FIELDS = ['id', ...Object.keys(ART_LABELS), ...PIC_SLOTS.flatMap(n => ['pic' + n, 'thumb' + n]), 'added', 'updated'];
// Bewertungen: je ein Feld val@<id> mit JSON {date, amount, currency, source}, damit zwei Geräte gleichzeitig ergänzen können
const isVal = k => k.startsWith('val@');
const artKeys = (...as) => [...ART_FIELDS, ...new Set(as.flatMap(a => Object.keys(a || {}).filter(isVal)))];
let art = [],
  artPending = 0;
const openCount = () => pendingCount + artPending;
const artById = id => art.find(a => a.id === id);
function cleanArt(a) {
  const o = {};
  for (const k of artKeys(a)) {
    const v = String(a[k] ?? '').trim();
    if (v || !isVal(k)) o[k] = v;
  }
  return o;
}
function valuations(a) {
  const out = [];
  for (const k of Object.keys(a).filter(isVal)) {
    try {
      out.push({ ...JSON.parse(a[k]), id: k.slice(4) });
    } catch (e) {}
  }
  return out.sort((x, y) => String(y.date).localeCompare(String(x.date)) || y.id.localeCompare(x.id)); // neueste zuerst
}
// „1.250,50“, „1250.5“ oder „€ 1.250“ → „1250.5“; ohne Zahl leer
function parseMoney(v) {
  let t = String(v ?? '').replace(/[^\d.,]/g, '');
  const dec = /[.,]\d{1,2}$/.test(t) ? t.search(/[.,]\d{1,2}$/) : t.length;
  t = t.slice(0, dec).replace(/[.,]/g, '') + t.slice(dec).replace(',', '.');
  return t && isFinite(+t) ? String(+t) : '';
}
// aktueller Wert: neueste Bewertung, sonst der Kaufpreis
function artValue(a) {
  const v = valuations(a)[0];
  if (v) return { amount: +v.amount, currency: v.currency || 'EUR', date: v.date };
  return a.price ? { amount: +a.price, currency: a.currency || 'EUR', date: a.boughtOn, bought: true } : null;
}

/* ---------- Speichern ---------- */
// patches: [{id, feld: wert, …}] oder eine Funktion, die sie im neuesten Stand berechnet; pics: neue Fotos [{id, buf}]
function patchArt(patches, pics = []) {
  return withLock(async () => {
    const entries = [],
      out = [];
    for (const { id, ...ch } of typeof patches === 'function' ? patches() : patches) {
      const prev = artById(id),
        next = cleanArt({ ...(prev || { added: new Date().toISOString() }), ...ch, id });
      const f = {};
      for (const k of artKeys(prev, next)) if (k !== 'id' && k !== 'updated' && ((prev && prev[k]) || '') !== (next[k] || '')) f[k] = next[k] || '';
      if (!Object.keys(f).length) continue;
      const en = makeEntry('put', 'art', id, f);
      next.updated = en.ts;
      entries.push(en);
      out.push(next);
    }
    if (!entries.length) return out;
    await ART.run(['items', 'log', 'pics'], (is, ls, ps) => {
      out.forEach(a => is.put(a));
      entries.forEach(e => ls.put(e));
      pics.forEach(p => ps.put(p));
    });
    artPending += entries.length;
    const ids = new Set(out.map(a => a.id));
    art = [...out, ...art.filter(a => !ids.has(a.id))];
    return out;
  }).then(out => {
    for (const a of out) {
      ensureOwner(a.owner);
      ensureLocation(a.location);
    }
    afterArt();
    return out;
  });
}
async function deleteArt(id) {
  await withLock(async () => {
    if (!artById(id)) return;
    const en = makeEntry('del', 'art', id);
    await ART.run(['items', 'log'], (is, ls) => {
      is.delete(id);
      ls.put(en);
    });
    artPending++;
    art = art.filter(a => a.id !== id);
  });
  afterArt();
}
function afterArt() {
  if (artPending) scheduleSync();
  renderArt();
  renderStatus();
}
// Alle Änderungen der Reihe nach → aktueller Stand
function materializeArt(log) {
  const m = new Map();
  for (const e of [...log].sort((x, y) => (x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : x.id < y.id ? -1 : 1))) {
    if (e.e !== 'art') continue;
    if (e.op === 'del') m.delete(e.eid);
    else if (m.has(e.eid) || (e.f && e.f.added)) m.set(e.eid, { ...m.get(e.eid), ...e.f, id: e.eid, updated: e.ts }); // nach dem Löschen zählt nur eine Neuanlage
  }
  return [...m.values()].map(cleanArt);
}
async function loadArt() {
  await ART.open();
  art = await ART.all();
  const log = await ART.all('log');
  artPending = countOpen(log);
  lastTs = newestTs(log, lastTs);
}
async function wipeArt() {
  await ART.run(['items', 'log', 'pics', 'meta'], (...stores) => stores.forEach(s => s.clear()));
  art = [];
  artPending = 0;
}

/* ---------- Fotos ---------- */
const picPath = id => `kunst/bilder/${id}.jpg`;
const picIds = a => PIC_SLOTS.map(n => a['pic' + n]).filter(Boolean);
// neu gespeichert, dadurch ohne Aufnahmeort und andere versteckte Angaben
async function toJpeg(file) {
  const c = await imageCanvas(file, PIC_MAX),
    blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', PIC_QUALITY));
  if (!blob) throw new Error('Foto nicht lesbar');
  return blob;
}
async function makePic(file, slot) {
  const blob = await toJpeg(file);
  return { id: 'p-' + uid(), buf: await blob.arrayBuffer(), thumb: await makeThumb(blob, slot) };
}
const makeThumb = async (blob, slot) => (await imageCanvas(blob, slot === 1 ? 480 : 240)).toDataURL('image/jpeg', 0.72);
// Foto in voller Größe: vom Gerät, sonst aus dem Repository (und dann hier behalten)
async function picBytes(id) {
  const p = await ART.read('pics', id);
  if (p) return p.buf;
  if (!cloud) return null;
  const buf = await gh(cloud, encPath(picPath(id)), { accept: 'application/vnd.github.raw+json', as: 'arrayBuffer', ms: 120000 });
  await ART.run(['pics'], ps => {
    ps.put({ id, buf });
  }).catch(() => {}); // Speicher voll: dann eben nur anzeigen
  return buf;
}

/* ---------- Abgleich (läuft nach den Büchern, siehe syncNow) ---------- */
let artRepoPrivate = '';
async function syncArt(tree) {
  const files = tree.filter(f => isArtLog(f.path)),
    meta = await ART.getMeta('sync');
  const want = files.filter(f => !meta || meta.files[f.path] !== f.sha);
  if (want.length || !meta) {
    const remote = await fetchFiles(want);
    let news = [];
    await withLock(async () => {
      // beim ersten Abgleich mit einem Repository gilt alles, was dort fehlt, als noch nicht hochgeladen
      const map = new Map((await ART.all('log')).map(e => [e.id, meta ? e : { ...stripEntry(e), pending: 1 }]));
      for (const e of remote.entries) {
        const k = map.get(e.id);
        if (!k) news.push(e);
        if (!k || !k.c) map.set(e.id, e);
      }
      const log = [...map.values()],
        items = materializeArt(log),
        m = (await ART.getMeta('sync')) || { files: {} };
      Object.assign(m.files, remote.files);
      await ART.run(['items', 'log', 'meta'], (is, ls, ms) => {
        is.clear();
        items.forEach(a => is.put(a));
        ls.clear();
        log.forEach(e => ls.put(e));
        ms.put(m, 'sync');
      });
      art = items;
      artPending = countOpen(log);
      lastTs = newestTs(log, lastTs);
    });
    renderArt();
    const who = [...new Set(news.map(e => e.user).filter(u => u && u !== settings.me))];
    if (news.length && meta)
      toast(`Kunst: ${news.length} neue ${news.length === 1 ? 'Änderung' : 'Änderungen'}${who.length ? ' von ' + who.join(', ') : ''}`, 4000);
  }
  const there = new Set(tree.map(f => f.path)),
    missing = [...new Set(art.flatMap(picIds))].filter(id => !there.has(picPath(id)));
  if (!missing.length && !artPending) return;
  // Werte und Standorte dürfen nie in ein öffentliches Repository
  if (artRepoPrivate !== cloud.repo) {
    if (!(await gh(cloud, '')).private) throw Object.assign(new Error('Repository ist öffentlich'), { status: 'public' });
    artRepoPrivate = cloud.repo;
  }
  for (const id of missing) {
    const p = await ART.read('pics', id); // fehlt es hier, lädt es das Gerät hoch, das es aufgenommen hat
    if (p) await putPic(id, p.buf);
  }
  await pushLocal(ART, 'kunst/log', n => (artPending = n));
}
async function putPic(id, buf) {
  for (let n = 0; ; n++) {
    try {
      return await ghPut(picPath(id), new Uint8Array(buf), `${settings.me || 'Gerät'}: 1 Foto`);
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      if (await ghSha(picPath(id))) return; // liegt schon dort
      if (n >= 5) throw e;
      await sleep(300 * 2 ** n + Math.random() * 400); // ein anderes Gerät schreibt gerade
    }
  }
}

/* ---------- Export: eine eigene JSON (bei vielen Fotos mehrere) und eine CSV ---------- */
const PART_MAX = 20e6;
const ART_GUIDE =
  'Kunstsammlung der Familie. Diese Datei kann ergänzt und in der App wieder importiert werden. Dabei „app“, „version“, „exported“ und jede „id“ unverändert lassen. ' +
  'Leere Felder ändern nichts. Fotos („photos“) dürfen in der Rückgabe fehlen. Längere Erkenntnisse gehören in „insights“, neue Schätzungen in „valuations“ (date JJJJ-MM-TT, amount als Zahl, currency, source; ohne „id“). Unsicheres bitte als unsicher kennzeichnen.';
// Stück → lesbare Form für die Datei (Fotos kommen extra dazu)
function artOut(a) {
  const o = { id: a.id };
  for (const k of Object.keys(ART_LABELS)) o[k] = a[k] || '';
  o.valuations = valuations(a).map(({ id, date, amount, currency, source }) => ({ id, date, amount: +amount, currency, source }));
  o.added = a.added;
  o.updated = a.updated;
  return o;
}
const dataUrl = blob =>
  new Promise((ok, err) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => err(r.error);
    r.readAsDataURL(blob);
  });
async function exportArt(withPics, progress = () => {}) {
  const list = [...art].sort((a, b) => coll.compare(a.title, b.title)),
    parts = [];
  let cur = null,
    missing = 0;
  for (const [i, a] of list.entries()) {
    progress(i, list.length);
    const photos = [];
    if (withPics)
      for (const n of PIC_SLOTS) {
        const id = a['pic' + n];
        if (!id) continue;
        const buf = await picBytes(id).catch(() => null);
        if (buf) photos.push({ id, slot: n, data: await dataUrl(new Blob([buf], { type: 'image/jpeg' })) });
        else missing++;
      }
    // als Blob ablegen, damit nicht alle Fotos gleichzeitig im Arbeitsspeicher liegen
    const piece = new Blob([JSON.stringify({ ...artOut(a), photos })]);
    if (!cur || (cur.size && cur.size + piece.size > PART_MAX)) parts.push((cur = { size: 0, items: [] }));
    cur.size += piece.size;
    cur.items.push(piece);
  }
  const d = localDay(),
    head = {
      app: ART_APP,
      version: ART_VERSION,
      exported: new Date().toISOString(),
      exportedBy: settings.me || '',
      guide: ART_GUIDE,
      labels: ART_LABELS
    };
  const files = parts.map(({ items }, i) => {
    const start = JSON.stringify({ ...head, part: i + 1, parts: parts.length }).slice(0, -1) + ',"items":[';
    return new File(
      [start, ...items.flatMap((p, j) => (j ? [',', p] : [p])), ']}'],
      `kunst-stand-${d}${parts.length > 1 ? `-teil-${i + 1}-von-${parts.length}` : ''}.json`,
      {
        type: 'application/json'
      }
    );
  });
  const rows = list.map(a => {
    const v = artValue(a);
    return [...Object.keys(ART_LABELS).map(k => a[k]), v && String(v.amount).replace('.', ','), v && v.currency, v && v.date, picIds(a).length];
  });
  files.push(
    new File([csvText([[...Object.values(ART_LABELS), 'Aktueller Wert', 'Währung Wert', 'Wert vom', 'Fotos'], ...rows])], `kunst-stand-${d}.csv`, {
      type: 'text/csv'
    })
  );
  return { files, missing };
}

/* ---------- Import ---------- */
// liest Dateien, ändert aber noch nichts: liefert, was sich ändern würde
async function planArtImport(texts) {
  const patches = [],
    pics = [],
    changes = [],
    log = await ART.all('log');
  let kept = 0,
    added = 0;
  for (const text of texts) {
    const j = JSON.parse(text);
    if (j.app !== ART_APP || !Array.isArray(j.items)) throw new Error('Das ist keine Kunst-Datei.');
    if (+j.version > ART_VERSION) throw new Error('Bitte zuerst die App aktualisieren.');
    for (const r of j.items) {
      if (!r || typeof r !== 'object') continue;
      const id = /^[\w-]{1,60}$/.test(r.id || '') ? r.id : uid(),
        cur = artById(id),
        p = { id };
      // was in der App nach dem Export geändert wurde, bleibt
      const newer = new Set(cur && j.exported ? log.filter(e => e.eid === id && e.ts > j.exported).flatMap(e => Object.keys(e.f || {})) : []);
      const put = (k, v) => {
        v = String(v ?? '').trim();
        if (!v || (cur && cur[k] === v)) return;
        if (newer.has(k)) kept++;
        else p[k] = v;
      };
      for (const k of Object.keys(ART_LABELS)) if (typeof r[k] !== 'object') put(k, k === 'price' ? parseMoney(r[k]) : r[k]);
      const have = cur ? valuations(cur) : [];
      for (const v of Array.isArray(r.valuations) ? r.valuations : []) {
        const val = {
          date: String(v.date || '').slice(0, 10),
          amount: parseMoney(v.amount),
          currency: String(v.currency || 'EUR'),
          source: String(v.source || '')
        };
        if (!val.amount) continue;
        const same = have.find(h => (v.id ? h.id === v.id : h.date === val.date && h.amount === val.amount && h.currency === val.currency));
        if (cur && v.id && !same) continue; // in der App inzwischen gelöscht
        put('val@' + (same ? same.id : /^[\w-]{1,60}$/.test(v.id || '') ? v.id : uid()), JSON.stringify(val));
      }
      for (const ph of Array.isArray(r.photos) ? r.photos : []) {
        const k = 'pic' + ph.slot;
        if (
          !PIC_SLOTS.includes(ph.slot) ||
          !/^data:image\/(jpeg|png|webp);base64,/.test(ph.data || '') ||
          (cur && (cur[k] === ph.id || newer.has(k)))
        )
          continue;
        try {
          let blob = await dataBlob(ph.data);
          if (blob.type !== 'image/jpeg') blob = await toJpeg(blob);
          const thumb = await makeThumb(blob, ph.slot),
            pid = /^[\w-]{1,60}$/.test(ph.id || '') ? ph.id : 'p-' + uid();
          pics.push({ id: pid, buf: await blob.arrayBuffer() });
          p[k] = pid;
          p['thumb' + ph.slot] = thumb;
        } catch (e) {} // unlesbares Foto: Rest trotzdem übernehmen
      }
      const keys = Object.keys(p).filter(k => k !== 'id' && !k.startsWith('thumb'));
      if (!keys.length || (!cur && !p.title && !p.pic1)) continue;
      if (!cur) {
        added++;
        if (!isNaN(Date.parse(r.added))) p.added = new Date(r.added).toISOString();
      }
      patches.push(p);
      changes.push(
        `${cur ? cur.title || p.title || 'Ohne Titel' : 'Neu: ' + (p.title || 'Ohne Titel')}${cur ? ': ' + [...new Set(keys.map(k => (isVal(k) ? 'Bewertung' : k.startsWith('pic') ? 'Foto' : ART_LABELS[k])))].join(', ') : ''}`
      );
    }
  }
  return { patches, pics, changes, added, updated: patches.length - added, kept };
}
function dataBlob(url) {
  const [head, body] = url.split(','),
    bin = atob(body),
    u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: head.slice(5, head.indexOf(';')) });
}
