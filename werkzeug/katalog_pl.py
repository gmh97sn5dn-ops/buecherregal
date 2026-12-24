"""Baut aus dem freien Buchkatalog der polnischen Nationalbibliothek (CC0, data.bn.org.pl)
ein ISBN-Verzeichnis für die App: 4096 kleine Textdateien pl/<nr>.txt, nr = (ISBN ohne Prüfziffer) % 4096.
Zeile: ISBN, Titel, Reihe, Autoren, Verlag, Jahr, Seiten, Schlagworte (mit Tabulator getrennt).
Quellen: zuerst der Bestand der Nationalbibliothek (hat Vorrang), dann der gemeinsame Katalog der
polnischen Bibliotheken (nur polnische ISBN, füllt Lücken wie Buchklub-Ausgaben). Von ihm wird die
Gesamtdatei gelesen: Viele Buchklub-Ausgaben haben dort keine Materialart und fehlen deshalb in
bibs-ksiazka.marc. Alles, was laut Satzkopf kein Text ist (Filme, Hörbücher, Noten …), wird übersprungen.
Dazu Reihen-Listen zum Abhaken: pl/liste-<name>.txt, gleiche Zeilen, ISBN darf leer sein.
Aufruf: python3 katalog_pl.py pl"""
import collections, os, re, subprocess, sys

SOURCES = ['https://data.bn.org.pl/db/institutions/bibs-ksiazka.marc', 'https://data.bn.org.pl/db/networks/bibs-all.marc']
LISTS = {'disney-klub': re.compile(r'klub\w* książ\w* disney', re.I)}

SHARDS = 4096
WANT = {b'020', b'100', b'245', b'246', b'260', b'264', b'300', b'380', b'385', b'490', b'655', b'658', b'700', b'710', b'830'}
BORING = {'książki', 'publikacja bogato ilustrowana', 'broszura', 'dokumenty tekstowe'}

def norm_isbn(raw):
    m = re.match(r'[\s(]*([0-9][0-9Xx\- ]{8,16})', raw)
    s = re.sub(r'[^0-9X]', '', m.group(1).upper()) if m else ''
    if len(s) >= 13 and s[:3] in ('978', '979') and s[:13].isdigit():
        s = s[:13]
        return s if (sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(s))) % 10 == 0 else None
    s = s[:10]
    if re.fullmatch(r'\d{9}[\dX]', s) and sum((10 if c == 'X' else int(c)) * (10 - i) for i, c in enumerate(s)) % 11 == 0:
        b = '978' + s[:9]
        return b + str((10 - sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(b)) % 10) % 10)
    return None

def tidy(v):
    v = re.sub(r'[\x00-\x1f\x98\x9c]', ' ', v)
    v = re.sub(r'\s+', ' ', v).strip()
    return re.sub(r'\s*[/:;,=]\s*$', '', v).strip()

def nodot(v):
    return re.sub(r'(?<=\w{3})\.$', '', tidy(v))

def person(subs):
    a = tidy(subs.get('a', [''])[0]); b = tidy(subs.get('b', [''])[0])
    p = [x.strip() for x in a.split(',')]
    n = f'{p[1]} {p[0]}' if len(p) == 2 else a
    return re.sub(r'(?<=\w{3})\.$', '', (n + ' ' + b).strip())

def fields_of(rec):
    base = int(rec[12:17]); d = rec[24:base - 1]; out = {}
    for i in range(0, len(d) - 11, 12):
        tag = d[i:i + 3]
        if tag in WANT:
            ln, st = int(d[i + 3:i + 7]), int(d[i + 7:i + 12])
            subs = {}
            for s in rec[base + st:base + st + ln].rstrip(b'\x1e').split(b'\x1f')[1:]:
                if s: subs.setdefault(chr(s[0]), []).append(s[1:].decode('utf-8', 'replace'))
            out.setdefault(tag.decode(), []).append(subs)
    return out

