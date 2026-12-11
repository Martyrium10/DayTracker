// Verschlüsselung: zufälliger Hauptschlüssel (AES-GCM 256), doppelt verschlossen
// mit Passwort und Notfallschlüssel (PBKDF2-SHA256 → AES-GCM-Wrap).

const enc = new TextEncoder();
const dec = new TextDecoder();
const PBKDF2_ITER = 600000;
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ohne I, O, 0, 1 (Verwechslung)

export const b64 = {
  to(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  from(str) {
    const s = atob(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  },
};

const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

export function randomId() {
  return Array.from(rand(12), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Notfallschlüssel: 24 Zeichen (120 Bit), in 6er-Gruppen angezeigt. */
export function newRecoveryKey() {
  const bytes = rand(24);
  return Array.from(bytes, (b) => B32[b % 32]).join('');
}

export function formatRecoveryKey(k) {
  return k.match(/.{1,6}/g).join('-');
}

export function normalizeRecoveryKey(input) {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function deriveKek(secret, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

async function wrapWith(master, secret) {
  const salt = rand(16);
  const iv = rand(12);
  const kek = await deriveKek(secret, salt, PBKDF2_ITER);
  const wrapped = await crypto.subtle.wrapKey('raw', master, kek, { name: 'AES-GCM', iv });
  return { salt: b64.to(salt), iv: b64.to(iv), iter: PBKDF2_ITER, wrapped: b64.to(wrapped) };
}

/** Öffnet einen Schloss-Eintrag. extractable=true nur, wenn neu verschlossen werden muss. */
async function unwrapWith(slot, secret, extractable) {
  const kek = await deriveKek(secret, b64.from(slot.salt), slot.iter);
  return crypto.subtle.unwrapKey(
    'raw',
    b64.from(slot.wrapped),
    kek,
    { name: 'AES-GCM', iv: b64.from(slot.iv) },
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt']
  );
}

/** Neue Einrichtung: Hauptschlüssel + Schlüsseldatei + Notfallschlüssel. */
export async function createKeyfile(password) {
  const master = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const recoveryKey = newRecoveryKey();
  const keyfile = {
    v: 1,
    keyId: randomId(),
    updatedAt: Date.now(),
    pw: await wrapWith(master, password),
    rk: await wrapWith(master, recoveryKey),
  };
  return { keyfile, recoveryKey };
}

/** Entsperren mit Passwort oder Notfallschlüssel → nicht auslesbarer Geräteschlüssel. Wirft bei falschem Geheimnis. */
export async function unlock(keyfile, secret, { recovery = false, extractable = false } = {}) {
  const slot = recovery ? keyfile.rk : keyfile.pw;
  const s = recovery ? normalizeRecoveryKey(secret) : secret;
  return unwrapWith(slot, s, extractable);
}

/** Neues Passwort setzen; alt = aktuelles Passwort oder Notfallschlüssel. */
export async function changePassword(keyfile, oldSecret, newPassword, { recovery = false } = {}) {
  const master = await unlock(keyfile, oldSecret, { recovery, extractable: true });
  return { ...keyfile, updatedAt: Date.now(), pw: await wrapWith(master, newPassword) };
}

export async function encryptJSON(key, obj) {
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: b64.to(iv), ct: b64.to(ct) };
}

export async function decryptJSON(key, box) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.from(box.iv) }, key, b64.from(box.ct));
  return JSON.parse(dec.decode(pt));
}

/** Binärdaten (Fotos): Ergebnis = 12 Byte IV + Geheimtext (AES-GCM). */
export async function encryptBytes(key, data) {
  const iv = rand(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

export async function decryptBytes(key, buf) {
  const u = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, key, u.subarray(12));
}
