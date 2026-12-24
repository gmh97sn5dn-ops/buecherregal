// Prüft die wichtigsten Abläufe im echten Browser mit simulierten Geräten.
//   node test/ablauf.mjs            nur diese Version
//   node test/ablauf.mjs <ordner>   zusätzlich das Update von der Version in <ordner>
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startServer, FakeGitHub, launch, device, sync, allBooks } from './umgebung.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OLD = process.argv[2];
const CATALOG = [
  { isbn: '9783815777091', title: 'Die Kammer der Pharaonen', author: 'Baccalario, Pierdomenico', year: '2008', pages: 233 },
  {
    isbn: '9783551551672',
    title: 'Harry Potter und der Stein der Weisen',
    author: 'Rowling, J. K.',
    year: '1998',
    pages: 335,
    series: ['Harry Potter', 1]
  },
  {
    isbn: '9783551551696',
    title: 'Harry Potter und der Gefangene von Askaban',
    author: 'Rowling, J. K.',
    year: '1999',
    pages: 448,
    series: ['Harry Potter', 3]
  }
];
const OWNERS = ['Marcel', 'Sanja', 'Klara', 'Magda'];
const LOCS = ['Büro', 'Kärnten EG', 'Kärnten OG', ''];
const seed = (n = 2000) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'b' + i,
    title: 'Buch ' + String(i).padStart(4, '0'),
    authors: 'Autor ' + (i % 90),
    owner: OWNERS[i % 4],
    location: LOCS[(i >> 2) % 4],
    genre: i % 3 ? 'Roman' : 'Reise',
    added: new Date(Date.UTC(2026, 0, 1) + i * 6e4).toISOString()
  }));
const stand = books => JSON.stringify({ app: 'buecherregal', version: 2, kind: 'snapshot', exported: '2026-12-01T00:00:00.000Z', books });
const setup = n => {
  const g = new FakeGitHub();
  g.set('stand/start.json', stand(seed(n)));
  return g;
};
const sorted = l => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
const pick = (l, id) => l.find(b => b.id === id);
const typeIsbn = async (p, isbn) => {
  await p.fill('#isbn-input', isbn);
  await p.click('#isbn-form button');
};

const server = await startServer(APP);
const browser = await launch();
const open = [];
const dev = async (github, o = {}) => {
  const d = await device(browser, server, { github, catalog: CATALOG, ...o });
  open.push(d);
  if (github) await sync(d.page);
  return d;
};
let failed = 0;
const ONLY = process.env.NUR; // NUR=Admin: nur Tests, deren Name so beginnt
async function test(name, fn) {
  if (ONLY && !name.startsWith(ONLY)) return;
  try {
    await fn();
    const bad = open.flatMap(d => d.problems);
    assert.deepEqual(bad, [], 'Browser meldet Probleme');
    console.log('ok    ' + name);
  } catch (e) {
    failed++;
    console.log('FEHLER ' + name + '\n' + (e.stack || e));
  }
  for (const d of open.splice(0)) await d.close();
}

