'use strict';
/* ---------- ISBN ---------- */
const cleanIsbn = s =>
  String(s || '')
    .toUpperCase()
    .replace(/[^0-9X]/g, '');
function check13(s) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += +s[i] * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}
const valid13 = s => /^\d{13}$/.test(s) && check13(s) === +s[12];
function valid10(s) {
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : +s[i]) * (10 - i);
  return sum % 11 === 0;
}
function normIsbn(raw) {
  const s = cleanIsbn(raw);
  if (valid13(s) && /^97[89]/.test(s)) return s;
  if (valid10(s)) {
    const b = '978' + s.slice(0, 9);
    return b + check13(b);
  }
  return null;
}

/* Vertippte ISBN: alle gültigen Nummern, die sich nur um eine Ziffer oder einen Zahlendreher unterscheiden (Prüfziffer zuerst) */
function isbnFixes(raw) {
  const s = cleanIsbn(raw),
    out = [],
    add = x => {
      const n = normIsbn(x);
      if (n && !out.includes(n)) out.push(n);
    },
    D = '0123456789';
  if (!/^\d{9,13}$|^\d{9}X$/.test(s) || s.length === 11) return out;
  if (s.length === 13 || s.length === 10) {
    for (const d of D + (s.length === 10 ? 'X' : '')) add(s.slice(0, -1) + d);
    for (let i = 0; i < s.length - 1; i++) add(s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2));
    for (let i = 0; i < s.length - 1; i++) for (const d of D) add(s.slice(0, i) + d + s.slice(i + 1));
  } else for (let i = s.length; i >= 0; i--) for (const d of D + (s.length === 9 && i === 9 ? 'X' : '')) add(s.slice(0, i) + d + s.slice(i)); // eine Ziffer fehlt
  return out;
}
let hintRun = 0;
async function showIsbnHint(raw) {
  const el = $('#isbn-hint'),
    run = ++hintRun,
    s = cleanIsbn(raw),
    fixes = isbnFixes(raw);
  const row = (isbn, title, sub) =>
    `<button type="button" class="list-row hintrow" data-fix="${isbn}"><span class="info"><span class="btitle" style="margin:0">${esc(title)}</span><span class="bauthor">${esc(sub)}</span></span></button>`;
  if (!fixes.length) {
    el.innerHTML = `<div class="card hint"><b>Das ist keine gültige ISBN.</b><p class="muted small">Eine ISBN hat 13 Ziffern und beginnt mit 978 oder 979, bei älteren Büchern sind es 10. Deine Eingabe hat ${s.length}.</p></div>`;
    return;
  }
  const full = s.length === 13 || s.length === 10,
    why = full ? 'Die Prüfziffer passt nicht, eine Ziffer ist falsch.' : 'Es fehlt eine Ziffer.';
  el.innerHTML = `<div class="card hint"><b>${why}</b><p class="muted small">Suche passende Bücher …</p></div>`;
  const hits = new Map(),
    put = (i, r) => {
      if (r && r.title) hits.set(i, r);
    };
  let failed = false;
  const rest = fixes.filter(i => !plIsbn(i));
  await Promise.all([
    ...fixes.filter(plIsbn).map(i =>
      srcPl(i)
        .then(r => put(i, r))
        .catch(() => {
          failed = true;
        })
    ),
    rest.length
      ? dnbQuery(rest.map(i => 'num=' + i).join(' or '), 30)
          .then(rs =>
            Promise.all(
              rest
                .filter(i => rs.some(r => r.isbns.includes(i)))
                .slice(0, 5)
                .map(i => srcDnb(i).then(r => put(i, r)))
            )
          )
          .catch(() => {
            failed = true;
          })
      : 0
  ]);
  if (run !== hintRun) return;
  const list = fixes.filter(i => hits.has(i)).slice(0, 5);
  el.innerHTML =
    `<div class="card hint"><b>${why}</b>` +
    (list.length
      ? `<p class="muted small">Meintest du ${list.length > 1 ? 'eines davon' : 'dieses Buch'}?</p>` +
        list
          .map(i => {
            const r = hits.get(i);
            return row(i, r.title, [r.authors, r.publisher, r.year, i].filter(Boolean).join(' · '));
          })
          .join('')
      : `<p class="muted small">${failed ? 'Die Kataloge sind gerade nicht erreichbar.' : 'Kein ähnliches Buch gefunden.'} Vergleiche die Zahl noch einmal mit dem Buch${full ? ' oder suche mit der berechneten Prüfziffer' : ''}.</p>` +
        (full ? row(fixes[0], fixes[0], 'mit berechneter Prüfziffer suchen') : '')) +
    '</div>';
}
const clearIsbnHint = () => {
  hintRun++;
  $('#isbn-hint').innerHTML = '';
};