def entry(f):
    isbns = []
    for x in f.get('020', []):
        for v in x.get('a', []):
            n = norm_isbn(v)
            if n and n not in isbns: isbns.append(n)
    if '245' not in f: return [], ''
    t = f['245'][0]
    first = lambda s, c: s.get(c, [''])[0]
    a, b, num, part = nodot(first(t, 'a')), nodot(first(t, 'b')), tidy(first(t, 'n')), nodot(first(t, 'p'))
    if len(a) > 60:   # sehr lange Titel: Kurzform aus dem Katalog nehmen
        for x in f.get('246', []):
            k = nodot(first(x, 'a'))
            if 5 < len(k) < len(a) and a.lower().startswith(k.lower()): a, b = k, ''; break
    if len(b) > 110: b = ''
    main = ' – '.join(x for x in (a, b) if x)
    series = ''
    if part: title, series = part, ', '.join(x for x in (a, num) if x)
    elif num: title = f'{main} – {num}'
    else: title = main
    if not series and f.get('490'):
        s = f['490'][0]; series = ', '.join(x for x in (nodot(first(s, 'a')), tidy(first(s, 'v'))) if x)
    title = re.sub(r'^klub książek disneya\W+(?=\w)', '', title, flags=re.I)
    if not title: return [], ''
    who = [person(x) for x in f.get('100', [])] + [person(x) for x in f.get('700', []) if re.search(r'autor|\baut\b', ' '.join(x.get('e', []) + x.get('4', [])), re.I)]
    who = list(dict.fromkeys(x for x in who if x))[:4]
    pub = (f.get('264') or f.get('260') or [{}])[0]
    year = re.search(r'\d{4}', ' '.join(pub.get('c', []))); pages = re.search(r'(\d+)(?:,?\s*\[[^\]]*\])*\s*s(?:\.|tr)', ' '.join(f.get('300', [{}])[0].get('a', [])))
    kw = []
    for tag in ('655', '380', '385', '658'):
        for x in f.get(tag, []):
            for v in x.get('a', []):
                v = nodot(v)
                if v and v.lower() not in BORING and v not in kw: kw.append(v)
    row = [title[:240], series[:120], ', '.join(who)[:160], nodot(first(pub, 'b'))[:80], year.group(0) if year else '', pages.group(1) if pages else '', '|'.join(kw[:7])]
    return isbns, '\t'.join(row)

def records(url):
    p = subprocess.Popen(['curl', '-fsSL', '--retry', '3', url], stdout=subprocess.PIPE); buf = b''
    while True:
        chunk = p.stdout.read(1 << 22)
        if not chunk: break
        *recs, buf = (buf + chunk).split(b'\x1d')
        for r in recs: yield r.lstrip(b'\r\n')
    if p.wait(): sys.exit('Download abgebrochen: ' + url)

def where(f):   # Reihe, Verlag und Titel, für die Listen
    return ' | '.join(tidy(v) for tag, codes in (('245', 'a'), ('490', 'a'), ('830', 'a'), ('710', 'a'), ('260', 'b'), ('264', 'b')) for x in f.get(tag, []) for c in codes for v in x.get(c, []))

def main(outdir):
    best = {}; lists = {k: {} for k in LISTS}; clubs = collections.Counter(); info = []
    for src, url in enumerate(SOURCES):
        n = bad = 0; new = {}
        for r in records(url):
            n += 1
            if src and r[6:7] != b'a': continue   # Satzart: a = Text
            club = b'Klub' in r or b'klub' in r or b'KLUB' in r
            if src and not club and b'\x1fa83' not in r and b'\x1fa978' not in r and b'\x1fa979' not in r: continue
            try: f = fields_of(r); isbns, row = entry(f)
            except Exception: bad += 1; continue
            if not row: continue
            if club:
                w = where(f)
                for k in set(re.findall(r'Klub[^|/;:]{3,40}', w)): clubs[k.strip(' .,')] += 1
                for k, rx in LISTS.items():
                    if rx.search(w):
                        c = row.split('\t')
                        for i in isbns or ['']:
                            key = i or (c[0].lower(), c[4])
                            if key not in lists[k] or (len(row) > len(lists[k][key][1]) and not src): lists[k][key] = (i, row)
            for i in isbns:
                if src and (i in best or not i.startswith(('97883', '97983'))): continue
                if i not in new or len(row) > len(new[i]): new[i] = row
        best.update(new)
        info.append(f'{url}: Datensätze {n}, unlesbar {bad}, neue ISBN {len(new)}')
        print(info[-1], flush=True)
        if n < 500000 or bad > n * 0.02: sys.exit('Ergebnis unplausibel, wird nicht übernommen')
    os.makedirs(outdir, exist_ok=True)
    shards = [[] for _ in range(SHARDS)]
    for i in sorted(best): shards[int(i[:12]) % SHARDS].append(i + '\t' + best[i])
    size = 0
    def write(name, rows):
        s = '\n'.join(rows) + '\n'
        with open(os.path.join(outdir, name), 'w', encoding='utf-8') as fh: fh.write(s)
        return len(s.encode())
    for k, rows in enumerate(shards): size += write(f'{k}.txt', rows)
    for k, d in lists.items():
        write(f'liste-{k}.txt', [i + '\t' + row for i, row in sorted(((i, best.get(i, row)) for i, row in d.values()), key=lambda x: (x[1].lower(), x[0]))]); info.append(f'Liste {k}: {len(d)}')
    info.append(f'ISBN {len(best)}, davon polnisch {sum(i.startswith("97883") for i in best)}, MB {size / 1e6:.1f}')
    info.append('Klubs: ' + '; '.join(f'{k} {v}' for k, v in clubs.most_common(60)))
    print('\n'.join(info)); write('info.txt', info)
    if size > 600e6: sys.exit('Zu groß für die Webseite')

if __name__ == '__main__': main(sys.argv[1])
