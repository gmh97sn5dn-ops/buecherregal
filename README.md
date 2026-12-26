# Bücherregal

Web-App für die Familienbibliothek: Bücher per ISBN scannen, suchen, bewerten, verleihen. Dazu eine Kunstsammlung mit Fotos, Kaufpreis und Bewertungen.
App: https://gmh97sn5dn-ops.github.io/buecherregal/

Dieses Repository enthält nur die App. Die Bücher liegen auf den Geräten und in einem eigenen, **privaten** Repository, über das sich die Geräte abgleichen.

## Aufbau

Reines HTML, CSS und JavaScript ohne Bauschritt. Die Dateien in `js/` teilen sich einen Namensraum und werden in dieser Reihenfolge geladen:

| Datei | Inhalt |
|---|---|
| `basis.js` | Helfer, Einstellungen, Personen und Standorte |
| `genre.js` | Genre aus Katalogdaten ableiten |
| `daten.js` | Speicher im Browser, Änderungsprotokoll, Wunschliste |
| `katalog.js` | ISBN prüfen, Buchdaten und Cover suchen |
| `bibliothek.js` | Bücherliste, Suche, Filter |
| `auswahl.js` | Mehrere Bücher auswählen und auf einmal ändern |
| `buch.js` | Buch bearbeiten, Foto, gleiche Bücher zusammenführen |
| `scannen.js` | Kamera, Scan-Ergebnis, „Haben wir das schon?“ |
| `nummern.js` | Nummern schnell tippen, Reihe abhaken |
| `listen.js` | Lese ich, Wunschliste, Verliehen, Reihen, Lesejahr |
| `pflege.js` | Admin: Genres, fehlende Daten, Doppelte, ISBN-Suche |
| `austausch.js` | CSV, Backup, Familiendatei, Hinweise oben |
| `abgleich.js` | Abgleich über GitHub, Geräte per QR-Code freischalten |
| `kunst-daten.js` | Kunst: Speicher, Fotos, Abgleich, Export und Import |
| `kunst.js` | Kunst: Sammlung, Listen, Stück erfassen und bearbeiten |
| `app.js` | Einstellungen, Ereignisse, Start |

`js/zxing-0.21.3.min.js` ist die unveränderte Barcode-Bibliothek [ZXing](https://github.com/zxing-js/library) (MIT). `pl/` ist ein Auszug aus dem Katalog der polnischen Nationalbibliothek (CC0), gebaut von `werkzeug/katalog_pl.py` über „Actions“ → „Polnischen Katalog bauen“.

## Neue Version veröffentlichen

1. In `index.html` die Versionsnummer überall erhöhen: bei `app-version` und bei jedem `?v=`.
2. Tests laufen lassen: `node test/ablauf.mjs` (braucht Node, `npm i playwright` und Chrome).
3. Auf `main` hochladen. Die Geräte zeigen dann „Neue Version verfügbar“.
