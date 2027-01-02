// Start der App: entsperren, dann Navigation über #hash.

import { demoNight } from './demo.js';
import { h, mount, svgIcon, formatTime, shortTime } from './ui.js';
import { meta } from './db.js';
import { keyring } from './store.js';
import { showGate } from './gate.js';
import { views } from './views.js';
import { MORE_PAGES } from './mehr.js';
import { reminderBar } from './todos.js';
import { eveningBar } from './heute.js';
import { applyTheme } from './theme.js';
import { applySymbol, syncAppSymbol } from './symbol.js';
import * as sync from './sync.js';
import { takeReturn } from './drive.js';
import { completeCoupling } from './koppeln.js';
import { initAutoSync, syncAll, overall, onOverall } from './autosync.js';
import { initCheck } from './pruefliste.js';
import { initNotify, listenTaps } from './notify.js';
import { initWidget, listenOpen } from './widget.js';
import { initMini } from './mini.js';
import { preparePending } from './photos.js';
import { prepareSeconds } from './sekunden.js';
import { initHabitOrder } from './reihenfolge.js';
import { initListConf } from './listen.js';
import { demoOn, setDemoOn } from './demo.js';
import { APP_VERSION } from './config.js';

const TABS = [
  ['heute', 'Heute'],
  ['tracker', 'Tracker'],
  ['fotos', 'SeiEcht'],
  ['todos', 'To-dos'],
  ['notizen', 'Notizen'],
  ['mehr', 'Mehr'],
  ['einstellungen', 'Einstellungen'],
];

let started = false;
const coupling = takeReturn(); // zurück von Google nach „Dieses Gerät koppeln“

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
    initAutoSync(); // vor initSync, damit der erste Status ankommt
    sync.initSync();
    initCheck();
    if (coupling) completeCoupling(coupling);
    initNotify();
    initWidget();
    initMini();
    preparePending(); // Fotos fertig speichern, falls die App vorher beendet wurde
    prepareSeconds(); // ebenso die Sekunde des Tages
    window.addEventListener('hashchange', render);
  }
  Promise.all([initHabitOrder(), initListConf()]).then(render); // Reihenfolge der Gewohnheiten und To-do-Listen vor dem ersten Zeichnen
}

function lock() {
  location.hash = '';
  showGate(startApp);
}

// Knopf oben: Stand und Zeitpunkt des letzten vollständigen Abgleichs. Ein Klick gleicht Daten und Kalender ab.
function syncPill() {
  const pill = h('button', { class: 'sync-pill', id: 'sync-pill', type: 'button' });
  const line = (name, x) => x && `${name}: ${formatTime(x.last)}${x.text ? ` (${x.text})` : ''}`;
  const update = (st) => {
    pill.className = `sync-pill ${st.status}` + (st.pending ? ' pending' : '') + (st.stale ? ' stale' : '');
    const label = { ok: 'Abgeglichen', busy: 'Abgleich …', error: 'Fehler', auth: 'Anmelden', off: 'Nur lokal', manual: st.pending ? 'Abgleichen' : 'Zuletzt' }[st.status];
    const time = st.last && st.status !== 'busy' ? shortTime(st.last) : '';
    pill.replaceChildren(h('span', { class: 'pill-label' }, label), ...(time ? [' ', h('span', { class: 'pill-time' }, time)] : []));
    pill.title = [st.stale ? 'Seit über 24 Stunden nicht alles abgeglichen' : '', line('Daten', st.drive), line('Google-Kalender', st.cal), st.status === 'off' ? 'Nicht mit Google verbunden' : 'Klicken gleicht alles ab'].filter(Boolean).join('\n');
  };
  update(overall());
  const unsub = onOverall((st) => (pill.isConnected ? update(st) : unsub()));
  pill.onclick = () => {
    if (overall().status === 'off') location.hash = '#einstellungen/sync';
    else syncAll().catch(() => {}); // der Knopf zeigt den Stand
  };
  return pill;
}

/** Hinweis auf allen Seiten, solange Beispieldaten an sind (Schalter in den Einstellungen). */
function demoBar() {
  if (!demoOn()) return null;
  return h('div', { class: 'banner demo demo-bar', id: 'demo-banner' },
    h('span', {}, demoNight() ? h('strong', {}, 'Beispiel um 0:30 Uhr. ') : null, 'Beispieldaten an: nur zum Anschauen und Ausprobieren. Nichts davon wird gespeichert oder abgeglichen, deine echten Daten bleiben unberührt.'),
    h('button', { class: 'btn small', type: 'button', id: 'demo-off', onclick: () => {
      setDemoOn(false);
      render();
    } }, 'Ausschalten'));
}

function render() {
  if (!keyring.key) return;
  const [current = 'heute', ...args] = location.hash.slice(1).split('/');
  const name = views[current] ? current : 'heute';
  const activeTab = MORE_PAGES.includes(name) ? 'mehr' : name;
  const nav = h('nav', { class: 'tabs' },
    TABS.map(([id, label]) =>
      h('a', { href: `#${id}`, class: id === activeTab ? 'active' : '', 'aria-label': label, title: id === 'mehr' ? label : null },
        id === 'einstellungen' ? [h('span', { class: 'gear', 'aria-hidden': 'true' }, '⚙'), h('span', { class: 'tab-label' }, label)]
          : [svgIcon(id), h('span', { class: 'tab-label' }, label)])
    ));
  // Handy: „Mehr“ und Einstellungen als Symbole oben rechts in der Kopfzeile
  const moreTop = h('a', { href: '#mehr', class: 'gear-top more-top' + (activeTab === 'mehr' ? ' active' : ''), 'aria-label': 'Mehr', id: 'more-top' }, svgIcon('mehr'));
  const gearTop = h('a', { href: '#einstellungen', class: 'gear-top' + (name === 'einstellungen' ? ' active' : ''), 'aria-label': 'Einstellungen', id: 'gear-top' }, svgIcon('einstellungen'));
  mount(
    h('div', {},
      h('header', { class: 'top' },
        h('div', { class: 'brand' }, h('h1', {}, 'Tag', h('span', {}, 'werk')), h('span', { class: 'version', id: 'app-version', title: `Version ${APP_VERSION}` }, `v${APP_VERSION}`)),
        nav, syncPill(), moreTop, gearTop),
      reminderBar(),
      eveningBar(),
      demoBar(),
      h('main', { class: ['tracker', 'heute', 'kalender', 'notizen', 'fotos'].includes(name) ? 'wide' : '' }, views[name]({ onLock: lock, args, tabs: TABS }))
    )
  );
}

boot();
