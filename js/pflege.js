'use strict';
/* ---------- Genres nachtragen ---------- */
let genreRun = false;
async function runGenres() {
  const st = $('#genre-status'),
    btn = $('#genre-run');
  if (genreRun) {
    genreRun = false;
    return;
  }
  genreRun = true;
  btn.textContent = 'Anhalten';
  let set = 0,
    fixed = 0;
  const fromNote = books
    .filter(b => !b.genre)
    .map(b => ({ ...b, genre: genreFromNote(b.note) }))
    .filter(b => b.genre);
  if (fromNote.length) {
    st.textContent = 'Übernehme aus der Liste …';
    await saveMany(fromNote);
    set += fromNote.length;
  }
  const KEY = 'buecherregal.genreNone.v2',
    none = new Set(lsGet(KEY, [])),
    todo = books.filter(b => !b.genre && b.isbn && !none.has(b.isbn)).map(b => b.id);
  let i = 0,
    batch = [];
  const flush = async () => {
    const x = batch;
    batch = [];
    if (x.length) await patchBooks(x);
  };
  const work = async () => {
    while (genreRun && i < todo.length) {
      const id = todo[i++],
        b = bookById(id);
      if (!b) continue;
      let r = null,
        net = true;
      try {
        if (plIsbn(b.isbn)) r = await srcPl(b.isbn);
        if (!r) r = await srcDnb(b.isbn);
        if (!r || !r.genre) {
          const k = await srcK10(b.isbn);
          if (k && k.genre) r = { ...k, ...r, genre: k.genre };
        }
      } catch (e) {
        net = false;
      }
      const ch = {};
      if (r && r.genre) {
        ch.genre = r.genre;
        set++;
      } else if (net) none.add(b.isbn);
      if (r && r.series) {
        if (!b.series) ch.series = r.series;
        if (r.fromPart && nrm(b.title) && nrm(r.series).startsWith(nrm(b.title)) && nrm(b.title) !== nrm(r.title)) {
          ch.title = r.title;
          fixed++;
        }
      }
      if (Object.keys(ch).length) batch.push({ id, ...ch });
      if (batch.length >= 20) await flush();
      st.textContent = `${i} / ${todo.length} · ${set} Genres${fixed ? ' · ' + fixed + ' Titel korrigiert' : ''}`;
      await sleep(150);
    }
  };
  await Promise.all([work(), work(), work()]);
  await flush();
  lsSet(KEY, [...none]);
  const left = books.filter(b => !b.genre).length;
  st.textContent = `${genreRun ? 'Fertig' : 'Angehalten'}: ${set} Genres ergänzt${fixed ? ', ' + fixed + ' Titel korrigiert' : ''}. ${left} noch ohne Genre.`;
  genreRun = false;
  btn.textContent = 'Genres ergänzen';
}

/* ---------- Fehlende Daten nachladen ---------- */
async function enrichMissing() {
  const todo = books.filter(b => b.isbn && (!b.title || (!b.cover && !b.photo)));
  const st = $('#enrich-status');
  const btn = $('#enrich');
  if (!todo.length) {
    st.textContent = 'Alles vollständig.';
    return;
  }
  btn.disabled = true;
  let fixed = 0,
    batch = [];
  for (let i = 0; i < todo.length; i++) {
    st.textContent = `${i + 1} / ${todo.length} …`;
    let info = null;
    try {
      info = await lookup(todo[i].isbn);
    } catch (e) {}
    const b = bookById(todo[i].id);
    if (!b) continue;
    const ch = {};
    for (const k of ['title', 'authors', 'publisher', 'year', 'pages', 'cover', 'genre', 'series']) if (info && !b[k] && info[k]) ch[k] = info[k];
    if (Object.keys(ch).length) {
      batch.push({ id: b.id, ...ch });
      fixed++;
    }
    if (batch.length >= 10) {
      await patchBooks(batch);
      batch = [];
    }
    await sleep(250);
  }
  if (batch.length) await patchBooks(batch);
  btn.disabled = false;
  st.textContent = `Fertig: ${fixed} ergänzt.`;
  renderLib();
  renderRecent();
}

