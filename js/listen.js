'use strict';
/* ---------- Lese ich ---------- */
const whereText = b => [b.location, b.owner && b.owner !== settings.me ? 'gehört ' + b.owner : ''].filter(Boolean).join(' · ');
let rTab = 'read',
  yYear = 0,
  yWho = '';
const deDate = d =>
  String(d || '')
    .slice(0, 10)
    .split('-')
    .reverse()
    .join('.');
const monthsSince = d => {
  if (!d) return -1;
  const a = new Date(d + 'T12:00'),
    n = new Date();
  return (n.getFullYear() - a.getFullYear()) * 12 + n.getMonth() - a.getMonth() - (n.getDate() < a.getDate() ? 1 : 0);
};
const sinceText = d => {
  const m = monthsSince(d);
  return m < 0 ? 'Datum unbekannt' : m < 1 ? 'seit ' + deDate(d) : m === 1 ? 'seit 1 Monat' : 'seit ' + m + ' Monaten';
};
const lentLimit = () => settings.lentMonths || 3;
const overdue = () =>
  books
    .filter(b => b.lentTo && (!b.owner || b.owner === settings.me) && monthsSince(b.lentOn) >= lentLimit())
    .sort((a, b) => (a.lentOn < b.lentOn ? -1 : 1));
const listRow = (b, sub, acts, attr) =>
  `<div class="rrow" ${attr}>${coverHtml(b, false)}<div class="info"><div class="btitle" style="margin:0">${esc(b.title || 'Ohne Titel')}</div><div class="bauthor">${esc(b.authors)}</div>${sub ? `<div class="where">${esc(sub)}</div>` : ''}</div><div class="acts">${acts}</div></div>`;
