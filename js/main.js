// Start der App: entsperren, dann Navigation über #hash.

import { h, mount } from './ui.js';
import { meta } from './db.js';
import { keyring } from './store.js';
import { showGate } from './gate.js';
import { views } from './views.js';
import { reminderBar } from './todos.js';
import { eveningBar } from './heute.js';
import { applyTheme } from './theme.js';
import { applySymbol, syncAppSymbol } from './symbol.js';
import * as sync from './sync.js';
import * as drive from './drive.js';
import { initNotify, listenTaps } from './notify.js';
import { initWidget, listenOpen } from './widget.js';
import { demoOn, setDemoOn } from './demo.js';

const TABS = [
  ['heute', 'Heute'],
  ['kalender', 'Kalender'],
  ['tracker', 'Tracker'],
  ['fotos', 'SeiEcht'],
  ['todos', 'To-dos'],
  ['notizen', 'Notizen'],
  ['einstellungen', 'Einstellungen'],
];

// Linien-Symbole für die Handy-Leiste (feste Texte, keine Nutzerdaten)
const ICONS = {
  heute: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  kalender: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  tracker: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M15.5 17l1.6 1.6 3-3.4M5.5 7l1.6 1.6 3-3.4"/>',
  fotos: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.5-2h5L16 6.5h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.6"/>',
  todos: '<path d="M4 6.5l1.6 1.6L8.6 5M4 12.5l1.6 1.6 3-3.1M4 18.5l1.6 1.6 3-3.1M11.5 7h8.5M11.5 13h8.5M11.5 19h8.5"/>',
  notizen: '<path d="M6 3.5h9l4 4v13H6z"/><path d="M15 3.5v4h4M9 12h7M9 15.5h7M9 19h4"/>',
  einstellungen: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8l1.6 2.3 2.7-.7.7 2.7 2.7.7-.7 2.7 2.3 1.5-2.3 1.6.7 2.7-2.7.7-.7 2.7-2.7-.7L12 21.2l-1.6-2.3-2.7.7-.7-2.7-2.7-.7.7-2.7L2.8 12l2.3-1.6-.7-2.7 2.7-.7.7-2.7 2.7.7z"/>',
};
function icon(id) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'ticon');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[id] || '';
  return s;
}

let started = false;

async function boot() {
  applyTheme();
  applySymbol();
  syncAppSymbol();
  listenTaps();
  listenOpen();
  if (!crypto.subtle) {
    mount(h('p', { class: 'loading' }, 'Dieser Browser unterstützt keine Verschlüsselung (nur über https nutzbar).'));
    return;
  }
  const kf = await meta.get('keyfile');
  const key = kf && (await keyring.load());
  if (key) startApp();
  else showGate(startApp);
}

function startApp() {
  if (!started) {
    started = true;
    sync.initSync();
    initNotify();
    initWidget();
    window.addEventListener('hashchange', render);
  }
  render();
}

function lock() {
  location.hash = '';
  showGate(startApp);
}

function syncPill() {
  const pill = h('button', { class: 'sync-pill', id: 'sync-pill', title: 'Abgleich' });
  const update = (st) => {
    pill.className = 'sync-pill ' + st.status;
    pill.textContent = { ok: 'Abgeglichen', busy: 'Abgleich …', error: 'Abgleich-Fehler', auth: 'Anmelden', off: 'Nur lokal' }[st.status] || '';
    pill.title = st.message || '';
  };
  update(sync.syncState());
  const unsub = sync.onSyncState((st) => (pill.isConnected ? update(st) : unsub()));
  pill.onclick = async () => {
    const st = sync.syncState();
    if (st.status === 'auth') {
      try {
        if (!(await drive.trySilent())) await drive.signIn();
        await sync.syncNow();
      } catch {
        /* Status zeigt den Fehler */
      }
    } else if (st.status === 'off') location.hash = '#einstellungen';
    else sync.syncNow({ quiet: true });
  };
  return pill;
}

/** Hinweis auf allen Seiten, solange Beispieldaten an sind (Schalter in den Einstellungen). */
function demoBar() {
  if (!demoOn()) return null;
  return h('div', { class: 'banner demo demo-bar', id: 'demo-banner' },
    h('span', {}, 'Beispieldaten an: nur zum Anschauen und Ausprobieren. Nichts davon wird gespeichert oder abgeglichen, deine echten Daten bleiben unberührt.'),
    h('button', { class: 'btn small', type: 'button', id: 'demo-off', onclick: () => {
      setDemoOn(false);
      render();
    } }, 'Ausschalten'));
}

function render() {
  if (!keyring.key) return;
  const [current = 'heute', ...args] = location.hash.slice(1).split('/');
  const name = views[current] ? current : 'heute';
  const nav = h('nav', { class: 'tabs' },
    TABS.map(([id, label]) =>
      h('a', { href: `#${id}`, class: id === name ? 'active' : '', 'aria-label': label },
        id === 'einstellungen' ? [h('span', { class: 'gear', 'aria-hidden': 'true' }, '⚙'), h('span', { class: 'tab-label' }, label)]
          : [icon(id), h('span', { class: 'tab-label' }, label)])
    ));
  // Handy: Einstellungen als Zahnrad oben rechts in der Kopfzeile
  const gearTop = h('a', { href: '#einstellungen', class: 'gear-top' + (name === 'einstellungen' ? ' active' : ''), 'aria-label': 'Einstellungen', id: 'gear-top' }, icon('einstellungen'));
  mount(
    h('div', {},
      h('header', { class: 'top' }, h('h1', {}, 'Tag', h('span', {}, 'werk')), nav, syncPill(), gearTop),
      reminderBar(),
      eveningBar(),
      demoBar(),
      h('main', { class: ['tracker', 'heute', 'kalender', 'notizen', 'fotos'].includes(name) ? 'wide' : '' }, views[name]({ onLock: lock, args }))
    )
  );
}

boot();
