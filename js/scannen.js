'use strict';
/* ---------- Scanner ---------- */
let actx = null;
function beep() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(),
      g = actx.createGain();
    o.frequency.value = 1400;
    g.gain.setValueAtTime(0.12, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.12);
    o.connect(g);
    g.connect(actx.destination);
    o.start();
    o.stop(actx.currentTime + 0.13);
  } catch (e) {}
  try {
    navigator.vibrate && navigator.vibrate(60);
  } catch (e) {}
}
let zxingLoad = null; // Barcode-Bibliothek liegt neben der App und wird erst beim ersten Scannen geladen
function loadZXing() {
  if (window.ZXing) return Promise.resolve();
  return (zxingLoad =
    zxingLoad ||
    new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'js/zxing-0.21.3.min.js';
      s.onload = res;
      s.onerror = e => {
        zxingLoad = null;
        s.remove();
        rej(e);
      };
      document.head.appendChild(s);
    }));
}
const zxingHints = format =>
  new Map([
    [ZXing.DecodeHintType.POSSIBLE_FORMATS, [format]],
    [ZXing.DecodeHintType.TRY_HARDER, true]
  ]);
function zxingRead(reader, ctx, w, h) {
  // Bildausschnitt → Text oder null
  const d = ctx.getImageData(0, 0, w, h).data,
    lum = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  try {
    return reader.decode(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.RGBLuminanceSource(lum, w, h)))).getText();
  } catch (e) {
    return null;
  } finally {
    reader.reset();
  }
}
const openCamera = () =>
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
  });