function renderReading() {
  const lent = books.filter(b => b.lentTo).length;
  $('#rtabs').innerHTML = [
    ['read', '📖 Lese ich', 0],
    ['wish', 'Wunschliste', wishes.length],
    ['lent', 'Verliehen', lent],
    ['series', 'Reihen', 0],
    ['year', 'Lesejahr', 0]
  ]
    .map(
      ([k, t, n]) =>
        `<button type="button" class="chip ${rTab === k ? 'on' : ''}" data-rt="${k}" aria-pressed="${rTab === k}">${t}${n ? ` <span class="n">${n}</span>` : ''}</button>`
    )
    .join('');
  document.querySelectorAll('#view-reading [data-r]').forEach(d => {
    d.hidden = d.dataset.r !== rTab;
  });
  ({ read: renderReadList, wish: renderWishes, lent: renderLent, series: renderSeries, year: renderYear })[rTab]();
}
function renderWishes() {
  const el = $('[data-r=wish]'),
    old = $('#wish-in') ? $('#wish-in').value : '';
  el.innerHTML =
    `<form class="isbn" id="wish-form"><input class="t" id="wish-in" placeholder="Titel oder ISBN merken" autocomplete="off" value="${esc(old)}"><button class="btn sec" type="submit">Merken</button></form>
    <p class="muted small">Im Laden: Scannen → „Haben wir das schon?“. Kommt ein gewünschtes Buch in die Bibliothek, verschwindet es hier von selbst.</p>` +
    (wishes.length
      ? wishes
          .map(w =>
            listRow(
              w,
              [w.by, deDate(w.added)].filter(Boolean).join(' · '),
              '<button type="button" class="btn sm" data-wa="have">Haben wir jetzt</button><button type="button" class="btn ghost sm" data-wa="drop">Entfernen</button>',
              `data-wid="${esc(w.id)}"`
            )
          )
          .join('')
      : '<p class="muted">Noch keine Wünsche.</p>');
}
function renderLent() {
  const list = books.filter(b => b.lentTo).sort((a, b) => ((a.lentOn || '0') < (b.lentOn || '0') ? -1 : 1));
  $('[data-r=lent]').innerHTML =
    (list.length
      ? list
          .map(b =>
            listRow(
              b,
              [b.lentTo, sinceText(b.lentOn), b.owner && b.owner !== settings.me ? 'gehört ' + b.owner : ''].filter(Boolean).join(' · ') +
                (monthsSince(b.lentOn) >= lentLimit() ? ' ⏰' : ''),
              '<button type="button" class="btn sm" data-ra="back">✓ Ist zurück</button>',
              `data-rid="${esc(b.id)}"`
            )
          )
          .join('')
      : '<p class="muted">Gerade ist nichts verliehen. Zum Verleihen ein Buch öffnen und bei „Verliehen an“ einen Namen eintragen.</p>') +
    `<h2>Erinnern nach</h2><div class="chips wrap">${[1, 2, 3, 6, 12].map(m => `<button type="button" class="chip ${lentLimit() === m ? 'on' : ''}" data-lm="${m}">${m === 1 ? '1 Monat' : m + ' Monaten'}</button>`).join('')}</div><p class="muted small">Der Hinweis erscheint in der App, wenn du sie öffnest, und nur für deine eigenen Bücher.</p>`;
}
/* Lesejahr: zählt Bücher mit Datum bei „Gelesen am“ */
function yearStats(name, y) {
  const l = books.filter(b => pf(b, 'done', name).startsWith(y + '-')),
    pg = l.filter(b => +b.pages > 0),
    g = {};
  l.forEach(b => splitNames(b.genre).forEach(x => (g[x] = (g[x] || 0) + 1)));
  return {
    l: l.sort((a, b) => (pf(a, 'done', name) < pf(b, 'done', name) ? 1 : -1)),
    n: l.length,
    pages: pg.reduce((s, b) => s + +b.pages, 0),
    noPages: l.length - pg.length,
    g: Object.entries(g)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
  };
}
function renderYear() {
  const now = new Date().getFullYear();
  yYear = yYear || now;
  yWho = settings.owners.some(o => o.name === yWho) ? yWho : settings.me || settings.owners[0].name;
  const s = yearStats(yWho, yYear),
    num = n => n.toLocaleString('de-DE'),
    undated = books.filter(b => splitNames(b.readBy).includes(yWho) && !pf(b, 'done', yWho)).length,
    max = s.g.length ? s.g[0][1] : 1;
  const all = settings.owners
    .map(o => [o.name, yearStats(o.name, yYear)])
    .filter(x => x[1].n)
    .sort((a, b) => b[1].n - a[1].n);
  $('[data-r=year]').innerHTML =
    `<div class="row" style="justify-content:space-between;align-items:center"><button type="button" class="btn ghost sm" data-yr="-1" aria-label="Jahr davor">‹ ${yYear - 1}</button><b style="font-size:1.25rem">${yYear}</b><button type="button" class="btn ghost sm" data-yr="1" aria-label="Jahr danach" ${yYear >= now ? 'disabled' : ''}>${yYear + 1} ›</button></div>
    <div class="chips wrap" style="margin-top:8px">${ownerChips(yWho, 'data-yw')}</div>
    <div class="nums"><div><b>${num(s.n)}</b><span>${s.n === 1 ? 'Buch' : 'Bücher'} gelesen</span></div><div><b>${num(s.pages)}</b><span>Seiten${s.noPages ? ` (bei ${s.noPages} ${s.noPages === 1 ? 'Buch' : 'Büchern'} unbekannt)` : ''}</span></div></div>
    ${s.g.length ? '<h2>Lieblingsgenres</h2>' + s.g.map(([g, n]) => `<div class="gbar"><div><span>${esc(g)}</span><span>${n}</span></div><div class="trk"><i style="width:${Math.round((n / max) * 100)}%"></i></div></div>`).join('') : ''}
    ${all.length > 1 ? '<h2>Alle zusammen</h2>' + all.map(([n, x]) => `<div class="gbar"><div><span><span class="dot" style="background:${ownerColor(n)}"></span> ${esc(n)}</span><span>${x.n === 1 ? '1 Buch' : x.n + ' Bücher'} · ${num(x.pages)} Seiten</span></div></div>`).join('') : ''}
    ${s.n ? '<h2>Gelesen</h2>' + s.l.map(b => listRow(b, deDate(pf(b, 'done', yWho)) + (rating(b, yWho) ? ' · ' + starText(rating(b, yWho)) : ''), '', `data-rid="${esc(b.id)}"`)).join('') : `<p class="muted">Für ${yYear} ist noch nichts eingetragen. Gezählt wird, was du mit „Fertig“ abschließt oder im Buch bei „Gelesen am“ einträgst.</p>`}
    ${undated ? `<p class="muted small">${undated} ${undated === 1 ? 'gelesenes Buch hat' : 'gelesene Bücher haben'} kein Datum und ${undated === 1 ? 'zählt' : 'zählen'} hier nicht mit.</p>` : ''}`;
}
/* Reihen: Name und Bandnummer aus dem Feld „Reihe“, sonst aus Titeln wie „… – T. 2“ */
const SHIDE = 'buecherregal.seriesHide.v1',
  SCHECK = 'buecherregal.seriesChecked.v1';
