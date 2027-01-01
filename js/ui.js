// Kleine DOM-Hilfen. Texte immer über textContent, nie als HTML.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function mount(el) {
  const app = document.getElementById('app');
  app.replaceChildren(el);
  return el;
}

/** Meldungszeile unter einem Formular. */
export function msgLine() {
  const el = h('div', { class: 'msg', role: 'status' });
  el.show = (text, kind = '') => {
    el.textContent = text;
    el.className = 'msg ' + kind;
  };
  return el;
}

/** Knopf während einer Aktion sperren und Fehler anzeigen. */
export async function busy(btn, msg, fn) {
  btn.disabled = true;
  msg?.show('');
  try {
    return await fn();
  } catch (e) {
    msg?.show(e.message || String(e), 'error');
  } finally {
    btn.disabled = false;
  }
}

export const MIN_PW = 8;

export function checkNewPassword(pw, pw2) {
  if (pw.length < MIN_PW) throw new Error(`Das Passwort braucht mindestens ${MIN_PW} Zeichen.`);
  if (pw !== pw2) throw new Error('Die beiden Passwörter stimmen nicht überein.');
}

export function formatTime(ts) {
  if (!ts) return 'noch nie';
  return new Date(ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

/** Kurz für die Kopfzeile: heute die Uhrzeit, sonst der Tag. */
export function shortTime(ts) {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}

// Linien-Symbole für Reiter und Kacheln (feste Texte, keine Nutzerdaten)
const ICONS = {
  heute: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  kalender: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  tracker: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M15.5 17l1.6 1.6 3-3.4M5.5 7l1.6 1.6 3-3.4"/>',
  fotos: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.5-2h5L16 6.5h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.6"/>',
  todos: '<path d="M4 6.5l1.6 1.6L8.6 5M4 12.5l1.6 1.6 3-3.1M4 18.5l1.6 1.6 3-3.1M11.5 7h8.5M11.5 13h8.5M11.5 19h8.5"/>',
  notizen: '<path d="M6 3.5h9l4 4v13H6z"/><path d="M15 3.5v4h4M9 12h7M9 15.5h7M9 19h4"/>',
  packliste: '<rect x="4" y="7.5" width="16" height="12.5" rx="2.5"/><path d="M9 7.5V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2.5M8.5 7.5V20M15.5 7.5V20"/>',
  mini: '<circle cx="7" cy="7" r="3.5"/><circle cx="7" cy="17" r="3.5"/><path d="M5.6 7l1.1 1.1L8.6 6M14 7h6.5M14 17h6.5"/>',
  mehr: '<path stroke-width="3.4" d="M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01"/>',
  einstellungen: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8l1.6 2.3 2.7-.7.7 2.7 2.7.7-.7 2.7 2.3 1.5-2.3 1.6.7 2.7-2.7.7-.7 2.7-2.7-.7L12 21.2l-1.6-2.3-2.7.7-.7-2.7-2.7-.7.7-2.7L2.8 12l2.3-1.6-.7-2.7 2.7-.7.7-2.7 2.7.7z"/>',
};
export function svgIcon(id) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ticon');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[id] || '';
  return s;
}
