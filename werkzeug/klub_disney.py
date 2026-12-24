"""Ergänzt pl/ um die Bücher des Disney-Buchklubs, die im großen Bücher-Download fehlen.
Viele davon haben im gemeinsamen Katalog der polnischen Bibliotheken keine Materialart. Die offene
Schnittstelle (data.bn.org.pl, CC0) findet sie trotzdem. Abgefragt werden nur der Klub und sein Verlag Egmont,
denn manche Klubbücher stehen nur unter dem Verlag. Dessen übrige Bücher kommen in den Katalog zum Scannen.
Vorhandene Einträge bleiben unverändert.
Aufruf: python3 klub_disney.py pl   (nach katalog_pl.py)"""
import os, re, sys, time, urllib.parse, urllib.request
from katalog_pl import LISTS, SHARDS, entry, fields_of, where

NAMES = ['Klub Książek Disneya', 'Klub Książki Disneya', 'Egmont']
PAGE = 100

def fetch(name):
    since = 0
    for _ in range(400):
        q = urllib.parse.urlencode({'publisher': name, 'limit': PAGE, 'sinceId': since})
        with urllib.request.urlopen('https://data.bn.org.pl/api/networks/bibs.marc?' + q, timeout=60) as r:
            recs = [x.lstrip(b'\r\n') for x in r.read().split(b'\x1d') if x.strip()]
        yield from recs
        ids = [int(m.group(1)[-12:]) for x in recs for m in [re.search(rb'\x1eb(\d+)\x1e', x)] if m]
        print(f'{name}: {len(recs)} Datensätze ab {since}', flush=True)
        if len(recs) < PAGE or not ids or max(ids) <= since: return
        since = max(ids); time.sleep(1)

def read(path):
    with open(path, encoding='utf-8') as fh: return [l for l in fh.read().split('\n') if l]

def write(path, rows):
    with open(path, 'w', encoding='utf-8') as fh: fh.write('\n'.join(rows) + '\n')

def plain(t):
    return re.sub(r'\W+', ' ', t.lower()).strip()

def main(outdir):
    path = os.path.join(outdir, 'liste-disney-klub.txt')
    old = read(path); found = {}; bare = {}; every = {}
    for name in NAMES:
        for r in fetch(name):
            if r[6:7] != b'a': continue   # Satzart: a = Text, keine Filme oder Tonträger
            f = fields_of(r)
            isbns, row = entry(f)
            if not row: continue
            row = re.sub(r'^klub książ\w* disneya\W+(?=\w)', '', row, flags=re.I)
            title, rest = row.split('\t', 1); row = title.split(' ; ')[0] + '\t' + rest
            for i in isbns:
                if i.startswith('97883') and len(row) > len(every.get(i, '')): every[i] = row
            if not LISTS['disney-klub'].search(where(f)): continue
            for i in isbns:
                if len(row) > len(found.get(i, '')): found[i] = row
            c = row.split('\t')
            if not isbns: bare.setdefault((plain(c[0]), c[4]), row)
    if not found: sys.exit('Keine Klubbücher gefunden, Liste bleibt unverändert')
    have = {l.split('\t')[0] for l in old} - {''}
    add = {i: row for i, row in found.items() if i not in have}
    # Einträge ohne ISBN nur, wenn der Titel sonst gar nicht vorkommt
    titles = {plain(l.split('\t')[1]) for l in old} | {plain(r.split('\t')[0]) for r in add.values()}
    extra = {}
    for (t, _), row in bare.items():
        if t not in titles: extra.setdefault(t, row)
    rows = old + [i + '\t' + r for i, r in add.items()] + ['\t' + r for r in extra.values()]
    write(path, sorted(rows, key=lambda l: (l.split('\t')[1].lower(), l)))
    shards = 0
    for i, row in {**every, **found}.items():   # auch der normale Scan soll sie finden
        p = os.path.join(outdir, f'{int(i[:12]) % SHARDS}.txt'); lines = read(p)
        if not any(l.startswith(i + '\t') for l in lines): write(p, sorted(lines + [i + '\t' + row])); shards += 1
    print(f'Liste: {len(old)} → {len(rows)}, davon ohne ISBN neu {len(extra)}; {shards} ISBN im Katalog ergänzt')

if __name__ == '__main__': main(sys.argv[1])