function seriesOf(b) {
  const RX = /^(.+?)[\s,;:.(–-]*(?:(?:Band|Bd|Teil|Tl|Vol|Volume|Tom|T|Cz|Część|Nr|Buch|Folge|Book|album)\b\.?\s*)?(?<!\d)(\d{1,4})\s*[).]*$/i;
  let t = String(b.series || '')
      .replace(/[\[\]]/g, '')
      .replace(/\s+\/\s.*$/, '')
      .trim(),
    m = t.match(RX);
  if (t) return m && !/^(19|20)\d\d$/.test(m[2]) ? { name: m[1].trim(), no: +m[2] } : { name: t, no: 0 };
  m = String(b.title || '').match(/^(.+?)(?:\s[–-]\s|[.,:]?\s)(?:Band|Bd|Teil|Tom|T|Cz|Część|Vol)\b\.?\s*(\d{1,2})$/i);
  return m ? { name: m[1].trim(), no: +m[2], fromTitle: true } : null;
}
// gleicher Autor und gleicher Titelanfang („Harry Potter und …“), falls der Katalog keine Reihe nennt
function titleSeries() {
  const m = new Map(),
    out = new Map();
  for (const b of books) {
    if (seriesOf(b) || !b.authors) continue;
    const w = String(b.title || '')
        .replace(/^(der|die|das|ein|eine|the|a)\s+/i, '')
        .split(/\s+/),
      k2 = nrm(w[1] || '');
    if (w.length < 3 || w[0].length < 3 || k2.length < 3 || STOPW.has(k2) || STOPW.has(nrm(w[0]))) continue;
    const k = nrm(lastName(b.authors)) + '|' + nrm(w[0]) + ' ' + k2;
    if (!m.has(k)) m.set(k, { name: (w[0] + ' ' + w[1]).replace(/[\s:,.–-]+$/, ''), l: [] });
    m.get(k).l.push(b);
  }
  const known = new Set(
    books
      .map(seriesOf)
      .filter(Boolean)
      .map(x => nrm(x.name))
  );
  for (const g of m.values())
    if (new Set(g.l.map(b => mainTitle(b.title))).size > 1 || known.has(nrm(g.name))) g.l.forEach(b => out.set(b.id, { name: g.name, no: 0 }));
  return out;
}
function seriesGroups() {
  const m = new Map(),
    byTitle = titleSeries();
  for (const b of books) {
    const x = seriesOf(b) || byTitle.get(b.id);
    if (!x) continue;
    const k =
      nrm(x.name)
        .replace(/\b(die|der|das|the|reihe|serie|saga|zyklus|trilogie|cykl)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim() ||
      nrm(x.name) ||
      x.name;
    if (!m.has(k)) m.set(k, { k, name: x.name, items: [] });
    m.get(k).items.push({ b, no: x.no });
  }
  return [...m.values()]
    .map(g => {
      const nos = new Set(g.items.map(i => i.no).filter(Boolean)),
        max = Math.max(0, ...nos),
        au = new Set(g.items.map(i => nrm(lastName(i.b.authors))).filter(Boolean));
      g.items.sort((a, b) => (a.no || 999) - (b.no || 999) || coll.compare(a.b.title, b.b.title));
      g.pub = PUB_SERIES.test(g.name) || max > 40 || (au.size >= 4 && nos.size < g.items.length / 2);
      g.miss = g.pub ? [] : Array.from({ length: max }, (_, i) => i + 1).filter(n => !nos.has(n));
      g.nos = nos.size;
      return g;
    })
    .filter(g => g.items.length > 1 || (g.items[0].no > 0 && !g.pub))
    .sort((a, b) => coll.compare(a.name, b.name));
}
let seriesRun = false,
  seriesMsg = '';
const seriesTodo = () => {
  const done = new Set(lsGet(SCHECK, []));
  return books.filter(b => b.isbn && !b.series && !done.has(b.isbn));
};
function renderSeries() {
  const el = $('[data-r=series]'),
    open = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.k)),
    hide = new Set(lsGet(SHIDE, [])),
    all = seriesGroups().filter(g => !hide.has(g.k)),
    real = all.filter(g => !g.pub),
    pub = all.filter(g => g.pub),
    todo = seriesTodo().length;
  const range = a => (a.length > 8 ? a.slice(0, 8).join(', ') + ' …' : a.join(', '));
  const html =
    g => `<details class="sgroup" data-k="${esc(g.k)}" ${open.has(g.k) ? 'open' : ''}><summary><b>${esc(g.name)}</b><div class="muted small">${g.items.length === 1 ? '1 Buch' : g.items.length + ' Bücher'}${g.miss.length ? ` · es ${g.miss.length === 1 ? 'fehlt' : 'fehlen'} Band ${range(g.miss)}` : g.nos > 1 && !g.pub ? ` · lückenlos bis Band ${g.nos}` : ''}</div></summary>
    ${[
      ...g.items.map(i => ({
        n: i.no || 999,
        h: `<button type="button" class="vol" data-vid="${esc(i.b.id)}"><span class="no">${i.no || '·'}</span><span>${esc(i.b.title)}<span class="muted small" style="display:block">${esc([i.b.owner, i.b.location].filter(Boolean).join(' · '))}</span></span></button>`
      })),
      ...g.miss.slice(0, 40).map(n => ({
        n,
        h: `<div class="vol miss"><span class="no">${n}</span><span style="flex:1">fehlt</span>${wishes.some(w => w.title === g.name + ', Band ' + n) ? '<span class="small">auf der Wunschliste</span>' : `<button type="button" class="btn ghost sm" data-vwish="${n}" data-name="${esc(g.name)}">Wünschen</button>`}</div>`
      }))
    ]
      .sort((a, b) => a.n - b.n)
      .map(x => x.h)
      .join('')}
    <button type="button" class="btn ghost sm" data-shide="${esc(g.k)}" style="margin:6px 0 12px">Das ist keine Reihe</button></details>`;
  el.innerHTML = `${todo || seriesRun ? `<div class="card" style="padding:12px 14px;margin-bottom:12px"><div class="muted small">${todo === 1 ? '1 Buch ist' : todo + ' Bücher sind'} noch nicht auf Reihen geprüft.</div><div class="row" style="margin-top:8px"><button type="button" class="btn sec sm" data-srun>${seriesRun ? 'Anhalten' : 'Reihen suchen'}</button><span class="muted small" id="series-msg">${esc(seriesMsg)}</span></div></div>` : seriesMsg ? `<p class="muted small">${esc(seriesMsg)}</p>` : ''}
    ${real.length ? real.map(html).join('') : '<p class="muted">Noch keine Reihen erkannt.</p>'}
    ${pub.length ? `<details class="sgroup" data-k="*pub" ${open.has('*pub') ? 'open' : ''}><summary><b>Verlagsreihen und Sammlungen</b><div class="muted small">${pub.length} – hier zählt die App keine Lücken</div></summary>${pub.map(html).join('')}</details>` : ''}
    <p class="muted small" style="margin-top:14px">Lücken erkennt die App nur bis zum höchsten Band, den ihr habt. Stimmt etwas nicht: Buch antippen und bei „Reihe“ z. B. „Harry Potter, Band 3“ eintragen.</p>
    ${hide.size ? `<button type="button" class="btn ghost sm" data-sshow>${hide.size} ausgeblendete wieder zeigen</button>` : ''}`;
}
async function runSeries() {
  if (seriesRun) {
    seriesRun = false;
    return;
  }
  seriesRun = true;
  const todo = seriesTodo().map(b => b.id),
    done = new Set(lsGet(SCHECK, []));
  let i = 0,
    found = 0,
    fails = 0,
    batch = [];
  const again = [];
  const say = t => {
    seriesMsg = t;
    const m = $('#series-msg');
    if (m) m.textContent = t;
  };
  const flush = async () => {
    const x = batch;
    batch = [];
    lsSet(SCHECK, [...done]);
    const l = x
      .map(([id, series]) => {
        const c = bookById(id);
        return c && !c.series && { ...c, series };
      })
      .filter(Boolean);
    if (l.length) await saveMany(l);
  };
  renderReading();
  const work = async () => {
    while (seriesRun && (i < todo.length || again.length)) {
      const id = again.length ? again.pop() : todo[i++],
        b = bookById(id);
      if (!b || b.series) continue;
      let r = null;
      try {
        if (plIsbn(b.isbn)) r = await srcPl(b.isbn);
        else {
          r = await srcDnb(b.isbn);
          await sleep(300);
        }
        fails = 0;
        done.add(b.isbn);
      } catch (e) {
        if (++fails >= 5) {
          seriesRun = false;
          say('Der Katalog antwortet gerade nicht. Später weitermachen.');
          return;
        }
        again.push(id);
        await sleep(8000);
        continue;
      }
      if (r && r.series) {
        batch.push([b.id, r.series]);
        found++;
      }
      if (batch.length >= 20) await flush();
      say(`${i} / ${todo.length} · ${found} gefunden`);
    }
  };
  await Promise.all([work(), work()]);
  await flush();
  if (fails < 5) seriesMsg = `${seriesRun ? 'Fertig' : 'Angehalten'}: ${found} ${found === 1 ? 'Buch' : 'Bücher'} zugeordnet.`;
  seriesRun = false;
  renderReading();
}
function renderReadList() {
  const el = $('#reading-list');
  if (!el) return;
  const reading = books.filter(b => mine(b, 'readingBy'));
  const next = books.filter(b => mine(b, 'wantBy') && !mine(b, 'readingBy'));
  $('#reading-n').textContent = reading.length ? '(' + reading.length + ')' : '';
  const row = (b, acts) => listRow(b, whereText(b) && '📍 ' + whereText(b), acts, `data-rid="${esc(b.id)}"`);
  el.innerHTML = !settings.me
    ? '<p class="muted">Bitte zuerst in den Einstellungen „Ich bin“ wählen.</p>'
    : reading.length
      ? reading
          .map(b =>
            row(
              b,
              `<button type="button" class="btn sm" data-ra="done">✓ Fertig</button><button type="button" class="btn ghost sm" data-ra="stop">Pause</button>`
            )
          )
          .join('')
      : '<p class="muted">Gerade kein Buch angefangen. Öffne ein Buch und tippe auf „📖 Lese ich“ – oder starte unten eins von deiner Leseliste.</p>';
  $('#next-list').innerHTML = next.length
    ? next.map(b => row(b, `<button type="button" class="btn sec sm" data-ra="start">📖 Anfangen</button>`)).join('')
    : '<p class="muted">Deine Leseliste ist leer. Öffne ein Buch und tippe auf „🔖 Will lesen“.</p>';
  const done = books
    .filter(b => pf(b, 'done'))
    .sort((a, b) => (pf(b, 'done') < pf(a, 'done') ? -1 : 1))
    .slice(0, 10);
  $('#done-list').innerHTML = done.length
    ? done
        .map(b =>
          row(
            b,
            `<span class="starline">${rating(b) ? starText(rating(b)) : ''}</span><span class="muted small">${esc(deDate(pf(b, 'done')))}</span>`
          )
        )
        .join('')
    : '<p class="muted">Sobald du ein Buch mit „Fertig“ abschließt, steht es hier mit Datum und Sternen.</p>';
}
/* Nach „Fertig“: Bewertung und Beschreibung */
const fin = $('#finish');
let finBook = null,
  finOrig = null;
