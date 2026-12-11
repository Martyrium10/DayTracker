// Start der App: entsperren, dann Navigation über #hash.

import { h, mount } from './ui.js';
import { meta } from './db.js';
import { keyring } from './store.js';
import { showGate } from './gate.js';
import { views } from './views.js';
import { reminderBar } from './todos.js';
import { eveningBar } from './heute.js';
import { applyTheme, themeToggle } from './theme.js';
import * as sync from './sync.js';
import * as drive from './drive.js';
import { initNotify, listenTaps } from './notify.js';

const TABS = [
  ['heute', 'Heute'],
  ['kalender', 'Kalender'],
  ['tracker', 'Tracker'],
  ['fotos', 'Fotos'],
  ['todos', 'To-dos'],
  ['notizen', 'Notizen'],
  ['einstellungen', 'Einstellungen'],
];

let started = false;

async function boot() {
  applyTheme();
  listenTaps();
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

function render() {
  if (!keyring.key) return;
  const [current = 'heute', ...args] = location.hash.slice(1).split('/');
  const name = views[current] ? current : 'heute';
  const nav = h('nav', { class: 'tabs' },
    TABS.map(([id, label]) =>
      h('a', { href: `#${id}`, class: id === name ? 'active' : '', 'aria-label': label },
        id === 'einstellungen' ? [h('span', { class: 'gear', 'aria-hidden': 'true' }, '⚙'), h('span', { class: 'tab-label' }, label)] : label)
    ));
  mount(
    h('div', {},
      h('header', { class: 'top' }, h('h1', {}, 'Day', h('span', {}, 'Tracker')), nav, themeToggle(), syncPill()),
      reminderBar(),
      eveningBar(),
      h('main', { class: ['tracker', 'heute', 'kalender', 'notizen', 'fotos'].includes(name) ? 'wide' : '' }, views[name]({ onLock: lock, args }))
    )
  );
}

boot();
