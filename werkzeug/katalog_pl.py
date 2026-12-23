"""Baut aus dem freien Buchkatalog der polnischen Nationalbibliothek (CC0, data.bn.org.pl)
ein ISBN-Verzeichnis für die App: 4096 kleine Textdateien pl/<nr>.txt, nr = (ISBN ohne Prüfziffer) % 4096.
Zeile: ISBN, Titel, Reihe, Autoren, Verlag, Jahr, Seiten, Schlagworte (mit Tabulator getrennt).
Aufruf: curl … bibs-ksiazka.marc | python3 katalog_pl.py pl"""
import os, re, sys

SHARDS = 4096
WANT = {b'020', b'100', b'245', b'246', b'260', b'264', b'300', b'380', b'385', b'490', b'655', b'658', b'700'}
BORING = {'książki', 'proza', 'publikacja bogato ilustrowana', 'broszura', 'dokumenty tekstowe'}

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
    if not isbns or '245' not in f: return [], ''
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

def main(outdir):
    best = {}; n = bad = 0; buf = b''; inp = sys.stdin.buffer
    while True:
        chunk = inp.read(1 << 22)
        if not chunk: break
        *recs, buf = (buf + chunk).split(b'\x1d')
        for r in recs:
            r = r.lstrip(b'\r\n')
            n += 1
            try: isbns, row = entry(fields_of(r))
            except Exception: bad += 1; continue
            for i in isbns:
                old = best.get(i)
                if old is None or len(row) > len(old): best[i] = row
        if n % 200 < len(recs) and n // 200000 != (n - len(recs)) // 200000: print(n, len(best), file=sys.stderr, flush=True)
    os.makedirs(outdir, exist_ok=True)
    shards = [[] for _ in range(SHARDS)]
    for i in sorted(best): shards[int(i[:12]) % SHARDS].append(i + '\t' + best[i])
    size = 0
    for k, rows in enumerate(shards):
        s = '\n'.join(rows) + '\n'; size += len(s.encode())
        with open(os.path.join(outdir, f'{k}.txt'), 'w', encoding='utf-8') as fh: fh.write(s)
    info = f'Datensätze {n}, unlesbar {bad}, ISBN {len(best)}, davon polnisch {sum(i.startswith("97883") for i in best)}, MB {size / 1e6:.1f}'
    print(info); open(os.path.join(outdir, 'info.txt'), 'w').write(info + '\n')
    if len(best) < 300000 or bad > n * 0.02: sys.exit('Ergebnis unplausibel, wird nicht übernommen')

if __name__ == '__main__': main(sys.argv[1])