function openFinish(b) {
  finBook = { ...b };
  finOrig = { ...b };
  renderFinish();
  fin.showModal();
}
function collectFinish() {
  fin.querySelectorAll('[name]').forEach(i => {
    finBook[i.name] = i.value;
  });
}
function renderFinish() {
  const b = finBook;
  $('#finish-body').innerHTML =
    `<div style="display:flex;gap:14px;align-items:center"><div style="width:64px;flex:none">${coverHtml(b, false)}</div><div style="min-width:0"><div class="muted small">Fertig gelesen</div><div class="rtitle">${esc(b.title)}</div></div></div>
  <label class="f">Wie war es?</label>${starButtons(rating(b))}
  <label class="f">Meine Meinung</label><textarea class="t" name="review@${esc(settings.me)}" placeholder="Was bleibt hängen?">${esc(pf(b, 'review'))}</textarea>
  <label class="f">Worum geht es?</label><textarea class="t" name="summary" placeholder="Kurze Beschreibung, für alle sichtbar">${esc(b.summary)}</textarea>
  <div class="row" style="margin-top:16px"><button type="button" class="btn" data-fin="save" style="flex:1">Speichern</button><button type="button" class="btn ghost" data-fin="skip">Überspringen</button></div>`;
}
fin.addEventListener('click', async e => {
  const st = e.target.closest('[data-star]'),
    a = e.target.closest('[data-fin]');
  if (st) {
    collectFinish();
    const r = +st.dataset.star;
    setRating(finBook, r === rating(finBook) ? 0 : r);
    renderFinish();
  } else if (a) {
    if (a.dataset.fin === 'save') {
      collectFinish();
      await saveBook(finBook, finOrig);
      toast('Gespeichert');
    }
    fin.close();
    renderReading();
  }
});
async function readingAction(id, act) {
  const b = bookById(id);
  if (!b || !settings.me) return;
  const me = settings.me,
    c = { ...b };
  if (act === 'done') {
    c.readingBy = dropName(b.readingBy);
    c.wantBy = dropName(b.wantBy);
    c.readBy = joinNames([...splitNames(b.readBy), me]);
    c['done@' + me] = localDay();
  }
  if (act === 'stop') {
    c.readingBy = dropName(b.readingBy);
  }
  if (act === 'start') {
    c.wantBy = dropName(b.wantBy);
    c.readingBy = joinNames([...splitNames(b.readingBy), me]);
  }
  if (act === 'back') {
    c.lentTo = c.lentOn = '';
  }
  const saved = await saveBook(c, b);
  if (act === 'back') {
    renderReading();
    toast('Schön, dass es zurück ist');
    return;
  }
  if (act === 'done') {
    renderReading();
    openFinish(saved);
    return;
  }
  toast(act === 'stop' ? 'Pausiert' : 'Viel Spaß beim Lesen!');
  if (act === 'stop' && confirm('Wieder auf deine Leseliste („Will lesen“) setzen?')) {
    const d = bookById(id);
    await saveBook({ ...d, wantBy: joinNames([...splitNames(d.wantBy), me]) });
  }
  renderReading();
}