/* ---------- Buchdaten suchen ---------- */
async function fetchText(url, ms = 9000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) throw new Error(r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}
const fetchJson = async (url, ms) => JSON.parse(await fetchText(url, ms));
const flipName = n => {
  const p = String(n).split(',');
  return p.length === 2 ? p[1].trim() + ' ' + p[0].trim() : String(n).trim();
};
async function srcGoogle(isbn) {
  const j = await fetchJson('https://www.googleapis.com/books/v1/volumes?q=isbn:' + isbn);
  const items = (j.items || []).map(i => i.volumeInfo).filter(Boolean);
  const v = items[0];
  if (!v) return null;
  const withImg = items.find(x => x.imageLinks) || {};
  let cover = (withImg.imageLinks && (withImg.imageLinks.thumbnail || withImg.imageLinks.smallThumbnail)) || '';
  cover = cover.replace(/^http:/, 'https:').replace('&edge=curl', '');
  return {
    title: [v.title, v.subtitle].filter(Boolean).join(' – '),
    authors: (v.authors || []).join(', '),
    publisher: v.publisher || '',
    year: String(v.publishedDate || '').slice(0, 4),
    pages: v.pageCount || '',
    cover,
    genre: genreOf((v.categories || []).join('\n'))
  };
}
async function srcOpenLibrary(isbn) {
  const j = await fetchJson('https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn + '&format=json&jscmd=data');
  const d = j['ISBN:' + isbn];
  if (!d) return null;
  return {
    title: [d.title, d.subtitle].filter(Boolean).join(' – '),
    authors: (d.authors || []).map(a => a.name).join(', '),
    publisher: (d.publishers || []).map(p => p.name).join(', '),
    year: ((d.publish_date || '').match(/\d{4}/) || [''])[0],
    pages: d.number_of_pages || '',
    cover: (d.cover && (d.cover.medium || d.cover.large)) || ''
  };
}
const PUB_SERIES =
  /taschenb|bibliothek|biblioteka|verlag|edition|rororo|\bdtv|insel|suhrkamp|fischer|goldmann|heyne|ullstein|diogenes|reclam|piper|aufbau|klub|club|lektur|klasyk|bestseller|kanon|universal|weltliteratur|gesammelte|werke|seria\b|kolekcja|schriften|studien|beiträge/i;
// MARC21-XML (Deutsche Nationalbibliothek, K10plus)
const marcSubs = (f, code) =>
  f ? [...f.getElementsByTagNameNS('*', 'subfield')].filter(s => s.getAttribute('code') === code).map(s => s.textContent) : [];
const marcSub = (f, code) => marcSubs(f, code)[0] || '';
const tidy = v =>
  String(v || '')
    .replace(/[\u0098\u009C]|<<|>>/g, '')
    .replace(/\s*[\/:;,=.]\s*$/, '')
    .trim();
// je Datensatz eine Funktion: Feldnummer → Felder
function marcRecords(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return [...doc.getElementsByTagNameNS('*', 'record')]
    .map(x => [...x.children].filter(d => d.localName === 'datafield'))
    .filter(d => d.length)
    .map(d => tag => d.filter(f => f.getAttribute('tag') === tag));
}
const marcTitle = t => [tidy(marcSub(t, 'a')), tidy(marcSub(t, 'b'))].filter(Boolean).join(' – ');
function marcBasics(fields, authorTags) {
  const pub = fields('264')[0] || fields('260')[0];
  return {
    publisher: tidy(marcSub(pub, 'b')),
    year: (marcSub(pub, 'c').match(/\d{4}/) || [''])[0],
    pages: (marcSub(fields('300')[0], 'a').match(/(\d+)\s*S/) || [])[1] || '',
    authors: joinNames(authorTags.map(f => flipName(tidy(marcSub(f, 'a')))).filter(Boolean))
  };
}
function parseMarc(xml) {
  const recs = marcRecords(xml).map(fields => {
    const t = fields('245')[0];
    return { fields, t, part: tidy(marcSub(t, 'p')), num: tidy(marcSub(t, 'n')).replace(/^\[.*\]$/, '') };
  });
  if (!recs.length) return null;
  // eigener Eintrag vor Teil einer Reihe; mehrere verschiedene Teile = Gesamtausgabe
  const own = recs.find(r => !r.part && !r.num),
    parts = new Set(recs.map(r => r.part || r.num)),
    r = own || recs[0],
    fields = r.fields;
  const main = marcTitle(r.t);
  let title = main,
    series = '';
  if (!own && parts.size === 1) {
    if (r.part) {
      title = r.part.replace(/\s+:\s+/g, ' – ');
      series = [main, r.num].filter(Boolean).join(', ');
    } else title = main + ' – ' + r.num;
  }
  const inSeries = recs.filter(x => x.part);
  if (own && inSeries.length === 1) {
    const m = tidy(marcSub(inSeries[0].t, 'a'));
    if (nrm(m) !== nrm(marcSub(r.t, 'a'))) series = [m, inSeries[0].num].filter(Boolean).join(', ');
  }
  const fromPart = !!series;
  if (!series)
    for (const [tag, code] of [
      ['800', 't'],
      ['830', 'a'],
      ['490', 'a']
    ]) {
      // „Harry Potter ; Band 3“, aber keine Verlagsreihen
      const f = fields(tag).find(x => {
        const n = tidy(marcSub(x, code)),
          v = (marcSub(x, 'v').match(/(?:^|\D)(\d{1,2})(?!\d)/) || [])[1];
        return n && +v > 0 && +v <= 40 && !PUB_SERIES.test(n);
      });
      if (f) {
        series = tidy(marcSub(f, code)) + ', Band ' + +marcSub(f, 'v').match(/(?:^|\D)(\d{1,2})(?!\d)/)[1];
        break;
      }
    }
  const text = [],
    codes = [];
  for (const x of recs) {
    x.fields('655').forEach(f => text.push(marcSub(f, 'a')));
    x.fields('689').forEach(f => {
      if (marcSub(f, 'A') === 'f') text.push(marcSub(f, 'a'));
    });
    x.fields('653').forEach(f => {
      const v = marcSub(f, 'a');
      if (/^\(VLB-WN\)/.test(v)) text.push(v.replace(/^[^:]*:\s*/, '').replace(/^[^\/]*\/\s*/, ''));
    });
    text.push(marcSub(x.t, 'b'), x.part.split(' : ')[1] || '');
    [...x.fields('082'), ...x.fields('084')].forEach(f => {
      const a = marcSubs(f, 'a').map(s => s.trim());
      if (f.getAttribute('tag') === '082' || (a.length <= 4 && a.some(v => /^([BKS]|\d{3}(\.\d+)?)$/.test(v)))) codes.push(...a);
      else if (a.includes('B')) codes.push('B');
    });
  }
  const people = [...fields('100'), ...fields('700').filter(f => /aut|Verfasser/i.test(marcSub(f, '4') + marcSub(f, 'e')))];
  return { title, series, fromPart, ...marcBasics(fields, people), genre: genreOf(text.filter(Boolean).join('\n'), codes) };
}
async function srcDnb(isbn) {
  return parseMarc(
    await fetchText(
      'https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&query=num%3D' + isbn + '&recordSchema=MARC21-xml&maximumRecords=5'
    )
  );
}
function parseMarcAll(xml) {
  const out = [];
  for (const fields of marcRecords(xml)) {
    const fmt = [...fields('300'), ...fields('337'), ...fields('338')].map(f => marcSub(f, 'a')).join(' ');
    if (/Online|CD|DVD|Audio|MP3|Kassette|Tonträger|Datenträger|Video/i.test(fmt)) continue;
    const isbns = [];
    for (const f of fields('020'))
      for (const v of [...marcSubs(f, 'a'), ...marcSubs(f, '9')]) {
        const d = cleanIsbn(v),
          n = normIsbn(d.length >= 13 ? d.slice(0, 13) : d.slice(0, 10));
        if (n && !isbns.includes(n)) isbns.push(n);
      }
    out.push({ title: marcTitle(fields('245')[0]), ...marcBasics(fields, [...fields('100'), ...fields('700')]), isbns });
  }
  return out;
}
async function dnbQuery(cql, max = 40) {
  const url =
    'https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=MARC21-xml&maximumRecords=' +
    max +
    '&query=' +
    encodeURIComponent(cql);
  return parseMarcAll(await fetchText(url, 15000));
}
// Österreichischer Bibliothekenverbund (alte Bücher sind dort oft nur mit ISBN-10 verzeichnet)
async function srcObv(isbn) {
  const q = ['alma.isbn=' + isbn, isbn10(isbn) && 'alma.isbn=' + isbn10(isbn)].filter(Boolean).join(' or ');
  return parseMarc(
    await fetchText(
      'https://obv-at-obvsg.alma.exlibrisgroup.com/view/sru/43ACC_NETWORK?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=5&query=' +
        encodeURIComponent(q)
    )
  );
}
async function srcK10(isbn) {
  return parseMarc(
    await fetchText(
      'https://sru.k10plus.de/opac-de-627?version=1.1&operation=searchRetrieve&query=pica.isb%3D' + isbn + '&maximumRecords=5&recordSchema=marcxml'
    )
  );
}
// Polnische Nationalbibliothek: liegt als eigenes Verzeichnis neben der App (pl/0…4095.txt, siehe werkzeug/katalog_pl.py)
const plIsbn = i => /^(97883|97983)/.test(i),
  PL_SHARDS = new Map();
async function srcPl(isbn) {
  const k = +isbn.slice(0, 12) % 4096;
  if (!PL_SHARDS.has(k)) {
    if (PL_SHARDS.size > 40) PL_SHARDS.clear();
    const p = fetchText('pl/' + k + '.txt', 15000);
    PL_SHARDS.set(k, p);
    p.catch(() => PL_SHARDS.delete(k));
  }
  const line = (await PL_SHARDS.get(k)).split('\n').find(l => l.startsWith(isbn + '\t'));
  if (!line) return null;
  const [, title, series, authors, publisher, year, pages, kw] = line.split('\t');
  return {
    title,
    series: series.replace(/\s+\/\s.*$/, ''),
    authors,
    publisher: publisher.replace(/^\[?["„”]|["„”]\]?$/g, ''),
    year,
    pages,
    genre: genrePl(kw)
  };
}
function isbn10(i13) {
  if (!/^978\d{10}$/.test(i13)) return '';
  const b = i13.slice(3, 12);
  let s = 0;
  for (let i = 0; i < 9; i++) s += +b[i] * (10 - i);
  const c = (11 - (s % 11)) % 11;
  return b + (c === 10 ? 'X' : c);
}
function probeImage(url, ms = 6000) {
  return new Promise(res => {
    const i = new Image();
    const t = setTimeout(() => res(false), ms);
    i.onload = () => {
      clearTimeout(t);
      res(i.naturalWidth > 20);
    };
    i.onerror = () => {
      clearTimeout(t);
      res(false);
    };
    i.src = url;
  });
}
async function findCover(isbn) {
  const i10 = isbn10(isbn),
    urls = [
      'https://covers.openlibrary.org/b/isbn/' + isbn + '-M.jpg?default=false',
      i10 && 'https://images-na.ssl-images-amazon.com/images/P/' + i10 + '.03.L.jpg'
    ].filter(Boolean);
  const ok = await Promise.all(urls.map(u => probeImage(u)));
  return urls.find((u, i) => ok[i]) || '';
}
let lastLookupLog = '';
async function lookup(isbn) {
  const names = ['DNB', 'Google', 'K10plus', 'OpenLibrary', 'Polen'],
    order = plIsbn(isbn) ? [4, 0, 1, 2, 3] : [0, 1, 2, 3, 4];
  const [res, cover] = await Promise.all([
    Promise.allSettled([srcDnb(isbn), srcGoogle(isbn), srcK10(isbn), srcOpenLibrary(isbn), srcPl(isbn)]),
    findCover(isbn)
  ]);
  lastLookupLog = res
    .map(
      (r, i) =>
        names[i] +
        ': ' +
        (r.status === 'rejected' ? 'Fehler ' + ((r.reason && (r.reason.message || r.reason.name)) || '') : r.value ? 'ok' : 'nichts')
    )
    .join(' · ');
  const out = { title: '', series: '', authors: '', publisher: '', year: '', pages: '', cover: '', genre: '' };
  for (const r of order.map(i => res[i]))
    if (r.status === 'fulfilled' && r.value) for (const k in out) if (!out[k] && r.value[k]) out[k] = String(r.value[k]);
  if (!out.title) {
    try {
      const r = await srcObv(isbn);
      lastLookupLog += ' · Österreich: ' + (r ? 'ok' : 'nichts');
      if (r) for (const k in out) if (!out[k] && r[k]) out[k] = String(r[k]);
    } catch (e) {
      lastLookupLog += ' · Österreich: Fehler ' + (e.message || e.name);
    }
  }
  if (!out.cover) out.cover = cover;
  out.title = out.title.replace(/\s*\((German|English) Edition\)\s*$/i, '');
  return out.title || out.cover ? out : null;
}
