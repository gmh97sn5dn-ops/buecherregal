'use strict';
/* ---------- Familien-Bibliothek auf GitHub (privates Repository) ----------
   stand/*.json          Ausgangsstand (Backup-Stand, wird von Hand hochgeladen)
   log/<gerät>/*.json    Änderungen; jedes Gerät schreibt nur seine eigenen Dateien */
const CLOUD_KEY = 'buecherregal.cloud',
  CHUNK_MAX = 300000;
let cloud = null,
  cloudState = { st: 'idle', at: '' },
  syncing = false,
  syncAgain = false,
  syncTimer = 0;
try {
  cloud = JSON.parse(localStorage.getItem(CLOUD_KEY) || 'null');
} catch (e) {}
const defaultRepo = () => (/^(.+)\.github\.io$/.exec(location.hostname) || [, 'dein-name'])[1] + '/buecherregal-daten';
const countOpen = log => log.filter(e => (cloud ? !e.c : e.pending)).length;
const stripEntry = ({ pending, c, ...e }) => e;
// data: Text oder Bytes (Uint8Array)
function b64(data) {
  const u = typeof data === 'string' ? new TextEncoder().encode(data) : data,
    p = [];
  for (let i = 0; i < u.length; i += 32768) p.push(String.fromCharCode.apply(null, u.subarray(i, i + 32768)));
  return btoa(p.join(''));
}
async function gh(cfg, path, { method = 'GET', body, accept = 'application/vnd.github+json', as = 'json', ms = 60000 } = {}) {
  const ac = new AbortController(),
    t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch('https://api.github.com/repos/' + cfg.repo + path, {
      method,
      signal: ac.signal,
      cache: 'no-store',
      headers: { Authorization: 'Bearer ' + cfg.token, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (!r.ok) {
      const e = new Error('GitHub ' + r.status);
      e.status = r.status;
      e.limited = r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0';
      throw e;
    }
    return await r[as]();
  } finally {
    clearTimeout(t);
  }
}
const encPath = p => '/contents/' + p.split('/').map(encodeURIComponent).join('/');
const ghBlob = sha => gh(cloud, '/git/blobs/' + sha, { accept: 'application/vnd.github.raw+json', as: 'text', ms: 120000 });
async function ghTree() {
  try {
    const j = await gh(cloud, '/git/trees/HEAD?recursive=1');
    return j.tree.filter(x => x.type === 'blob');
  } catch (e) {
    if (e.status === 409) return [];
    throw e;
  } // 409 = Repository ist noch leer
}
async function ghPut(path, data, message, sha) {
  const j = await gh(cloud, encPath(path), { method: 'PUT', ms: 180000, body: { message, content: b64(data), ...(sha ? { sha } : {}) } });
  return j.content.sha;
}
async function ghSha(path) {
  try {
    return (await gh(cloud, encPath(path), { accept: 'application/vnd.github.object+json' })).sha;
  } catch (e) {
    if (e.status === 404) return '';
    throw e;
  }
}
const isStand = p => /^(stand\/)?[^/]+\.json$/i.test(p),
  isLog = p => /^log\/.+\.json$/i.test(p),
  isArtLog = p => /^kunst\/log\/.+\.json$/i.test(p);
// Backup-Stand oder Familiendatei → Ausgangsstand + Protokoll
function readStand(j) {
  if (!j || j.app !== FILE_APP) return null;
  if (+j.version > FILE_VERSION) throw Object.assign(new Error('Version'), { status: 'version' });
  if (j.base) return { base: j.base, log: j.log || [] };
  if (!Array.isArray(j.books)) return null;
  const at = j.exported || '',
    cfg = {};
  if (j.owners) cfg.owners = j.owners;
  if (j.locations) cfg.locations = j.locations;
  for (const { id, ...w } of j.wishes || []) if (id) cfg['wish:' + id] = w;
  return {
    base: { id: 's-' + at, at, books: j.books.map(b => ({ ...cleanBook(b), updated: b.updated || b.added || at })), cfg, cfgAt: at },
    log: []
  };
}
async function fetchFiles(list) {
  const out = { bases: [], entries: [], files: {}, bad: 0 };
  let i = 0;
  const work = async () => {
    while (i < list.length) {
      const f = list[i++],
        txt = await ghBlob(f.sha);
      let j = null;
      try {
        j = JSON.parse(txt);
      } catch (e) {
        out.bad++;
        out.files[f.path] = f.sha;
        continue;
      }
      if (isLog(f.path) || isArtLog(f.path)) (j.entries || []).forEach(e => out.entries.push({ ...e, c: f.path }));
      else {
        const s = readStand(j);
        if (s) {
          out.bases.push(s.base);
          s.log.forEach(e => out.entries.push({ ...stripEntry(e), c: f.path }));
        }
      }
      out.files[f.path] = f.sha;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return out;
}
function takeState(base, log) {
  const st = materialize(base, log);
  books = st.books;
  pendingCount = countOpen(log);
  takeWishes(st.cfg);
  if (Array.isArray(st.cfg.owners) && st.cfg.owners.length) settings.owners = st.cfg.owners;
  if (Array.isArray(st.cfg.locations) && st.cfg.locations.length) settings.locations = st.cfg.locations;
  lastTs = newestTs(log, lastTs);
  saveSettings();
  return st;
}
function writeAll(st, base, log, meta) {
  return DB.run(['books', 'log', 'meta'], (bs, ls, ms) => {
    bs.clear();
    st.books.forEach(b => bs.put(b));
    ls.clear();
    log.forEach(e => ls.put(e));
    ms.put(base, 'base');
    ms.put(meta, 'sync');
  });
}
// Erstes Verbinden: gemeinsamer Stand gilt; was nur auf diesem Gerät steht, wird als Änderung nachgetragen
function planAdopt(remote, localLog) {
  const base = remote.bases.reduce((a, b) => mergeBases(a, b), null);
  const rlog = [...new Map(remote.entries.map(e => [e.id, e])).values()],
    rids = new Set(rlog.map(e => e.id));
  const rmap = new Map(materialize(base, rlog).books.map(b => [b.id, b])),
    gone = new Set(rlog.filter(e => e.op === 'del').map(e => e.eid));
  const keep = localLog
    .filter(e => {
      if (rids.has(e.id)) return false;
      if (e.e === 'cfg') return e.ts > (base.cfgAt || '');
      const r = rmap.get(e.eid);
      return !!r && e.ts > (r.updated || '');
    })
    .map(e => ({ ...stripEntry(e), pending: 1 }));
  const kept = new Set(keep.map(e => e.eid)),
    synth = [];
  let missing = 0;
  for (const b of books) {
    const r = rmap.get(b.id);
    if (gone.has(b.id) || kept.has(b.id)) continue;
    if (r && (b.updated || '') <= (r.updated || '')) continue;
    const f = bookDiff(r, b);
    if (!Object.keys(f).length) continue;
    if (!r) missing++;
    synth.push({
      id: entryId(),
      ts: b.updated || nextTs(),
      dev: DEVICE_ID,
      user: settings.me || '',
      op: 'put',
      e: 'book',
      eid: b.id,
      f,
      pending: 1,
      neu: !r
    });
  }
  return { base, rlog, keep, synth, missing };
}
async function adoptRemote(remote) {
  const first = planAdopt(remote, await DB.all('log'));
  let addMissing = true;
  if (first.missing)
    addMissing = confirm(
      `${first.missing} ${first.missing === 1 ? 'Buch steht' : 'Bücher stehen'} nur auf diesem Gerät, nicht in der Familien-Bibliothek.\n\nOK = mit hochladen\nAbbrechen = hier verwerfen`
    );
  await withLock(async () => {
    const p = planAdopt(remote, await DB.all('log'));
    const log = [...p.rlog, ...p.keep, ...p.synth.filter(e => addMissing || !e.neu).map(({ neu, ...e }) => e)];
    await writeAll(takeState(p.base, log), p.base, log, { files: remote.files });
  });
  return books.length;
}
async function applyRemote(remote) {
  let news = [];
  await withLock(async () => {
    const local = await DB.all('log'),
      map = new Map(local.map(e => [e.id, e]));
    for (const e of remote.entries) {
      const k = map.get(e.id);
      if (!k) {
        news.push(e);
        map.set(e.id, e);
      } else if (!k.c) map.set(e.id, { ...k, c: e.c });
    }
    const base = remote.bases.reduce((a, b) => mergeBases(a, b), await DB.getMeta('base')),
      log = [...map.values()];
    const meta = (await DB.getMeta('sync')) || { files: {} };
    Object.assign(meta.files, remote.files);
    await writeAll(takeState(base, log), base, log, meta);
  });
  return news;
}
// Eigene Änderungen hochladen: db = Bücher oder Kunst, dir = Ordner im Repository, done(offen) nach jeder Datei
async function pushLocal(db, dir, done) {
  for (let round = 0; round < 200; round++) {
    const log = await db.all('log'),
      open = log.filter(e => !e.c).sort((a, b) => (a.ts < b.ts ? -1 : 1));
    if (!open.length) return;
    const meta = (await db.getMeta('sync')) || { files: {} };
    let cur = meta.cur,
      have = cur ? log.filter(e => e.c === cur.path).map(stripEntry) : [],
      size = JSON.stringify(have).length;
    if (!cur || size > CHUNK_MAX) {
      cur = { path: `${dir}/${DEVICE_ID}/${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}.json`, sha: '' };
      have = [];
      size = 0;
    }
    const take = [];
    for (const e of open) {
      const n = JSON.stringify(stripEntry(e)).length;
      if (take.length && size + n > CHUNK_MAX) break;
      take.push(e);
      size += n;
    }
    const all = new Map([...have, ...take.map(stripEntry)].map(e => [e.id, e]));
    let sha = cur.sha,
      newSha = '',
      foreign = false;
    for (let n = 0; !newSha; n++) {
      try {
        newSha = await ghPut(
          cur.path,
          JSON.stringify({ app: FILE_APP, version: FILE_VERSION, kind: 'log', device: DEVICE_ID, entries: [...all.values()] }),
          `${settings.me || 'Gerät'}: ${take.length} ${take.length === 1 ? 'Änderung' : 'Änderungen'}`,
          sha
        );
      } catch (e) {
        if ((e.status !== 409 && e.status !== 422) || n >= 5) throw e; // jemand war schneller: neu ansetzen
        await sleep(300 * 2 ** n + Math.random() * 400);
        const s = await ghSha(cur.path);
        if (s && s !== sha) {
          const j = JSON.parse(await ghBlob(s));
          (j.entries || []).forEach(x => {
            if (!all.has(x.id)) {
              all.set(x.id, x);
              foreign = true;
            }
          });
        }
        sha = s;
      }
    }
    await withLock(async () => {
      const m = (await db.getMeta('sync')) || { files: {} };
      m.cur = { path: cur.path, sha: newSha };
      if (!foreign) m.files[cur.path] = newSha;
      await db.run(['log', 'meta'], (ls, ms) => {
        take.forEach(e => ls.put({ ...e, pending: 0, c: cur.path }));
        ms.put(m, 'sync');
      });
      done(countOpen(await db.all('log')));
    });
    renderStatus();
  }
}
const CLOUD_MSG = {
  busy: 'Gleiche ab …',
  ok: 'Alles abgeglichen',
  offline: 'Keine Verbindung – wird automatisch nachgeholt',
  auth: 'Der Zugangsschlüssel ist ungültig oder abgelaufen',
  perm: 'Der Schlüssel darf nicht schreiben (Contents: Read and write nötig)',
  missing: 'Repository nicht gefunden – Name oder Schlüssel prüfen',
  empty: 'Verbunden – es fehlt noch der Backup-Stand',
  public: 'Das Repository ist öffentlich. Kunst wird erst abgeglichen, wenn es auf „Private“ steht',
  version: 'Bitte zuerst die App aktualisieren',
  error: 'Abgleich fehlgeschlagen – wird erneut versucht',
  idle: 'Noch nicht abgeglichen'
};
const errState = e =>
  e.limited
    ? 'error'
    : e.status === 401
      ? 'auth'
      : e.status === 403
        ? 'perm'
        : e.status === 404
          ? 'missing'
          : e.status === 'version' || e.status === 'public'
            ? e.status
            : e.status
              ? 'error'
              : 'offline';
function setCloudState(st) {
  cloudState = { st, at: st === 'ok' ? new Date().toISOString() : cloudState.at };
  renderStatus();
  renderCloudPanel();
}
function scheduleSync(ms = 4000) {
  if (!cloud || syncTimer) return;
  syncTimer = setTimeout(() => {
    syncTimer = 0;
    syncNow();
  }, ms);
}
async function syncNow(loud) {
  if (!cloud || !DB.db) return false;
  if (syncing) {
    syncAgain = true;
    return false;
  }
  if (dlg.open || fin.open || artDlg.open) {
    scheduleSync(8000);
    return false;
  } // nicht unter einem offenen Buch umbauen
  syncing = true;
  setCloudState('busy');
  let ok = false;
  try {
    const tree = await ghTree(),
      files = tree.filter(f => isStand(f.path) || isLog(f.path)),
      meta = await DB.getMeta('sync');
    let ready = !!meta;
    const want = files.filter(f => !meta || meta.files[f.path] !== f.sha);
    if (!meta && !files.some(f => isStand(f.path))) setCloudState('empty');
    else {
      const remote = await fetchFiles(want);
      if (!meta) {
        if (!remote.bases.length) setCloudState('empty');
        else {
          const n = await adoptRemote(remote);
          ready = true;
          refreshAfterSync();
          toast(`Verbunden: ${n} Bücher`, 4000);
        }
      } else if (want.length) {
        const news = await applyRemote(remote);
        refreshAfterSync();
        const who = [...new Set(news.map(e => e.user).filter(u => u && u !== settings.me))];
        if (news.length)
          toast(`${news.length} neue ${news.length === 1 ? 'Änderung' : 'Änderungen'}${who.length ? ' von ' + who.join(', ') : ''}`, 4000);
        else if (remote.bases.length) toast('Neuer Backup-Stand übernommen');
      }
      if (ready) {
        await pushLocal(DB, 'log', n => (pendingCount = n));
        await syncArt(tree);
        setCloudState('ok');
        ok = true;
        if (loud) toast('Alles abgeglichen');
      }
    }
  } catch (e) {
    console.warn('Abgleich', e);
    setCloudState(errState(e));
    if (loud) toast(CLOUD_MSG[cloudState.st], 5000);
  }
  syncing = false;
  if (syncAgain) {
    syncAgain = false;
    scheduleSync(1500);
  }
  return ok;
}
function refreshAfterSync() {
  const a = document.activeElement;
  afterChange();
  refreshPending();
  if (currentTab === 'settings' && !(a && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) renderSettings();
}
async function connectCloud(cfg, me) {
  cfg = {
    repo: String(cfg.repo || '')
      .trim()
      .replace(/^https?:\/\/github\.com\//, '')
      .replace(/\/+$|\.git$/g, ''),
    token: String(cfg.token || '').trim()
  };
  if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo) || !cfg.token) {
    toast('Bitte Repository und Zugangsschlüssel angeben.', 4000);
    return false;
  }
  toast('Verbinde …', 8000);
  try {
    const r = await gh(cfg, '');
    if (!r.private) {
      alert('Dieses Repository ist öffentlich. Bitte stell es auf GitHub auf „Private“, sonst kann jeder eure Bücherliste sehen.');
      return false;
    }
  } catch (e) {
    toast(CLOUD_MSG[errState(e)], 6000);
    return false;
  }
  if (cloud && cloud.repo !== cfg.repo) await forgetSync();
  cloud = cfg;
  try {
    localStorage.setItem(CLOUD_KEY, JSON.stringify(cfg));
  } catch (e) {}
  if (me) {
    settings.me = me;
    settings.currentOwner = me;
    saveSettings();
    renderScanOwners();
  }
  pendingCount = countOpen(await DB.all('log'));
  hideChooser();
  renderSettings();
  await syncNow();
  return true;
}
const forgetSync = () =>
  Promise.all(
    [DB, ART].map(db =>
      db.run(['meta'], ms => {
        ms.delete('sync');
      })
    )
  );
async function disconnectCloud() {
  if (!confirm('Dieses Gerät trennen? Die Bücher bleiben hier gespeichert, werden aber nicht mehr abgeglichen.')) return;
  cloud = null;
  try {
    localStorage.removeItem(CLOUD_KEY);
  } catch (e) {}
  await forgetSync();
  pendingCount = countOpen(await DB.all('log'));
  renderStatus();
  renderSettings();
}
async function uploadStand(file) {
  let txt, s;
  try {
    txt = await file.text();
    s = readStand(JSON.parse(txt));
  } catch (e) {
    s = null;
  }
  if (!s) {
    toast('Das ist kein Backup-Stand. Bitte die .json-Datei wählen (nicht die .csv).', 6000);
    return;
  }
  if (!confirm(`„${file.name}“ mit ${(s.base.books || []).length} Büchern als Ausgangsstand hochladen?`)) return;
  toast('Lade hoch …', 60000);
  const path = 'stand/' + file.name.replace(/[^\w.\- äöüÄÖÜß]/g, '_');
  try {
    await ghPut(path, txt, 'Backup-Stand hochgeladen', await ghSha(path));
  } catch (e) {
    toast('Hochladen fehlgeschlagen: ' + CLOUD_MSG[errState(e)], 6000);
    return;
  }
  toast('Backup-Stand hochgeladen');
  await syncNow();
}
function renderCloudPanel() {
  const el = $('#cloud-panel');
  if (!el) return;
  if (!cloud) {
    el.innerHTML =
      '<div class="filebox"><div class="big">Noch nicht verbunden</div>Deine Bücher liegen nur auf diesem Gerät.</div><div class="row" style="margin-top:10px"><button class="btn" type="button" data-cl="connect">Verbinden …</button></div>';
    return;
  }
  const bad = !['ok', 'busy', 'idle'].includes(cloudState.st);
  el.innerHTML = `<div class="filebox"><div class="big">${bad ? '⚠ ' : ''}${esc(CLOUD_MSG[cloudState.st])}</div>${openCount() ? `${openCount()} ${openCount() === 1 ? 'Änderung wartet' : 'Änderungen warten'} noch<br>` : ''}${cloudState.at ? 'Zuletzt abgeglichen: ' + fmtTime(cloudState.at) : ''}</div>
    <div class="row" style="margin-top:10px"><button class="btn sec" type="button" data-cl="sync">Jetzt abgleichen</button>${cloudState.st === 'empty' ? '<button class="btn" type="button" data-cl="stand">Backup-Stand hochladen …</button>' : ''}${cloudState.st === 'auth' ? '<button class="btn" type="button" data-cl="connect">Neu verbinden …</button>' : ''}</div>
    <div class="admin-only" style="margin-top:10px"><div class="muted small">Repository: ${esc(cloud.repo)}</div><div class="row" style="margin-top:8px"><button class="btn" type="button" data-cl="qr">Gerät freischalten (QR-Code)</button>${cloudState.st !== 'empty' ? '<button class="btn ghost sm" type="button" data-cl="stand">Backup-Stand hochladen …</button>' : ''}<button class="btn ghost sm" type="button" data-cl="connect">Zugang ändern</button><button class="btn ghost sm" type="button" data-cl="off">Gerät trennen</button></div></div>`;
}
function cloudClick(a) {
  if (a === 'sync') syncNow(true);
  else if (a === 'connect') showChooser();
  else if (a === 'off') disconnectCloud();
  else if (a === 'qr') showGrant();
  else if (a === 'stand') {
    const i = $('#stand-file');
    i.value = '';
    i.click();
  }
}

/* ---------- Gerät freischalten: QR zeigen und lesen ---------- */
let grantTimer = 0;
async function showGrant() {
  try {
    await loadZXing();
  } catch (e) {
    toast('QR-Code braucht eine Internetverbindung.');
    return;
  }
  $('#gr-me').innerHTML = ownerNames()
    .filter(n => n !== settings.me)
    .concat(settings.me)
    .map(n => `<option>${esc(n)}</option>`)
    .join('');
  drawGrant();
  $('#grant').hidden = false;
  clearTimeout(grantTimer);
  grantTimer = setTimeout(hideGrant, 180000);
}
function hideGrant() {
  clearTimeout(grantTimer);
  $('#grant').hidden = true;
  const c = $('#gr-qr');
  c.width = c.height = 1;
}
function drawGrant() {
  const code = ZXing.QRCodeEncoder.encode(
    ['BR1', cloud.repo, $('#gr-me').value.replace(/\|/g, ' '), cloud.token].join('|'),
    ZXing.QRCodeDecoderErrorCorrectionLevel.L,
    new Map([[ZXing.EncodeHintType.CHARACTER_SET, 'UTF-8']])
  );
  const m = code.getMatrix(),
    n = m.getWidth(),
    q = 4,
    s = 8,
    c = $('#gr-qr');
  c.width = c.height = (n + 2 * q) * s;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#000';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (m.get(j, i) === 1) x.fillRect((j + q) * s, (i + q) * s, s, s);
}
function parseGrant(t) {
  const p = String(t).split('|');
  return p[0] === 'BR1' && p.length === 4 ? { repo: p[1], me: p[2], token: p[3] } : null;
}
const QrScan = {
  stream: null,
  on: false,
  async start() {
    Scanner.stop();
    $('#qrscan').hidden = false;
    $('#qr-msg').textContent = 'Kamera wird gestartet …';
    this.on = true;
    try {
      await loadZXing();
      this.stream = await openCamera();
      if (!this.on) return this.stop();
      const v = $('#qr-video');
      v.srcObject = this.stream;
      await v.play().catch(() => {});
      $('#qr-msg').textContent = 'Halte die Kamera auf den QR-Code auf dem anderen Gerät.';
      const r = new ZXing.MultiFormatReader();
      r.setHints(zxingHints(ZXing.BarcodeFormat.QR_CODE));
      const c = document.createElement('canvas'),
        ctx = c.getContext('2d', { willReadFrequently: true });
      while (this.on) {
        const w = v.videoWidth,
          h = v.videoHeight;
        if (w) {
          const side = Math.min(w, h),
            o = Math.min(720, side);
          c.width = c.height = o;
          ctx.drawImage(v, (w - side) / 2, (h - side) / 2, side, side, 0, 0, o, o);
          const t = zxingRead(r, ctx, o, o);
          if (t) {
            const g = parseGrant(t);
            if (g) {
              beep();
              this.stop();
              await connectCloud(g, g.me);
              return;
            }
            $('#qr-msg').textContent = 'Das ist nicht der richtige QR-Code. Er steht auf dem anderen Gerät unter „Gerät freischalten“.';
          }
        }
        await sleep(160);
      }
    } catch (e) {
      $('#qr-msg').textContent =
        e && e.name === 'NotAllowedError' ? 'Kein Zugriff auf die Kamera. Bitte erlauben und erneut versuchen.' : 'Die Kamera ist nicht verfügbar.';
    }
  },
  stop() {
    this.on = false;
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    $('#qr-video').srcObject = null;
    $('#qrscan').hidden = true;
  }
};