if (OLD)
  await test('Update von der alten Version: nichts geht verloren', async () => {
    const g = setup();
    server.root = path.resolve(OLD);
    const { page: p } = await dev(g);
    await p.evaluate(async () => {
      const c = { ...books.find(b => b.id === 'b7'), title: 'Geändert', 'rate@Marcel': '4', 'review@Marcel': 'Gut & schön', lentTo: 'Oma' };
      await saveBook(c);
      await addWish({ title: 'Wunschbuch' });
      await deleteBook('b8');
    });
    await sync(p);
    g.offline = true;
    await p.evaluate(async () => {
      await saveBook({ ...books.find(b => b.id === 'b9'), note: 'noch nicht hochgeladen' });
    });
    const before = await p.evaluate(async () => ({ books: await DB.all(), log: (await DB.all('log')).length, wishes, settings, pendingCount }));
    server.root = APP;
    await p.goto(server.url + '?v=2.2');
    await p.waitForFunction(() => DB.db && books.length);
    assert.equal(await p.textContent('#app-version'), 'Version 2.2');
    const after = await p.evaluate(async () => ({ books: await DB.all(), log: (await DB.all('log')).length, wishes, settings, pendingCount }));
    assert.equal(before.books.length, 1999);
    assert.equal(before.pendingCount, 1);
    assert.deepEqual(sorted(after.books), sorted(before.books));
    assert.deepEqual({ ...after, books: 0 }, { ...before, books: 0 });
    g.offline = false;
    await sync(p);
    assert.equal(await p.evaluate(() => pendingCount), 0);
    // Gerät mit alter Version liest weiter mit
    server.root = path.resolve(OLD);
    const alt = await dev(g, { me: 'Sanja' });
    assert.deepEqual(sorted(await allBooks(alt.page)), sorted(await allBooks(p)));
    server.root = APP;
  });

await test('Zwei Geräte: Änderungen, Offline, Löschen, gleicher Stand', async () => {
  const g = setup(300),
    a = await dev(g),
    b = await dev(g, { me: 'Sanja' });
  g.offline = true;
  await a.page.evaluate(() => saveBook({ ...bookById('b1'), title: 'Von Marcel' }));
  await b.page.evaluate(() => saveBook({ ...bookById('b1'), location: 'Büro', 'rate@Sanja': '5' }));
  await b.page.evaluate(() => deleteBook('b2'));
  g.offline = false;
  g.delay = 30;
  await Promise.all([sync(a.page), sync(b.page)]);
  await sync(a.page);
  await sync(b.page);
  const A = await allBooks(a.page),
    B = await allBooks(b.page);
  assert.deepEqual(sorted(A), sorted(B));
  assert.equal(A.length, 299);
  const x = pick(A, 'b1');
  assert.deepEqual([x.title, x.location, x['rate@Sanja']], ['Von Marcel', 'Büro', '5']);
  assert.ok((await b.page.evaluate(() => DB.all('log'))).some(e => e.user === 'Marcel'));
});

await test('Offenes Buch überschreibt keine fremde Änderung', async () => {
  const g = setup(50),
    a = await dev(g),
    b = await dev(g, { me: 'Sanja' });
  await a.page.evaluate(() => saveBook({ ...bookById('b3'), publisher: 'Neuer Verlag' }));
  await sync(a.page);
  g.delay = 150;
  const running = sync(b.page);
  await b.page.evaluate(() => openSheet(bookById('b3'), false));
  await running;
  await b.page.fill('#sheet [name=note]', 'Notiz von Sanja');
  await b.page.click('#sheet [data-act=save]');
  await b.page.waitForFunction(() => !dlg.open);
  const x = pick(await allBooks(b.page), 'b3');
  assert.deepEqual([x.publisher, x.note], ['Neuer Verlag', 'Notiz von Sanja']);
});

await test('Zwei schnelle Aktionen am selben Buch bleiben beide erhalten', async () => {
  const { page: p } = await dev(setup(20));
  await p.evaluate(async () => {
    const orig = { ...bookById('b4') },
      one = saveBook({ ...orig, lentTo: 'Oma' }, orig);
    await Promise.all([one, readingAction('b4', 'start'), patchBooks([{ id: 'b4', cover: 'x' }])]);
  });
  const x = pick(await allBooks(p), 'b4');
  assert.deepEqual([x.lentTo, x.readingBy, x.cover], ['Oma', 'Marcel', 'x']);
});