const anyDialog = () => !!document.querySelector('dialog[open]');
function scanStatus(t) {
  const e = $('#scan-status');
  if (e) e.textContent = t;
}
function camMsg(html) {
  const m = $('#cam-msg');
  if (html) {
    m.innerHTML = html;
    m.hidden = false;
  } else m.hidden = true;
  $('#reticle').hidden = !!html;
}
const Scanner = {
  running: false,
  starting: false,
  paused: false,
  stream: null,
  detector: null,
  zx: null,
  raf: 0,
  last: 0,
  decoding: false,
  cand: '',
  candN: 0,
  lastHit: '',
  lastHitAt: 0,
  canvas: document.createElement('canvas'),
  async start() {
    if (this.running || this.starting) return;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camMsg(
        'Die Kamera funktioniert nur, wenn die Seite über <b>https</b> geöffnet ist.<br><span class="small">ISBN unten eintippen geht trotzdem.</span>'
      );
      return;
    }
    this.starting = true;
    camMsg('Kamera wird gestartet …');
    try {
      this.stream = await openCamera();
      const v = $('#video');
      v.srcObject = this.stream;
      await v.play().catch(() => {});
      if (!this.detector && !this.zx) {
        if ('BarcodeDetector' in window) {
          try {
            const f = await window.BarcodeDetector.getSupportedFormats();
            if (f.includes('ean_13')) this.detector = new window.BarcodeDetector({ formats: ['ean_13'] });
          } catch (e) {}
        }
        if (!this.detector) {
          await loadZXing();
          this.zx = new ZXing.MultiFormatReader();
          this.zx.setHints(zxingHints(ZXing.BarcodeFormat.EAN_13));
        }
      }
      if (currentTab !== 'scan') {
        this.starting = false;
        this.stop();
        return;
      }
      this.running = true;
      camMsg('');
      updatePause();
      this.tick();
      this.initTorch();
      scanStatus(
        'Kamera aktiv · Erkennung: ' + (this.detector ? 'Browser' : 'ZXing') + ' · Barcode waagerecht in den Rahmen halten, ca. 15 cm Abstand'
      );
    } catch (e) {
      this.stop();
      scanStatus('Fehler: ' + ((e && e.name + ' ' + (e.message || '')) || e));
      if (e && e.name === 'NotAllowedError')
        camMsg(
          'Kein Zugriff auf die Kamera.<br><span class="small">Bitte in den Browser-Einstellungen erlauben und neu laden.</span><button class="btn sm" type="button" data-cam="start">Erneut versuchen</button>'
        );
      else if (!window.ZXing && !this.detector && this.stream)
        camMsg('Barcode-Erkennung konnte nicht geladen werden (offline?).<br><span class="small">ISBN unten eintippen.</span>');
      else camMsg('Kamera nicht verfügbar.<button class="btn sm" type="button" data-cam="start">Erneut versuchen</button>');
    }
    this.starting = false;
  },
  // Lampe: nur anbieten, wenn die Kamera sie steuern lässt; bleibt an, bis man sie ausschaltet oder die App schließt
  torchOn: false,
  async initTorch() {
    const st = this.stream,
      tr = st && st.getVideoTracks()[0];
    if (!tr || !tr.getCapabilities) return;
    for (let i = 0; i < 4 && this.stream === st; i++) {
      // manche Geräte melden die Lampe erst kurz nach dem Start
      if (tr.getCapabilities().torch) {
        $('#torch').hidden = false;
        if (this.torchOn) await this.setTorch(true);
        return;
      }
      await sleep(400);
    }
  },
  async setTorch(on) {
    const tr = this.stream && this.stream.getVideoTracks()[0];
    if (!tr) return;
    try {
      await tr.applyConstraints({ advanced: [{ torch: on }] });
      this.torchOn = on;
    } catch (e) {
      this.torchOn = false;
      toast('Die Lampe lässt sich gerade nicht schalten');
    }
    $('#torch').setAttribute('aria-pressed', String(this.torchOn));
    $('#torch span').textContent = this.torchOn ? 'Licht aus' : 'Licht';
  },
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    $('#torch').hidden = true;
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    const v = $('#video');
    if (v) v.srcObject = null;
  },
  tick() {
    if (!this.running) return;
    const now = performance.now();
    if (!this.paused && !this.decoding && now - this.last > 130 && !anyDialog()) {
      this.last = now;
      this.decoding = true;
      this.decode()
        .then(c => {
          if (c) this.onCode(c);
        })
        .catch(() => {})
        .finally(() => {
          this.decoding = false;
        });
    }
    this.raf = requestAnimationFrame(() => this.tick());
  },
  async decode() {
    const v = $('#video');
    const vw = v.videoWidth,
      vh = v.videoHeight;
    if (!vw || v.readyState < 2) return null;
    const sw = Math.round(vw * 0.9),
      sh = Math.round(vh * 0.5),
      sx = (vw - sw) >> 1,
      sy = (vh - sh) >> 1;
    const sc = Math.min(1, 1000 / sw),
      cw = Math.round(sw * sc),
      ch = Math.round(sh * sc);
    const c = this.canvas;
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cw, ch);
    if (this.detector) {
      const r = await this.detector.detect(c);
      return r[0] ? r[0].rawValue : null;
    }
    return zxingRead(this.zx, ctx, cw, ch);
  },
  onCode(raw) {
    const isbn = normIsbn(raw);
    const now = Date.now();
    if (!isbn) {
      if (now - this.lastHitAt > 3000) {
        this.lastHitAt = now;
        toast('Kein ISBN-Barcode: ' + String(raw).slice(0, 20));
      }
      return;
    }
    scanStatus('Barcode gelesen: ' + isbn);
    if (isbn === this.lastHit && now - this.lastHitAt < 5000) return;
    if (this.cand !== isbn) {
      this.cand = isbn;
      this.candN = 1;
      return;
    } // zweimal gleich lesen = sicher
    this.cand = '';
    this.lastHit = isbn;
    this.lastHitAt = now;
    beep();
    handleIsbn(isbn);
  }
};
function updatePause() {
  Scanner.paused = !!pending && !pendingSaved && !pending._shop;
  if (!Scanner.running) return;
  if (pending && pending._loading) camMsg('Suche Buchdaten …');
  else if (Scanner.paused) camMsg('Pausiert<br><span class="small">Erst unten hinzufügen oder verwerfen.</span>');
  else camMsg('');
}