/* ---------- Doppelte finden ---------- */
const DUP_IGNORE_KEY = 'buecherregal.dupIgnore.v1';
function dupGroups() {
  const parent = new Map(books.map(b => [b.id, b.id]));
  const find = x => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent.set(a, b);
  };
  const seen = new Map();
  const link = (k, id) => {
    if (seen.has(k)) union(seen.get(k), id);
    else seen.set(k, id);
  };
  const au = b => nrm(lastName(b.authors));
  for (const b of books) {
    if (b.isbn) link('i:' + b.isbn, b.id);
    const ft = fullTitle(b.title);
    if (ft.length > 3) link('t:' + ft + '|' + au(b), b.id);
  }
  // Titel mit Untertitel an den gleichnamigen Titel ohne Untertitel hängen (nicht untereinander)
  for (const b of books) {
    const ft = fullTitle(b.title),
      mt = mainTitle(b.title);
    if (mt.length > 3 && mt !== ft && seen.has('t:' + mt + '|' + au(b))) union(seen.get('t:' + mt + '|' + au(b)), b.id);
  }
  const groups = new Map();
  for (const b of books) {
    const r = find(b.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(b);
  }
  const ign = new Set(lsGet(DUP_IGNORE_KEY, []));
  return [...groups.values()]
    .filter(g => g.length > 1)
    .map(g => ({
      sig: g
        .map(b => b.id)
        .sort()
        .join('|'),
      books: g
    }))
    .filter(g => !ign.has(g.sig))
    .sort((a, b) => coll.compare(a.books[0].title, b.books[0].title));
}
let dupOpen = false;
function renderDups() {
  const el = $('#dup-panel');
  if (!el) return;
  const groups = dupGroups(),
    nIgn = lsGet(DUP_IGNORE_KEY, []).length;
  el.innerHTML = `<div class="row"><button class="btn ${dupOpen ? 'ghost' : 'sec'}" type="button" data-dup="toggle">${dupOpen ? 'Liste schließen' : 'Doppelte anzeigen (' + groups.length + ')'}</button>
      ${nIgn ? `<button class="btn ghost sm" type="button" data-dup="unignore">${nIgn} als „kein Duplikat“ markiert – zurücksetzen</button>` : ''}</div>
    ${
      dupOpen
        ? groups.length
          ? groups
              .map(
                g => `<div class="card" style="margin-top:10px;padding:10px 12px">
      ${g.books
        .map(
          b => `<div class="list-row" style="cursor:default;align-items:flex-start">${coverHtml(b, false)}<div class="info">
        <div class="btitle" style="margin:0">${esc(b.title)}</div>
        <div class="muted small">${esc(b.authors || '–')} · ${esc(b.publisher || '–')} · ${esc(b.year || '–')}${b.isbn ? ' · ' + esc(b.isbn) : ''}</div>
        <div class="muted small"><span class="dot" style="background:${ownerColor(b.owner)}"></span> ${esc(b.owner || '–')} · ${esc(b.location || 'kein Standort')}${b.note ? ' · ' + esc(b.note) : ''}</div></div>
        <button class="btn ghost sm" type="button" data-dup="keep" data-sig="${esc(g.sig)}" data-id="${esc(b.id)}">Diesen behalten</button></div>`
        )
        .join('')}
      <div class="row" style="margin-top:8px"><button class="btn sec sm" type="button" data-dup="ignore" data-sig="${esc(g.sig)}">✓ Kein Duplikat – alle behalten</button></div>
      </div>`
              )
              .join('')
          : '<p class="muted">Keine (weiteren) Doppelten gefunden. 🎉</p>'
        : ''
    }`;
}
async function dupClick(e) {
  const t = e.target.closest('[data-dup]');
  if (!t) return;
  const a = t.dataset.dup;
  if (a === 'toggle') dupOpen = !dupOpen;
  if (a === 'ignore') {
    const ign = lsGet(DUP_IGNORE_KEY, []);
    ign.push(t.dataset.sig);
    lsSet(DUP_IGNORE_KEY, ign);
    toast('Als „kein Duplikat“ gemerkt');
  }
  if (a === 'unignore') {
    if (!confirm('Alle „kein Duplikat“-Markierungen zurücksetzen?')) return;
    lsSet(DUP_IGNORE_KEY, []);
  }
  if (a === 'keep') {
    const g = dupGroups().find(x => x.sig === t.dataset.sig);
    if (!g) return;
    const keep = g.books.find(b => b.id === t.dataset.id),
      rest = g.books.filter(b => b.id !== keep.id);
    if (
      !confirm(
        `„${keep.title}“ (${keep.owner || '–'}, ${keep.location || 'kein Standort'}) behalten und ${rest.length} ${rest.length === 1 ? 'Eintrag' : 'Einträge'} darin aufgehen lassen?\n\nFehlende Angaben (ISBN, Cover, Notizen, gelesen …) werden übernommen, die anderen Einträge gelöscht.`
      )
    )
      return;
    let k = keep;
    for (const r of rest) k = await mergeInto(k, r, true);
    toast('Zusammengeführt');
  }
  renderDups();
}