await test('Scannen: automatisch speichern, danach Besitzer, Standort und Zustand ändern', async () => {
  const { page: p } = await dev(setup(20));
  await p.click('[data-tab=scan]');
  await typeIsbn(p, CATALOG[0].isbn);
  await p.waitForSelector('.saved');
  await p.click('[data-sact=meta]');
  await p.click('[data-powner=Sanja]');
  await p.click('[data-ploc="Büro"]');
  await p.click('#scan-result [data-scond=Gut]');
  await p.waitForFunction(() => /Sanja · Büro/.test($('.metaline').textContent) && pending.condition === 'Gut');
  await p.waitForTimeout(100);
  const x = (await allBooks(p)).find(b => b.isbn);
  assert.deepEqual(
    [x.title, x.authors, x.pages, x.owner, x.location, x.condition],
    ['Die Kammer der Pharaonen', 'Pierdomenico Baccalario', '233', 'Sanja', 'Büro', 'Gut']
  );
  await p.click('[data-sact=undo]');
  await p.waitForFunction(() => books.length === 20);
});

await test('Kamera liest Barcode und QR-Code, pausiert hinter Dialogen', async () => {
  const g = setup(20),
    { page: p } = await dev(g);
  await p.evaluate(async isbn => {
    delete window.BarcodeDetector; // wie auf dem iPhone: ZXing
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const R = L.map(x => [...x].map(c => 1 - c).join('')),
      G = R.map(x => [...x].reverse().join(''));
    const par = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'][isbn[0]];
    const bits =
      '101' +
      [...isbn.slice(1, 7)].map((d, i) => (par[i] === 'L' ? L : G)[d]).join('') +
      '01010' +
      [...isbn.slice(7)].map(d => R[d]).join('') +
      '101';
    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 720;
    const x = c.getContext('2d');
    window.cam = null;
    setInterval(() => {
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 1280, 720);
      x.fillStyle = '#000';
      if (window.cam) x.drawImage(window.cam, 340, 60, 600, 600);
      else
        [...bits].forEach((b, i) => {
          if (b === '1') x.fillRect(260 + i * 8, 200, 8, 300);
        });
    }, 50);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(20);
  }, CATALOG[0].isbn);
  await p.evaluate(() => openTool($('#quick')));
  await p.evaluate(() => {
    showTab('scan');
  });
  await p.waitForFunction(() => Scanner.running);
  await p.waitForTimeout(900);
  assert.equal(await p.evaluate(() => books.length), 20, 'Dialog offen: nichts scannen');
  await p.evaluate(() => $('#quick').close());
  await p.waitForSelector('.saved');
  assert.equal(await p.evaluate(() => books.length), 21);
  await p.evaluate(async () => {
    await showGrant();
    const q = document.createElement('canvas'),
      s = $('#gr-qr');
    q.width = s.width;
    q.height = s.height;
    q.getContext('2d').drawImage(s, 0, 0);
    window.cam = q;
    $('#gr-me').value;
    hideGrant();
    connectCloud = async g => {
      window.got = g;
    };
    QrScan.start();
  });
  await p.waitForFunction(() => window.got);
  assert.deepEqual(await p.evaluate(() => [window.got.repo, window.got.token]), ['test/buecherregal-daten', 'x']);
});

await test('Falsche ISBN, schnelle Eingabe und Reihe abhaken', async () => {
  const { page: p } = await dev(setup(20));
  await p.click('[data-tab=scan]');
  await typeIsbn(p, '9783815777092');
  await p.click('#isbn-hint [data-fix="9783815777091"]');
  await p.waitForSelector('.saved');
  await p.click('#quick-open');
  await p.type('#quick-in', '0812');
  await p.waitForSelector('.qitem .ok');
  assert.match(await p.textContent('.qitem'), /102 dalmaty/i);
  await p.click('#quick .btn[data-close]');
  await p.click('#series-open');
  await p.waitForSelector('.srow');
  const rows = (await fs.readFile(path.join(APP, 'pl/liste-disney-klub.txt'), 'utf8')).trim().split('\n').length;
  assert.equal(await p.locator('.srow').count(), rows);
  await p.locator('.srow:not([disabled])').nth(0).click();
  await p.locator('.srow:not([disabled])').nth(3).click();
  await p.click('#series-add');
  await p.waitForFunction(() => books.length === 24);
});

