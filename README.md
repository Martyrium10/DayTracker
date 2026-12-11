# DayTracker

Eigene App für Tagesplanung, Gewohnheits-Tracker, To-dos, Notizen und Tagesfoto.
Reines HTML/CSS/JS ohne Build-Schritt, läuft über GitHub Pages.

## Aufbau
- `index.html`, `css/app.css`
- `js/main.js` – Start und Navigation (`#heute`, `#kalender`, `#tracker`, `#todos`, `#notizen`, `#einstellungen`), Hell/Dunkel-Schalter oben
- `js/gate.js` – Einrichtung, Entsperren, Notfallschlüssel
- `js/crypto.js` – Verschlüsselung (AES-GCM 256, Hauptschlüssel mit Passwort und Notfallschlüssel verschlossen, PBKDF2-SHA256)
- `js/db.js`, `js/store.js` – Speicher in IndexedDB (Datenbank `daytracker`, localStorage nur mit Präfix `dt_`)
- `js/sync.js`, `js/drive.js` – Abgleich über Google Drive (versteckter App-Ordner), neueste Änderung pro Eintrag gewinnt
- `js/tracker.js` – Tracker: Tagesseite und Monatsseite (Bereich `tag`, ein Eintrag pro Datum)
- `js/todos.js` – To-dos: Listen, Aktiv/Irgendwann, Priorität, Fälligkeit, Erinnerung (Hinweis oben in der App), Wiederholung, Teilschritte (Bereiche `todo`, `todoliste`, `todometa`)
- `js/heute.js` – Heute-Seite (Ziele, Zeitplan, To-dos für heute, Gewohnheiten, Momentstimmung, Morgenabfrage) und Abendroutine (`#heute/abend/1|2`); der Tag wechselt um 4 Uhr
- `js/plan.js` – gemeinsame Bausteine: Bereich `plan` (pro Datum Ziele, Zeitblöcke, Abschluss), Zeitleiste, To-do-Auswahl, Beispieldaten
- `js/kalender.js`, `js/gcal.js` – Google-Kalender, nur lesen (Wochenansicht); Termine werden nie gespeichert oder abgeglichen
- `js/notizen.js` – Notizen: Text mit Stichpunkten (`• `) und Abhakpunkten (`☐ `/`☑ `), Tags, Anheften, Archiv, Suche (Bereich `notiz`, ein Eintrag pro Notiz)
- `js/theme.js` – Hell/Dunkel für die ganze App (Tracker: Kästchenpapier / schwarzes Notizbuch)
- `js/config.js` – Google-Client-ID (öffentlich, kein Geheimnis), Gewohnheiten, Höchstpunktzahl und Startlisten der To-dos
- `fonts/` – Handschrift „Caveat“ (SIL Open Font License, siehe `fonts/OFL-Caveat.txt`)

## Gewohnheiten ändern
In `js/config.js` die Liste `HABITS` bearbeiten (Anleitung steht dort). Höchstpunktzahl = Anzahl − 2.

## Datenschutz
Alle Inhalte werden vor dem Speichern verschlüsselt. In diesem öffentlichen Repo liegen keine persönlichen Daten, Passwörter oder Schlüssel.

## Lokal testen
VS Code: Rechtsklick auf `index.html` → „Open with Live Server“.