/* ---------- Scan-Ergebnis ---------- */
let pending = null,
  pendingSaved = false;
/* „Haben wir das schon?“: nachsehen, ohne etwas zu speichern. Die ISBN wird sofort (auch offline) geprüft. */
let shopMode = false;
function setShop(on) {
  shopMode = on;
  pending = null;
  $('#view-scan').classList.toggle('shop', on);
  document.querySelectorAll('#scan-mode button').forEach(b => {
    const x = (b.dataset.shop === '1') === on;
    b.classList.toggle('on', x);
    b.setAttribute('aria-pressed', x);
  });
  renderScanCard();
  updatePause();
}
async function shopCheck(isbn) {
  pending = { ...blankBook(), isbn, _shop: true, _busy: true };
  pendingSaved = false;
  const me = pending;
  renderScanCard();
  updatePause();
  let info = null;
  try {
    info = await lookup(isbn);
  } catch (e) {}
  if (pending !== me) return;
  delete pending._busy;
  if (info) Object.assign(pending, info);
  renderScanCard();
}
function shopHtml(b) {
  const have = findMatches(b),
    w = wishesFor(b),
    exact = have.find(d => d.isbn && d.isbn === b.isbn);
  if (exact && !b.title) b = { ...b, title: exact.title, authors: exact.authors, year: exact.year, cover: exact.cover, photo: exact.photo };
  const verdict = have.length
    ? `<div class="verdict yes">✓ ${exact ? 'Haben wir schon' : 'Haben wir schon, vielleicht in anderer Ausgabe'}<small>${have
        .slice(0, 4)
        .map(d =>
          esc(
            [
              d.title !== b.title ? '„' + d.title + '“' : '',
              d.owner || '?',
              d.location || 'kein Standort',
              d.lentTo ? 'verliehen an ' + d.lentTo : ''
            ]
              .filter(Boolean)
              .join(' · ')
          )
        )
        .join('<br>')}</small></div>`
    : b._busy
      ? '<div class="verdict no">Diese ISBN ist neu. Prüfe noch den Titel …</div>'
      : b.title
        ? '<div class="verdict no">Haben wir noch nicht</div>'
        : '<div class="verdict no">Diese ISBN haben wir nicht<small>Der Titel ließ sich nicht nachschlagen. Eine andere Ausgabe könnte trotzdem da sein.</small></div>';
  return `<div class="card result" style="display:block">${verdict}<div style="display:flex;gap:14px"><div style="width:80px;flex:none">${coverHtml({ ...b, title: b.title || 'ISBN ' + b.isbn }, false)}</div><div style="flex:1;min-width:0">
    <div class="rtitle">${esc(b.title || (b._busy ? '…' : 'Titel unbekannt'))}</div><div class="bauthor" style="white-space:normal">${esc(b.authors)}</div><div class="muted small">ISBN ${esc(b.isbn)}${b.year ? ' · ' + esc(b.year) : ''}</div>
    ${w.length ? `<div class="warn">Steht auf der Wunschliste${w[0].by ? ' von ' + esc([...new Set(w.map(x => x.by))].join(', ')) : ''}.</div>` : ''}
    ${b._busy ? '' : `<div class="row" style="margin-top:8px">${w.length || exact ? '' : `<button type="button" class="btn sm${have.length ? ' ghost' : ''}" data-sact="wish">Auf die Wunschliste</button>`}<button type="button" class="btn ghost sm" data-sact="bought">${have.length ? 'Noch ein Exemplar hinzufügen' : 'Gekauft, hinzufügen'}</button></div>`}</div></div></div>`;
}
async function handleIsbn(isbn) {
  if (shopMode) return shopCheck(isbn);
  pending = { ...blankBook(), isbn, _loading: true };
  pendingSaved = false;
  const me = pending;
  renderScanCard();
  updatePause();
  let info = null;
  try {
    info = await lookup(isbn);
  } catch (e) {}
  if (pending !== me) return;
  delete pending._loading;
  pending._offline = !info && !navigator.onLine;
  if (info) Object.assign(pending, info);
  const dup = findMatches(pending).length > 0;
  if (settings.autoSave && pending.title && !dup) await savePending();
  renderScanCard();
  updatePause();
}
// pending ist immer eine Kopie: Änderungen daran werden erst mit saveBook zu Änderungen am Buch
async function savePending() {
  const m = pending._meta;
  pending = { ...(await saveBook(pending)), _meta: m };
  pendingSaved = true;
}
function refreshPending() {
  // nach einem Abgleich den neuen Stand zeigen
  if (!pending || !pendingSaved) return;
  const c = bookById(pending.id);
  pending = c ? { ...c, _meta: pending._meta } : null;
  renderScanCard();
  updatePause();
}
function renderScanCard() {
  const el = $('#scan-result');
  const b = pending;
  if (!b) {
    el.innerHTML = '';
    return;
  }
  if (b._shop) {
    el.innerHTML = shopHtml(b);
    return;
  }
  if (b._loading) {
    el.innerHTML = `<div class="card result"><div style="width:80px;flex:none">${coverHtml({ title: 'ISBN ' + b.isbn, owner: b.owner }, false)}</div><div><div class="muted small">ISBN ${esc(b.isbn)}</div><div style="margin-top:8px">Suche Buchdaten …</div></div></div>`;
    return;
  }
  const dups = pendingSaved ? [] : findMatches(b);
  el.innerHTML = `<div class="card result">
    <div style="width:80px;flex:none">${coverHtml(b, false)}</div>
    <div style="flex:1;min-width:0">
      <div class="rtitle">${esc(b.title || 'Kein Titel gefunden')}</div>
      <div class="bauthor" style="white-space:normal">${esc(b.authors)}</div>
      <div class="muted small">ISBN ${esc(b.isbn)}${b.year ? ' · ' + esc(b.year) : ''}${b.genre ? ' · ' + esc(b.genre) : ''}</div>
      ${dups
        .map(
          d => `<div class="warn"><b>Schon vorhanden:</b> ${esc(d.title)} · ${esc(d.owner || '?')}${d.location ? ' · ' + esc(d.location) : ''}${d.note ? '<br><span class="small">' + esc(d.note) + '</span>' : ''}
        <div class="row" style="margin-top:6px"><button type="button" class="btn sm" data-merge="${esc(d.id)}">${d.owner === b.owner ? 'Ist dieses Buch' : 'Ist ' + esc(genitive(d.owner || '?')) + ' Buch'}${b.location && b.location !== d.location ? ', steht jetzt: ' + esc(b.location) : ''}</button></div></div>`
        )
        .join('')}
      ${dups.length ? '<div class="muted small" style="margin-top:6px">Oder unten ein eigenes, zweites Exemplar hinzufügen.</div>' : ''}
      ${!b.title ? `<div class="warn">${b._offline ? 'Offline – ' : ''}Keine Daten gefunden. Tippe auf „Bearbeiten“ und mach ein Foto.<div class="small" style="opacity:.75;margin-top:4px">${esc(lastLookupLog)}</div></div>` : ''}
      <button type="button" class="metaline" data-sact="meta"><span class="dot" style="background:${ownerColor(b.owner)}"></span>${esc(b.owner || '–')} · ${esc(b.location || 'kein Standort')} · ${esc(readText(b.readBy))}<b>${b._meta ? 'fertig' : 'ändern'}</b></button>
      ${
        b._meta
          ? `<div class="plabel">Gehört</div><div class="chips wrap">${ownerChips(b.owner, 'data-powner')}</div>
      <div class="plabel">Standort</div><div class="chips wrap">${locChips(b.location, 'data-ploc')}</div>
      <div class="plabel">Gelesen von</div><div class="chips wrap">${readChips(b.readBy, 'data-pread')}</div>
      <div class="plabel">Zustand</div><div class="chips wrap">${condChips(b.condition)}</div>`
          : ''
      }
      <div class="row" style="margin-top:6px">
      ${
        pendingSaved
          ? `<span class="saved">✓ Gespeichert</span><button type="button" data-sact="undo" class="btn ghost sm">Rückgängig</button><button type="button" data-sact="edit" class="btn ghost sm">Bearbeiten</button>`
          : `<button type="button" data-sact="add" class="btn sm${dups.length ? ' sec' : ''}">${!b.title ? 'Bearbeiten' : dups.length ? 'Eigenes Exemplar hinzufügen' : 'Hinzufügen'}</button>${b.title ? '<button type="button" data-sact="edit" class="btn ghost sm">Bearbeiten</button>' : ''}${!b.cover && !b.photo ? '<button type="button" data-sact="photo" class="btn sec sm">Foto</button>' : ''}<button type="button" data-sact="discard" class="btn ghost sm">Verwerfen</button>`
      }
      </div>
    </div></div>`;
}
$('#scan-result').addEventListener('click', async e => {
  if (!pending) return;
  const o = e.target.closest('[data-powner]');
  const l = e.target.closest('[data-ploc]'),
    rd = e.target.closest('[data-pread]'),
    cd = e.target.closest('[data-scond]');
  if (o || l || rd || cd) {
    if (cd) pending.condition = pending.condition === cd.dataset.scond ? '' : cd.dataset.scond;
    if (o) pending.owner = o.dataset.powner;
    if (l) pending.location = pending.location === l.dataset.ploc ? '' : l.dataset.ploc;
    if (rd) pending.readBy = toggleName(pending.readBy, rd.dataset.pread);
    if (pendingSaved) await savePending();
    renderScanCard();
    return;
  }
  const mg = e.target.closest('[data-merge]');
  if (mg) {
    const t = bookById(mg.dataset.merge);
    if (t) {
      pending = { ...(await mergeInto(t, pending)) };
      pendingSaved = true;
      toast('Zusammengeführt');
      renderScanCard();
      updatePause();
    }
    return;
  }
  const a = e.target.closest('[data-sact]');
  if (!a) return;
  const act = a.dataset.sact;
  if (act === 'wish') {
    await addWish(pending);
    toast('Auf der Wunschliste');
    renderScanCard();
    return;
  }
  if (act === 'bought') {
    delete pending._shop;
    if (!pending.title) {
      openSheet(pending, true);
      return;
    }
    await savePending();
    renderScanCard();
    updatePause();
    return;
  }
  if (act === 'add') {
    if (!pending.title) {
      openSheet(pending, true);
      return;
    }
    await savePending();
    toast('Hinzugefügt');
  } else if (act === 'edit') {
    openSheet(pending, !pendingSaved);
    return;
  } else if (act === 'meta') {
    pending._meta = !pending._meta;
  } else if (act === 'photo') {
    const p = await pickPhoto();
    if (p) pending.photo = p;
  } else if (act === 'discard') {
    pending = null;
  } else if (act === 'undo') {
    await deleteBook(pending.id);
    pending = null;
    toast('Rückgängig gemacht');
  }
  renderScanCard();
  updatePause();
});
function renderScanOwners() {
  $('#scan-owner').innerHTML = ownerChips(settings.currentOwner, 'data-cowner');
  $('#scan-loc').innerHTML = locChips(settings.currentLocation, 'data-cloc');
  $('#scan-read').innerHTML = readChips(joinNames(settings.currentReadBy || []), 'data-cread');
  $('#preset-sum').innerHTML =
    `<span class="dot" style="background:${ownerColor(settings.currentOwner)}"></span> ${esc(settings.currentOwner || '–')} · ${esc(settings.currentLocation || 'kein Standort')} · ${esc(readText(joinNames(settings.currentReadBy || [])))}`;
  $('#autosave').checked = !!settings.autoSave;
}