await test('Nummer zweimal vergeben: richtigen Titel wählen', async () => {
  const { page: p } = await dev(setup(20));
  await p.route('**/liste-disney-klub.txt', async r => {
    const res = await r.fetch(),
      text = (await res.text()).replace(/^9788323709152\tGdzie.*\n/m, '');
    await r.fulfill({ response: res, body: text + '9788323709152\tGdzie jest Nemo – piknik z rekinem\t\t\tEgmont Polska\t2005\t\t\n' });
  });
  await p.click('[data-tab=scan]');
  await p.click('#quick-open');
  await p.type('#quick-in', '0915');
  await p.waitForSelector('.qitem .ok');
  assert.match(await p.textContent('.qitem b'), /Król Lew II/);
  await p.click('[data-q=alt]');
  await p.waitForFunction(() => books.length === 21 && books.some(b => /Nemo/.test(b.title)) && !books.some(b => /Lew/.test(b.title)));
  await p.waitForTimeout(1600);
  await p.type('#quick-in', '0915');
  await p.waitForFunction(() => qItems.length === 2 && qItems[0].st === 'dup');
  await p.evaluate(() => saveBook({ ...blankBook(), title: 'Król Lew II – czas Simby', isbn: '9788323701460' }));
  await p.evaluate(() => deleteBook(books.find(b => /Nemo/.test(b.title)).id));
  await p.waitForTimeout(1600);
  await p.type('#quick-in', '0915');
  await p.waitForFunction(() => qItems.length === 3 && qItems[0].st === 'dup');
  assert.match(await p.textContent('.qitem'), /gleicher Titel, aber ISBN 9788323701460/);
  await p.click('.qitem:first-child [data-q=alt]');
  await p.waitForFunction(() => books.some(b => /Nemo/.test(b.title)) && books.some(b => /Lew II/.test(b.title)));
  await p.waitForTimeout(1600);
  await p.type('#quick-in', '0915');
  await p.waitForFunction(() => qItems.length === 4 && qItems[0].st === 'dup');
  await p.click('.qitem:first-child [data-q=other]');
  assert.equal(await p.inputValue('#sheet [name=title]'), '');
  await p.evaluate(() => dlg.close());
  await p.evaluate(() => openSeries());
  await p.waitForSelector('.srow');
  const state = async t => p.locator('.srow', { hasText: t }).first().isDisabled();
  assert.deepEqual([await state('piknik z rekinem'), await state('Król Lew II')], [true, false]);
});

await test('Haben wir das schon? Wunschliste und Reihen', async () => {
  const { page: p } = await dev(setup(20));
  await p.click('[data-tab=scan]');
  await p.click('[data-shop="1"]');
  await typeIsbn(p, CATALOG[1].isbn);
  await p.click('[data-sact=wish]');
  await p.waitForFunction(() => wishes.length === 1);
  assert.equal(await p.evaluate(() => books.length), 20);
  await p.click('[data-shop="0"]');
  await typeIsbn(p, CATALOG[1].isbn);
  await p.waitForSelector('.saved');
  await p.waitForFunction(() => !wishes.length);
  await typeIsbn(p, CATALOG[2].isbn);
  await p.waitForFunction(() => books.length === 22);
  await p.click('[data-shop="1"]');
  await typeIsbn(p, CATALOG[1].isbn);
  assert.match(await p.textContent('.verdict.yes'), /Haben wir schon/);
  await p.click('[data-tab=reading]');
  await p.click('[data-rt=series]');
  assert.match(await p.textContent('.sgroup summary'), /Harry Potter.*fehlt Band 2/s);
  await p.click('.sgroup summary');
  await p.click('[data-vwish="2"]');
  await p.waitForFunction(() => wishes[0]?.title === 'Harry Potter, Band 2');
});