/* ---------- ISBN-Rückwärtssuche (DNB) ---------- */
function bigr(s) {
  s = ' ' + s + ' ';
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) || 0) + 1);
  }
  return m;
}
function sim(a, b) {
  a = nrm(a);
  b = nrm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigr(a),
    B = bigr(b);
  let i = 0,
    n = 0;
  for (const v of A.values()) n += v;
  for (const v of B.values()) n += v;
  for (const [g, v] of A) i += Math.min(v, B.get(g) || 0);
  return (2 * i) / n;
}
const STOPW = new Set(
  'der die das und ein eine einer eines den dem des von vom im in am an zum zur mit auf fur uber aus bei nach the a of and le la les et'.split(' ')
);
const headTitle = t => String(t || '').split(/\s[–-]\s|:|\(|\./)[0];
const qWords = t =>
  String(headTitle(t))
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !STOPW.has(nrm(w)))
    .slice(0, 4);
const lastNames = a =>
  String(a || '')
    .split(/\s*[,;]\s*|\s+und\s+|\s*\/\s*/)
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => {
      const w = x.split(/\s+/);
      return w[w.length - 1];
    })
    .filter(w => w.length > 1);
const pubCore = p =>
  nrm(
    String(p || '')
      .split(',')[0]
      .replace(/verlag(s|shaus|sanstalt|sgesellschaft)?|buchverlag|gmbh|ag\b|kg\b|edition|co\b|nachf/gi, ' ')
  );
