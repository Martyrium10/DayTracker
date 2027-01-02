# Tagwerk

Arbeitsname und Repo: DayTracker.

Eigene App für Tagesplanung, Gewohnheits-Tracker, To-dos, Notizen und Tagesfoto.
Reines HTML/CSS/JS ohne Build-Schritt, läuft über GitHub Pages.

## Aufbau
- `index.html`, `css/app.css`
- `js/main.js` – Start und Navigation (`#heute`, `#kalender`, `#tracker`, `#todos`, `#notizen`, `#mehr`, `#packliste`, `#einstellungen`), Hell/Dunkel-Schalter oben
- `js/gate.js` – Einrichtung, Entsperren, Notfallschlüssel
- `js/crypto.js` – Verschlüsselung (AES-GCM 256, Hauptschlüssel mit Passwort und Notfallschlüssel verschlossen, PBKDF2-SHA256)
- `js/db.js`, `js/store.js` – Speicher in IndexedDB (Datenbank `daytracker`, localStorage nur mit Präfix `dt_`)
- `js/sync.js`, `js/drive.js` – Abgleich über Google Drive (versteckter App-Ordner), neueste Änderung pro Eintrag gewinnt
- `js/koppeln.js`, `google-skript/Code.gs` – dauerhafte Google-Anmeldung im Browser über ein eigenes Google-Skript (Secret nur in dessen Skripteigenschaften)
- `js/tracker.js` – Tracker: Tagesseite und Monatsseite (Bereich `tag`, ein Eintrag pro Datum)
- `js/todos.js` – To-dos: Listen, Aktiv/Irgendwann, Priorität, Fälligkeit, Erinnerung (Hinweis oben in der App), Wiederholung, Teilschritte (Bereiche `todo`, `todoliste`, `todometa`)
- `js/listen.js` – Einstellungen zu den To-do-Listen: Einteilung an/aus, bis zu zwei eigene Listen neben Einkauf (Bereich `todometa`, ID `listen`)
- `js/heute.js` – Heute-Seite (Ziele, Zeitplan, To-dos für heute, Gewohnheiten, Momentstimmung, Morgenabfrage) und Abendroutine (`#heute/abend/1|2`); der Tag wechselt um 5 Uhr
- `js/heuteordnung.js` – Anordnung der Karten auf Heute (Einstellungen → Heute): Reihenfolge, Spalte und Ausblenden, für Handy und PC getrennt
- `js/plan.js` – gemeinsame Bausteine: Bereich `plan` (pro Datum Ziele, Zeitblöcke, Abschluss), Zeitleiste, To-do-Auswahl, Beispieldaten
- `js/mehr.js` – Reiter „Mehr“: Kacheln für seltener gebrauchte Seiten (Kalender, Packliste)
- `js/packliste.js`, `js/packvorlage.js` – Packliste pro Reise und Startvorlage
- `js/kalender.js`, `js/gcal.js` – Kalender, nur lesen (Wochenansicht): im Browser Google-Kalender, in der Handy-App der Kalender des Handys (`@capacitor/calendar`); Termine werden nie gespeichert oder abgeglichen, aber alle 5 Minuten neu geholt (`js/autosync.js`)
- `js/notizen.js` – Notizen: Text mit Stichpunkten (`• `) und Abhakpunkten (`☐ `/`☑ `), Tags, Anheften, Archiv, Suche (Bereich `notiz`, ein Eintrag pro Notiz)
- `js/theme.js` – Hell/Dunkel für die ganze App (Tracker: Kästchenpapier / schwarzes Notizbuch)
- `js/notify.js` – Handy-App: Benachrichtigungen für To-do-Erinnerungen und Abendroutine (lokal geplant, `@capacitor/local-notifications`)
- `js/native.js` – Brücke zur Android-App (Capacitor); im Browser ohne Wirkung
- `js/config.js` – Google-Client-ID (öffentlich, kein Geheimnis), Gewohnheiten, Höchstpunktzahl und Startlisten der To-dos
- `fonts/` – Handschrift „Caveat“ (SIL Open Font License, siehe `fonts/OFL-Caveat.txt`)

## Gewohnheiten ändern
In `js/config.js` die Liste `HABITS` bearbeiten (Anleitung steht dort). Höchstpunktzahl = Anzahl − 2.

## Datenschutz
Alle Inhalte werden vor dem Speichern verschlüsselt. In diesem öffentlichen Repo liegen keine persönlichen Daten, Passwörter oder Schlüssel.

## Lokal testen
VS Code: Rechtsklick auf `index.html` → „Open with Live Server“.

## Android-App (Pixel)
Die gleiche Web-App, eingepackt mit [Capacitor](https://capacitorjs.com) (Ordner `android/`).
Braucht Node.js (ab 24) und Android Studio.
- Nach jedem Holen eines neuen Stands: im Repo-Ordner `npm ci` (installiert genau die Versionen aus `package-lock.json`, ändert nichts)
- Nach jeder Änderung: `npm run app` (kopiert die Web-App nach `www/`, überträgt sie nach `android/` und öffnet Android Studio) → dort ▶ „Run“ mit angeschlossenem Pixel
- `npm run sync` = nur übertragen, ohne Android Studio zu öffnen
- Google-Login in der App: nativer Baustein `@capgo/capacitor-social-login` (Google sperrt die Anmeldung in WebViews). Im Google-Cloud-Projekt muss ein Android-Client mit Paketname `io.github.martyrium10.daytracker` und dem SHA-1 des Signierschlüssels existieren; im Code steht nur die Web-Client-ID.