await test('Lesen, bewerten, verleihen, Lesejahr', async () => {
  const { page: p } = await dev(setup(20));
  await p.click('[data-id=b19]');
  await p.click('[data-act=want]');
  await p.waitForSelector('.on-want');
  await p.click('[data-star="3"]');
  await p.waitForSelector('[data-star="3"][aria-pressed=true]');
  await p.fill('#sheet [name=lentTo]', 'Oma');
  await p.click('#sheet [data-act=save]');
  await p.click('[data-tab=reading]');
  await p.click('[data-rid=b19] [data-ra=start]');
  await p.click('[data-rid=b19] [data-ra=done]');
  await p.click('#finish [data-star="5"]');
  await p.fill('#finish [name="review@Marcel"]', 'Toll');
  await p.click('[data-fin=save]');
  await p.click('[data-rt=lent]');
  await p.click('[data-ra=back]');
  await p.waitForFunction(() => !bookById('b19').lentTo);
  await p.click('[data-rt=year]');
  assert.match(await p.textContent('.nums'), /1Buch gelesen/);
  const x = pick(await allBooks(p), 'b19');
  assert.deepEqual([x['rate@Marcel'], x['review@Marcel'], x.readBy, x.wantBy, x.readingBy, x.lentOn], ['5', 'Toll', 'Marcel', '', '', '']);
});

await test('Suche, Filter „nicht“, lange Liste, Abbrechen mit Rückfrage', async () => {
  const { page: p } = await dev(setup());
  assert.equal(await p.locator('.book').count(), 120);
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await p.waitForFunction(() => document.querySelectorAll('.book').length > 120);
  await p.evaluate(() => scrollTo(0, 0));
  await p.click('#owner-filter [data-f=Sanja]');
  await p.click('#filterbtn');
  await p.click('#pick [data-g=loc][data-not="1"]');
  await p.click('#pick [data-v="Kärnten EG"]');
  await p.click('#pick [data-v="Kärnten OG"]');
  await p.click('#pick [data-done]');
  const want = seed().filter(b => b.owner === 'Sanja' && !b.location.startsWith('Kärnten')).length;
  assert.equal(await p.textContent('#resultcount'), `${want} von 2000 Büchern`);
  await p.click('#activef [data-clear]');
  await p.fill('#q', 'Buch 0005');
  assert.equal(await p.locator('.book').count(), 1);
  await p.click('.book');
  await p.fill('#sheet [name=note]', 'x');
  let asked = 0;
  p.answer = d => {
    asked++;
    return asked === 1 ? d.dismiss() : d.accept();
  };
  await p.keyboard.press('Escape');
  await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => dlg.open), true);
  await p.mouse.click(200, 5);
  await p.waitForFunction(() => !dlg.open);
  assert.equal(asked, 2);
  assert.equal(await p.evaluate(() => bookById('b5').note), '');
});

