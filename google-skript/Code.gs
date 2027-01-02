// Tagwerk: dauerhafte Google-Anmeldung für Browser (Google Apps Script, läuft im eigenen Google-Konto).
// Ein Browser bekommt von Google nur Zugänge für eine Stunde. Dieses Skript bewahrt die dauerhafte Freigabe auf
// und gibt gekoppelten Geräten damit neue Stunden-Zugänge. Das Client-Secret steht NUR in den
// Skripteigenschaften (CLIENT_SECRET), nie hier: Diese Datei liegt in einem öffentlichen Repo.
// Anfragen (POST, JSON): { aktion: 'koppeln', code, zurueck } · { aktion: 'zugang', schluessel } · { aktion: 'trennen', schluessel }

const CLIENT_ID = '430278202598-4tpl8gjm70tdl785oeo43kbsei92jn76.apps.googleusercontent.com';
const DRIVE = 'https://www.googleapis.com/auth/drive.appdata';
const KALENDER = 'https://www.googleapis.com/auth/calendar.readonly';

function doPost(e) {
  let antwort;
  try {
    const frage = JSON.parse(e.postData.contents);
    if (frage.aktion === 'koppeln') antwort = koppeln(frage);
    else if (frage.aktion === 'zugang') antwort = zugang(frage);
    else if (frage.aktion === 'trennen') antwort = trennen(frage);
    else antwort = { fehler: 'unbekannte-aktion' };
  } catch (problem) {
    console.error(problem);
    antwort = { fehler: 'skript-fehler', grund: 'Das Google-Skript konnte die Anfrage nicht bearbeiten' };
  }
  return ContentService.createTextOutput(JSON.stringify(antwort)).setMimeType(ContentService.MimeType.JSON);
}

/** Einmal im Editor ausführen: erteilt dem Skript seine Rechte und prüft das Secret. */
function einrichten() {
  if (!eigenschaften().getProperty('CLIENT_SECRET')) throw new Error('Skripteigenschaft CLIENT_SECRET fehlt.');
  if (!besitzer()) throw new Error('Google-Konto nicht erkannt.');
  const r = google({ grant_type: 'refresh_token', refresh_token: 'test' });
  // Ein richtiges Secret erkennt man daran, dass Google erst den Test-Wert ablehnt.
  if (r.error !== 'invalid_grant') throw new Error('Secret oder Client-ID stimmt nicht: ' + r.error);
  console.log('Alles bereit. Jetzt „Bereitstellen“.');
}

function koppeln(frage) {
  const r = google({ grant_type: 'authorization_code', code: String(frage.code), redirect_uri: String(frage.zurueck) });
  if (!r.access_token) return { fehler: 'abgelehnt', grund: r.error_description || r.error };
  const rechte = String(r.scope || '').split(' ');
  if (rechte.indexOf(DRIVE) < 0) return { fehler: 'kein-drive', grund: 'Der Zugriff auf den App-Ordner wurde nicht erlaubt' };
  const konto = kontoVon(r.access_token);
  // Die Adresse des Skripts ist öffentlich: nur das eigene Konto darf koppeln.
  if (!konto || konto.toLowerCase() !== besitzer().toLowerCase()) return { fehler: 'falsches-konto' };
  if (!r.refresh_token) return { fehler: 'keine-freigabe', grund: 'Google hat keine dauerhafte Freigabe erteilt' };
  const schluessel = Utilities.getUuid() + Utilities.getUuid();
  const kalender = rechte.indexOf(KALENDER) >= 0;
  eigenschaften().setProperty(ablage(schluessel), JSON.stringify({ freigabe: r.refresh_token, kalender: kalender }));
  return { token: r.access_token, sekunden: r.expires_in, kalender: kalender, konto: konto, schluessel: schluessel };
}

function zugang(frage) {
  const name = ablage(String(frage.schluessel));
  const text = eigenschaften().getProperty(name);
  if (!text) return { fehler: 'neu-koppeln' };
  const geraet = JSON.parse(text);
  const r = google({ grant_type: 'refresh_token', refresh_token: geraet.freigabe });
  if (r.access_token) return { token: r.access_token, sekunden: r.expires_in, kalender: geraet.kalender };
  if (r.error === 'invalid_grant') { // Freigabe abgelaufen oder im Google-Konto entzogen
    eigenschaften().deleteProperty(name);
    return { fehler: 'neu-koppeln' };
  }
  return { fehler: 'abgelehnt', grund: r.error_description || r.error };
}

function trennen(frage) {
  eigenschaften().deleteProperty(ablage(String(frage.schluessel)));
  return { ok: true };
}

// ---- Hilfen ----
function eigenschaften() {
  return PropertiesService.getScriptProperties();
}

function besitzer() {
  return Session.getEffectiveUser().getEmail();
}

/** Der Geräteschlüssel selbst wird nicht gespeichert, nur sein Fingerabdruck. */
function ablage(schluessel) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, schluessel);
  return 'geraet_' + Utilities.base64EncodeWebSafe(bytes);
}

function google(felder) {
  felder.client_id = CLIENT_ID;
  felder.client_secret = eigenschaften().getProperty('CLIENT_SECRET');
  const antwort = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', payload: felder, muteHttpExceptions: true });
  return JSON.parse(antwort.getContentText());
}

function kontoVon(token) {
  const antwort = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
    headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true,
  });
  const daten = JSON.parse(antwort.getContentText());
  return (daten.user && daten.user.emailAddress) || '';
}
