# DayTracker

Eigene App für Tagesplanung, Gewohnheits-Tracker, To-dos, Notizen und Tagesfoto.
Reines HTML/CSS/JS ohne Build-Schritt, läuft über GitHub Pages.

## Aufbau
- `index.html`, `css/app.css`
- `js/main.js` – Start und Navigation (`#heute`, `#tracker`, `#todos`, `#notizen`, `#einstellungen`)
- `js/gate.js` – Einrichtung, Entsperren, Notfallschlüssel
- `js/crypto.js` – Verschlüsselung (AES-GCM 256, Hauptschlüssel mit Passwort und Notfallschlüssel verschlossen, PBKDF2-SHA256)
- `js/db.js`, `js/store.js` – Speicher in IndexedDB (Datenbank `daytracker`, localStorage nur mit Präfix `dt_`)
- `js/sync.js`, `js/drive.js` – Abgleich über Google Drive (versteckter App-Ordner), neueste Änderung pro Eintrag gewinnt
- `js/config.js` – Google-Client-ID (öffentlich, kein Geheimnis)

## Datenschutz
Alle Inhalte werden vor dem Speichern verschlüsselt. In diesem öffentlichen Repo liegen keine persönlichen Daten, Passwörter oder Schlüssel.

## Lokal testen
VS Code: Rechtsklick auf `index.html` → „Open with Live Server“.