await test('Auswahl: mehrere Bücher auf einmal ändern und rückgängig machen', async () => {
  const g = setup(300),
    { page: p } = await dev(g);
  await p.evaluate(() => saveBook({ ...bookById('b1'), series: 'Alt, Band 7' }));
  const before = await allBooks(p);
  await p.click('#owner-filter [data-f=Sanja]');
  await p.click('#pick-start');
  assert.equal(await p.isDisabled('[data-bulk=edit]'), true);
  await p.click('#pick-all');
  assert.equal(await p.textContent('#pick-n'), '75 ausgewählt');
  await p.locator('.prow').first().click();
  await p.fill('#q', 'Buch 0001');
  assert.equal(await p.textContent('#pick-n'), '74 ausgewählt (73 gerade ausgeblendet)');
  await p.click('[data-bulk=edit]');
  await p.click('[data-bfield=series]');
  await p.fill('#bulk [name=series]', 'Klub Disneya');
  await p.click('[data-bfield=location]');
  assert.equal(await p.inputValue('#bulk [name=series]'), 'Klub Disneya');
  await p.click('[data-bloc=Dachboden]');
  await p.click('#bulk-go');
  await p.waitForSelector('#bulk-undo');
  let l = await allBooks(p),
    hit = l.filter(b => b.series.startsWith('Klub Disneya') && b.location === 'Dachboden');
  assert.equal(hit.length, 74);
  assert.ok(hit.every(b => b.owner === 'Sanja'));
  assert.equal(pick(l, 'b1').series, 'Klub Disneya, Band 7');
  await sync(p);
  await p.click('#bulk-undo');
  await p.waitForFunction(() => !bulk.open);
  const plain = x => sorted(x).map(({ updated, ...b }) => b);
  assert.deepEqual(plain(await allBooks(p)), plain(before));
  await p.click('[data-bulk=read]');
  await p.click('[data-bwho=Klara]');
  await p.click('#bulk-go');
  await p.click('#bulk [data-close]');
  await p.click('[data-bulk=list]');
  await p.click('#bulk-go');
  await p.waitForSelector('#bulk-undo');
  await p.click('#bulk [data-close]');
  await p.click('[data-bulk=move]');
  await p.click('[data-bloc="-"]');
  await p.click('#bulk-go');
  await p.click('#bulk-end');
  l = await allBooks(p);
  assert.deepEqual([pick(l, 'b1').readBy, pick(l, 'b1').wantBy, pick(l, 'b1').location, l.filter(b => b.wantBy).length], ['Klara', 'Marcel', '', 74]);
  assert.equal(await p.isVisible('#pickbar'), false);
  await p.evaluate(() => setAdmin(true));
  await p.click('#pick-start');
  await p.locator('.prow').first().click();
  await p.click('[data-bulk=delete]');
  await p.waitForFunction(() => books.length === 299);
  await p.click('#bulk-undo');
  await p.waitForFunction(() => books.length === 300);
  await sync(p);
  const other = await dev(g, { me: 'Sanja' });
  assert.deepEqual(plain(await allBooks(other.page)), plain(await allBooks(p)));
});

await test('Ansicht: Liste oder Kacheln, nur auf diesem Gerät', async () => {
  const { page: p } = await dev(setup(30));
  await p.click('[data-tab=settings]');
  await p.click('[data-view=list]');
  await p.click('[data-tab=lib]');
  assert.equal(await p.locator('.brow').count(), 30);
  await p.reload();
  await p.waitForSelector('.brow');
  await p.locator('.brow').first().click();
  assert.equal(await p.evaluate(() => dlg.open), true);
  await p.evaluate(() => dlg.close());
  await p.click('[data-tab=settings]');
  await p.click('[data-view=grid]');
  await p.click('[data-tab=lib]');
  assert.equal(await p.locator('.book').count(), 30);
});

