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
