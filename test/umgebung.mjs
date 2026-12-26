// Testumgebung: kleiner Webserver, nachgebautes GitHub und nachgebaute Kataloge.
// Es wird nichts aus dem Internet geladen; alles andere wird blockiert und als Fehler gemeldet.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain' };

export async function startServer(root) {
  const state = { root };
  const server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    try {
      const data = await fs.readFile(path.join(state.root, path.normalize(p)));
      res.writeHead(200, { 'content-type': (TYPES[path.extname(p)] || 'application/octet-stream') + '; charset=utf-8' });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  state.url = `http://127.0.0.1:${server.address().port}/`;
  state.close = () => server.close();
  return state;
}

// Privates Repository im Speicher: tree, blobs, contents – mit echter Versionsprüfung (409)
export class FakeGitHub {
  files = new Map();
  offline = false;
  puts = 0;
  delay = 0;
  set(p, data) {
    const sha = crypto.createHash('sha1').update(data).digest('hex');
    this.files.set(p, { sha, data });
    return sha;
  }
  async handle(route) {
    const req = route.request();
    if (this.offline) return route.abort();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (status, body) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (this.delay) await new Promise(r => setTimeout(r, this.delay));
    const rest = decodeURIComponent(new URL(req.url()).pathname).replace(/^\/repos\/[^/]+\/[^/]+/, '');
    if (!rest) return json(200, { private: !this.public });
    if (rest.startsWith('/git/trees/')) return json(200, { tree: [...this.files].map(([p, f]) => ({ path: p, sha: f.sha, type: 'blob' })) });
    if (rest.startsWith('/git/blobs/')) {
      const f = [...this.files.values()].find(x => x.sha === rest.slice(11));
      return f ? route.fulfill({ status: 200, headers, contentType: 'application/json', body: f.data }) : json(404, {});
    }
    const p = rest.replace('/contents/', ''),
      cur = this.files.get(p);
    if (req.method() === 'GET' && cur && req.headers().accept.includes('raw')) return route.fulfill({ status: 200, headers, body: cur.data });
    if (req.method() === 'GET') return cur ? json(200, { sha: cur.sha }) : json(404, {});
    const body = req.postDataJSON();
    if ((cur?.sha || '') !== (body.sha || '')) return json(409, {});
    this.puts++;
    return json(200, { content: { sha: this.set(p, Buffer.from(body.content, 'base64')) } });
  }
}

const sub = (c, v) => `<subfield code="${c}">${v}</subfield>`;
export const marc = list =>
  `<searchRetrieveResponse><records>${list
    .map(
      b => `<record><recordData><record xmlns="http://www.loc.gov/MARC21/slim">
    <datafield tag="020">${sub('a', b.isbn)}</datafield><datafield tag="100">${sub('a', b.author)}</datafield>
    <datafield tag="245">${sub('a', b.title)}</datafield><datafield tag="264">${sub('b', b.publisher || 'Testverlag')}${sub('c', b.year || '2001')}</datafield>
    <datafield tag="300">${sub('a', (b.pages || 200) + ' S.')}</datafield><datafield tag="655">${sub('a', b.genre || 'Roman')}</datafield>
    ${b.series ? `<datafield tag="800">${sub('t', b.series[0])}${sub('v', 'Band ' + b.series[1])}</datafield>` : ''}
  </record></recordData></record>`
    )
    .join('')}</records></searchRetrieveResponse>`;

export async function launch() {
  return chromium.launch({ channel: 'chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
}

// Ein Gerät = eigener Speicher, iPhone-Größe
export async function device(browser, server, { github, catalog = [], me = 'Marcel', dark = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: dark ? 'dark' : 'light', acceptDownloads: true });
  const problems = [];
  await ctx.route(
    u => !u.href.startsWith(server.url),
    route => {
      const url = route.request().url(),
        headers = { 'access-control-allow-origin': '*' };
      if (url.startsWith('https://api.github.com/') && github) return github.handle(route);
      if (url.startsWith('https://services.dnb.de/')) {
        const q = decodeURIComponent(url);
        return route.fulfill({
          status: 200,
          headers,
          contentType: 'application/xml',
          body: marc(
            catalog.filter(
              b =>
                q.includes('num=' + b.isbn) ||
                b.title
                  .toLowerCase()
                  .split(' ')
                  .some(w => q.includes('tit=' + w))
            )
          )
        });
      }
      if (/k10plus|obvsg/.test(url)) return route.fulfill({ status: 200, headers, contentType: 'application/xml', body: marc([]) });
      if (/googleapis|openlibrary\.org\/api/.test(url)) return route.fulfill({ status: 200, headers, json: {} });
      if (route.request().resourceType() !== 'image') problems.push('unerwarteter Abruf: ' + url);
      return route.abort();
    }
  );
  if (github)
    await ctx.addInitScript(who => {
      localStorage.setItem('buecherregal.cloud', JSON.stringify({ repo: 'test/buecherregal-daten', token: 'x' }));
      if (!localStorage.getItem('buecherregal.settings.v1'))
        localStorage.setItem('buecherregal.settings.v1', JSON.stringify({ me: who, currentOwner: who, lastBackup: Date.now() }));
    }, me);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => problems.push('Fehler: ' + e.message));
  page.on('console', m => {
    if (/Content Security Policy|Refused to/i.test(m.text())) problems.push('CSP: ' + m.text());
  });
  page.on('dialog', d => (page.answer ? page.answer(d) : d.accept()));
  await page.goto(server.url);
  await page.waitForFunction(() => typeof DB !== 'undefined' && DB.db);
  if (!github) await page.click('#ch-later');
  return { ctx, page, problems, close: () => ctx.close() };
}

export const sync = page =>
  page.evaluate(async () => {
    for (let i = 0; i < 100 && syncing; i++) await sleep(50);
    return syncNow();
  });
export const allBooks = page => page.evaluate(() => DB.all());