await test('Backup exportieren, importieren, Notlösung als Datei', async () => {
  const g = setup(20),
    { page: p } = await dev(g);
  await p.evaluate(async () => {
    await saveBook({ ...bookById('b1'), note: 'a;"b"\nc', 'review@Marcel': 'fein' });
    await addWish({ title: 'Wunsch' });
  });
  await p.click('[data-tab=settings]');
  const files = [];
  p.on('download', d => files.push(d));
  await p.click('#backup-btn');
  await p.waitForTimeout(1200);
  assert.equal(files.length, 2);
  const tmp = await Promise.all(
    files.map(async f => {
      const n = path.join('/tmp', f.suggestedFilename());
      await f.saveAs(n);
      return n;
    })
  );
  const json = tmp.find(f => f.endsWith('.json')),
    csv = tmp.find(f => f.endsWith('.csv'));
  const { page: q } = await dev(null);
  await q.setInputFiles('#imp-file', json);
  await q.waitForFunction(() => books.length === 20 && wishes.length === 1);
  const strip = l => sorted(l).map(({ updated, ...b }) => b);
  assert.deepEqual(strip(await allBooks(q)), strip(await allBooks(p)));
  await q.evaluate(() => {
    settings.currentLocation = 'Dachboden';
  });
  await fs.writeFile('/tmp/teil.csv', 'id;titel\nb0;Neuer Titel\n');
  await q.setInputFiles('#imp-file', '/tmp/teil.csv');
  await q.waitForFunction(() => bookById('b0').title === 'Neuer Titel');
  assert.equal(await q.evaluate(() => bookById('b0').location), 'Büro');
  await q.setInputFiles('#imp-file', csv);
  await q.waitForFunction(() => bookById('b0').title === 'Buch 0000');
  const [lib] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => saveLibrary())]);
  await lib.saveAs('/tmp/bibliothek.json');
  await q.setInputFiles('#lib-file', '/tmp/bibliothek.json');
  await q.waitForFunction(() => fileMeta && fileMeta.name === 'bibliothek.json');
  assert.equal(await q.evaluate(() => books.length), 20);
});

await test('Admin: umbenennen, Doppelte, Genres, fehlende Daten, ISBN-Suche, lokal löschen', async () => {
  const g = new FakeGitHub();
  g.set(
    'stand/x.json',
    stand([
      {
        id: 'a',
        title: 'Die Kammer der Pharaonen',
        authors: 'Pierdomenico Baccalario',
        year: '2008',
        publisher: 'Testverlag',
        owner: 'Sanja',
        'rate@Sanja': '4',
        readBy: 'Sanja',
        added: '2026-01-01'
      },
      { id: 'b', title: '', isbn: CATALOG[1].isbn, owner: 'Klara', added: '2026-01-02' },
      { id: 'c', title: 'Doppelt', authors: 'X Y', owner: 'Klara', added: '2026-01-03' },
      { id: 'd', title: 'Doppelt', authors: 'X Y', owner: 'Klara', note: 'zwei', added: '2026-01-04' }
    ])
  );
  const { page: p } = await dev(g);
  await p.click('[data-tab=settings]');
  await p.click('#admin-toggle');
  await p.locator('#owners-edit input[value=Sanja]').fill('Oma Sanja');
  await p.keyboard.press('Tab');
  await p.waitForFunction(() => bookById('a').owner === 'Oma Sanja');
  assert.deepEqual(await p.evaluate(() => [bookById('a')['rate@Oma Sanja'], bookById('a').readBy]), ['4', 'Oma Sanja']);
  await p.click('[data-dup=toggle]');
  await p.click('[data-dup=keep][data-id=c]');
  await p.waitForFunction(() => books.length === 3 && bookById('c').note === 'zwei');
  await p.click('#enrich');
  await p.waitForFunction(() => /^Fertig/.test($('#enrich-status').textContent));
  assert.match(await p.evaluate(() => bookById('b').title), /^Harry Potter/);
  await p.click('[data-isbn=run]');
  await p.waitForFunction(() => bookById('a').isbn === '9783815777091');
  await p.click('#genre-run');
  await p.waitForFunction(() => /^Fertig/.test($('#genre-status').textContent));
  assert.equal(await p.evaluate(() => bookById('a').genre), 'Roman');
  await sync(p);
  const before = await allBooks(p);
  await p.evaluate(() => {
    cloud = null;
  });
  await p.click('#wipe');
  await p.waitForFunction(() => books.length === 0);
  await p.reload();
  await p.waitForFunction(() => DB.db && cloud);
  await sync(p);
  await p.waitForFunction(() => cloudState.st === 'ok');
  assert.deepEqual(sorted(await allBooks(p)), sorted(before));
});

await browser.close();
server.close();
console.log(failed ? failed + ' fehlgeschlagen' : 'Alles in Ordnung');
process.exit(failed ? 1 : 0);