function pubScore(a, b) {
  const A = pubCore(a),
    B = pubCore(b);
  if (!A || !B) return 0;
  const tA = A.split(' ').filter(w => w.length > 3),
    tB = B.split(' ').filter(w => w.length > 3);
  const tok = tA.some(w => tB.some(v => sim(w, v) > 0.8)) ? 0.8 : 0;
  return Math.max(sim(A, B), tok);
}
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function scoreCand(b, c, oldDigits) {
  const ts = Math.max(sim(b.title, c.title), sim(headTitle(b.title), headTitle(c.title)));
  const bl = lastNames(b.authors),
    cl = lastNames(c.authors);
  const as = bl.length ? (cl.length ? Math.max(...bl.map(x => Math.max(...cl.map(y => sim(x, y))))) : 0.5) : null;
  const ys = b.year && c.year ? (b.year === c.year ? 1 : Math.abs(+b.year - +c.year) <= 1 ? 0.5 : 0) : null;
  const ps = pubScore(b.publisher, c.publisher);
  const typo = oldDigits && c.isbns.some(i => lev(oldDigits, oldDigits.length === 10 ? isbn10(i) || i : i) <= 2);
  return { ts, as, ys, ps, typo };
}
function rate(s) {
  if (!(s.ts >= (s.typo ? 0.55 : 0.75)) || (s.as != null && s.as < 0.65)) return 0;
  if (s.typo) return 3;
  if (s.ys === 1 && s.ps >= 0.5) return 3;
  if ((s.ys === 1 && (s.as != null || s.ps >= 0.5)) || (s.ys == null && s.as != null && s.ps >= 0.6)) return 2;
  return 1;
}
async function reverseIsbn(b) {
  const oldDigits = (() => {
    const m = String(b.note || '').match(/laut Liste: ([0-9Xx\- ]{9,})/);
    if (!m) return '';
    const d = cleanIsbn(m[1]);
    return d.length >= 9 ? d : '';
  })();
  const tw = qWords(b.title),
    ln = String(lastNames(b.authors)[0] || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  const qs = [];
  if (oldDigits.length === 13 && /^97[89]/.test(oldDigits)) {
    const f = oldDigits.slice(0, 12) + check13(oldDigits.slice(0, 12));
    if (f !== oldDigits) qs.push('num=' + f);
  }
  if (oldDigits.length === 10 && /^\d{9}/.test(oldDigits)) {
    const p = '978' + oldDigits.slice(0, 9);
    qs.push('num=' + p + check13(p));
  }
  const T = tw.map(w => 'tit=' + w).join(' and ');
  if (T && b.year) qs.push(T + ' and jhr=' + b.year);
  if (T && ln) qs.push(T + ' and per=' + ln);
  if (ln && b.year) qs.push('per=' + ln + ' and jhr=' + b.year);
  if (T && !ln && !b.year) qs.push(T);
  let best = null,
    others = 0,
    tried = 0;
  for (const q of qs) {
    let cands;
    try {
      cands = await dnbQuery(q);
      tried++;
    } catch (e) {
      continue;
    }
    for (const c of cands) {
      if (!c.isbns.length) continue;
      const s = scoreCand(b, c, oldDigits),
        r = rate(s);
      if (r === 1) others++;
      if (r > 1 && (!best || r > best.r || (r === best.r && s.ts + s.ps > best.s.ts + best.s.ps))) best = { r, s, c };
    }
    if (best && best.r === 3) break;
  }
  return best
    ? {
        level: best.r === 3 ? 'sicher' : 'wahrscheinlich',
        isbn: best.c.isbns.find(i => i.startsWith('9783')) || best.c.isbns[0],
        cand: best.c,
        s: best.s
      }
    : { level: others ? 'andere Ausgabe' : 'nichts', tried };
}

const ISBN_SKIP_KEY = 'buecherregal.isbnChecked.v1',
  ISBN_REVIEW_KEY = 'buecherregal.isbnReview.v1';
let isbnRun = false;
const isbnTodo = () => {
  const done = new Set(lsGet(ISBN_SKIP_KEY, []));
  return books.filter(b => !b.isbn && b.title && !done.has(b.id));
};
async function applyMatch(b, f) {
  const c = { ...b, isbn: f.isbn };
  if (!c.pages && f.pages) c.pages = f.pages;
  if (!c.publisher && f.publisher) c.publisher = f.publisher;
  if (!c.year && f.year) c.year = f.year;
  if (!c.authors && f.authors) c.authors = f.authors;
  c.note = [c.note, 'ISBN per DNB-Abgleich ergänzt'].filter(Boolean).join(' · ');
  return saveBook(c);
}
function renderIsbnPanel(status) {
  const el = $('#isbn-panel');
  if (!el) return;
  const review = lsGet(ISBN_REVIEW_KEY, []).filter(r => books.some(b => b.id === r.id && !b.isbn));
  const todo = isbnTodo().length;
  el.innerHTML = `<div class="row">
      <button class="btn ${isbnRun ? 'ghost' : 'sec'}" type="button" data-isbn="${isbnRun ? 'stop' : 'run'}">${isbnRun ? 'Anhalten' : 'ISBNs suchen (' + todo + ' Bücher)'}</button>
      ${!isbnRun && !todo && books.some(b => !b.isbn) ? '<button class="btn ghost sm" type="button" data-isbn="reset">Nochmal alle prüfen</button>' : ''}
    </div>
    <div class="muted small" style="margin-top:6px">${esc(status || '')}</div>
    ${
      review.length
        ? `<h2 style="font-size:1rem">Bitte prüfen (${review.length}) <button class="btn sm" type="button" data-isbn="all" style="float:right">Alle übernehmen</button></h2>
      <p class="muted small">Gleicher Titel, Autor und Jahr – aber anderer Verlag (oft eine Buchclub-Ausgabe). Übernehmen ergänzt ISBN und Cover dieser Ausgabe.</p>`
        : ''
    }
    ${review
      .map(r => {
        const b = bookById(r.id);
        return `<div class="card" style="margin-top:8px;padding:10px 12px;font-size:.8125rem">
      <div><b>${esc(b.title)}</b> · ${esc(b.authors)}</div>
      <div class="muted small">Liste: ${esc(b.publisher || '–')} · ${esc(b.year || '–')}</div>
      <div class="muted small">DNB: ${esc(r.publisher || '–')} · ${esc(r.year || '–')} · ${esc(r.title)} · ISBN ${esc(r.isbn)}</div>
      <div class="row" style="margin-top:6px"><button class="btn sm" type="button" data-isbn="ok" data-rid="${esc(r.id)}">✓ Übernehmen</button><button class="btn ghost sm" type="button" data-isbn="no" data-rid="${esc(r.id)}">✗ Passt nicht</button></div></div>`;
      })
      .join('')}`;
}
async function runIsbnSearch() {
  if (isbnRun) return;
  isbnRun = true;
  const todo = isbnTodo();
  const done = lsGet(ISBN_SKIP_KEY, []);
  let review = lsGet(ISBN_REVIEW_KEY, []);
  let i = 0,
    sure = 0,
    prob = 0,
    other = 0,
    none = 0,
    err = 0;
  const status = () =>
    `${i} / ${todo.length} geprüft · ${sure} sicher ergänzt · ${prob} zum Prüfen · ${other} nur andere Ausgaben · ${none} nicht gefunden${err ? ' · ' + err + ' Fehler' : ''}`;
  renderIsbnPanel('Starte …');
  const worker = async () => {
    while (isbnRun && i < todo.length) {
      const b = todo[i++];
      let r;
      try {
        r = await reverseIsbn(b);
      } catch (e) {
        err++;
        continue;
      }
      if (r.level === 'nichts' && !r.tried) {
        err++;
        continue;
      } // Netzfehler: später nochmal
      if (r.level === 'sicher') {
        const cur = bookById(b.id);
        if (cur && !cur.isbn) {
          await applyMatch(cur, { ...r.cand, isbn: r.isbn });
          sure++;
        }
      } else if (r.level === 'wahrscheinlich') {
        review = review.filter(x => x.id !== b.id);
        review.push({
          id: b.id,
          isbn: r.isbn,
          title: r.cand.title,
          authors: r.cand.authors,
          publisher: r.cand.publisher,
          year: r.cand.year,
          pages: r.cand.pages
        });
        lsSet(ISBN_REVIEW_KEY, review);
        prob++;
      } else if (r.level === 'andere Ausgabe') other++;
      else none++;
      done.push(b.id);
      lsSet(ISBN_SKIP_KEY, done);
      if (currentTab === 'settings') renderIsbnPanel(status());
    }
  };
  await Promise.all([worker(), worker()]);
  const finished = i >= todo.length;
  isbnRun = false;
  renderIsbnPanel((finished ? 'Fertig: ' : 'Angehalten: ') + status());
  if (finished && sure && confirm(sure + ' ISBNs ergänzt. Jetzt Cover und fehlende Daten dafür nachladen?')) enrichMissing();
}
async function isbnPanelClick(e) {
  const t = e.target.closest('[data-isbn]');
  if (!t) return;
  const a = t.dataset.isbn;
  if (a === 'run') {
    if (!navigator.onLine) return toast('Keine Internetverbindung');
    runIsbnSearch();
    return;
  }
  if (a === 'stop') {
    isbnRun = false;
    return;
  }
  if (a === 'reset') {
    if (confirm('Alle Bücher ohne ISBN nochmal prüfen?')) {
      lsSet(ISBN_SKIP_KEY, []);
      renderIsbnPanel();
    }
    return;
  }
  let review = lsGet(ISBN_REVIEW_KEY, []);
  const take = async r => {
    const b = bookById(r.id);
    if (b && !b.isbn) await applyMatch(b, r);
  };
  if (a === 'ok') {
    const r = review.find(x => x.id === t.dataset.rid);
    if (r) await take(r);
    review = review.filter(x => x.id !== t.dataset.rid);
  }
  if (a === 'no') review = review.filter(x => x.id !== t.dataset.rid);
  if (a === 'all') {
    if (!confirm(review.length + ' Vorschläge übernehmen?')) return;
    for (const r of review) await take(r);
    review = [];
  }
  lsSet(ISBN_REVIEW_KEY, review);
  renderIsbnPanel(a === 'all' || a === 'ok' ? 'Übernommen. Cover holt „Fehlende Daten nachladen“.' : '');
}
