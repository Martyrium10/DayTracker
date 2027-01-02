// Seiten der App.

import { h, msgLine, busy, checkNewPassword, formatTime } from './ui.js';
import { meta } from './db.js';
import { keyring } from './store.js';
import { trackerView } from './tracker.js';
import { todosView, DEADLINE_DAYS_KEY, deadlineDays, todoMetaCard } from './todos.js';
import { heuteView, EVENING_KEY, eveningTime } from './heute.js';
import { dayHintOn, setDayHint, dayNoteOn, setDayNote } from './todos.js';
import { kalenderView } from './kalender.js';
import { mehrView } from './mehr.js';
import { packlisteView } from './packliste.js';
import { miniView } from './mini.js';
import { habitOrderCard } from './reihenfolge.js';
import { layoutCard } from './heuteordnung.js';
import { listSortCard, extraListsCard } from './listen.js';
import { notizenView } from './notizen.js';
import { fotosView, importCard } from './fotos.js';
import { altImportCard } from './altimport.js';
import * as gcal from './gcal.js';
import { changePassword, unlock } from './crypto.js';
import * as drive from './drive.js';
import * as sync from './sync.js';
import { syncAll, signInInfo, expireSignIn, onOverall } from './autosync.js';
import { autoOn, setAuto } from './auto.js';
import { entries, LOG_EVENT } from './synclog.js';
import { coupleCard } from './koppeln.js';
import { checks, clearChecks, report, CHECK_EVENT } from './pruefliste.js';
import { APP_VERSION } from './config.js';
import * as notify from './notify.js';
import * as widget from './widget.js';
import { isApp } from './native.js';
import { themeChoice, bgChoice } from './theme.js';
import { symbolCard } from './symbol.js';
import { sleepSuggestCard } from './schlaf.js';
import { PRIO_COLOR_KEY, prioColorOn, PRIO_LEVELS, prioMark, PRIO_STYLE_KEY, PRIO_STYLES, prioStyle } from './todos.js';
import { placeOn, setPlaceOn } from './ort.js';
import { demoOn, setDemoOn, demoNight, setDemoNight } from './demo.js';

export const views = {
  heute: ({ args }) => heuteView(args),
  kalender: ({ args }) => kalenderView(args),
  mehr: ({ tabs }) => mehrView(tabs),
  packliste: ({ args }) => packlisteView(args),
  mini: ({ args }) => miniView(args),
  tracker: ({ args }) => trackerView(args),
  todos: ({ args }) => todosView(args),
  notizen: ({ args }) => notizenView(args),
  fotos: ({ args }) => fotosView(args),
  einstellungen: (ctx) => settings(ctx),
};

// Einstellungen nach Bereichen. Adresse #einstellungen/<bereich> zeigt nur diesen Bereich,
// #einstellungen alle Bereiche untereinander mit Überschrift.
const SETTING_GROUPS = [
  ['design', 'Design', 'Aussehen der App auf diesem Gerät'],
  ['heute', 'Heute', 'Karten anordnen und ausblenden'],
  ['gewohnheiten', 'Gewohnheiten', 'Reihenfolge im Tracker und auf Heute'],
  ['todos', 'To-dos', 'Listen und Einteilung'],
  ['hinweise', 'Benachrichtigungen', 'Abendroutine, Tagesfoto-Erinnerung und Tagesübersicht'],
  ['sync', 'Sync', 'Google-Abgleich, Kalender und BeReal-Import'],
  ['sicherheit', 'Sicherheit', 'Passwort und Gerät sperren'],
  ['sonstiges', 'Sonstiges', 'Weitere Einstellungen'],
  ['test', 'Test', 'Zum Ausprobieren'],
];

function settingCards(id, onLock) {
  switch (id) {
    case 'design':
      return [
        h('div', { class: 'card', id: 'theme-card' }, h('h3', {}, 'Hell / Dunkel und Hintergrund'), h('p', { class: 'small muted' }, 'Gilt pro Gerät.'), themeChoice(),
          h('p', { class: 'small muted', style: 'margin:14px 0 6px' }, 'Hintergrund (nur im Dunkel-Modus)'), bgChoice()),
        prioCard(),
        todoMetaCard(),
        symbolCard(),
        isApp() ? widgetCard() : null,
      ];
    case 'heute':
      return [layoutCard()];
    case 'gewohnheiten':
      return [habitOrderCard()];
    case 'todos':
      return [listSortCard(), extraListsCard()];
    case 'hinweise':
      return [isApp() ? notifyCard() : null, eveningCard(), isApp() ? photoRemindCard() : null, isApp() ? ongoingCard() : null];
    case 'sync':
      return [autoCard(), coupleCard(), syncCard(), calendarCard(), checkCard(), logCard(), isApp() ? null : importCard(), altImportCard()];
    case 'sicherheit':
      return [passwordCard(), deviceCard(onLock)];
    case 'sonstiges':
      return [photoPlaceCard(), isApp() ? sleepSuggestCard() : null];
    case 'test':
      return [demoCard()];
    default:
      return [];
  }
}

function settings({ onLock, args = [] }) {
  // Karten nur für die gezeigten Bereiche bauen (manche laden beim Bauen Daten).
  const groups = SETTING_GROUPS.map(([id, label, hint]) => ({ id, label, hint }));
  const sel = groups.some((g) => g.id === args[0]) ? args[0] : 'alle';
  const tabs = h('nav', { class: 'settings-tabs', id: 'settings-tabs', 'aria-label': 'Bereiche' },
    [['alle', 'Alle'], ...groups.map((g) => [g.id, g.label])].map(([id, label]) =>
      h('a', { href: id === 'alle' ? '#einstellungen' : `#einstellungen/${id}`, class: sel === id ? 'on' : '', 'aria-current': sel === id ? 'page' : null, 'data-group': id }, label)));
  const shown = sel === 'alle' ? groups : groups.filter((g) => g.id === sel);
  return h('section', { class: 'settings' },
    h('h2', {}, 'Einstellungen'),
    tabs,
    ...shown.map((g) => h('div', { class: 'settings-group', id: `set-${g.id}` },
      h('div', { class: 'settings-group-h' }, h('h3', {}, g.label), h('span', { class: 'small muted' }, g.hint)),
      ...settingCards(g.id, onLock))));
}

function deviceCard(onLock) {
  return h('div', { class: 'card', id: 'device-card' },
    h('h3', {}, 'Gerät'),
    h('p', { class: 'small muted' }, 'Sperren entfernt den Schlüssel von diesem Gerät. Deine Daten bleiben verschlüsselt gespeichert; zum Öffnen brauchst du wieder das Passwort.'),
    h('div', { class: 'row' },
      h('button', {
        class: 'btn danger',
        onclick: async () => {
          await keyring.forget();
          onLock();
        },
      }, 'Auf diesem Gerät sperren')),
    h('p', { class: 'small muted' }, `Tagwerk v${APP_VERSION} · `,
      h('a', { href: 'https://martyrium10.github.io/daytracker/datenschutz.html', target: '_blank', rel: 'noopener' }, 'Datenschutz')));
}

function prioCard() {
  const box = h('input', { type: 'checkbox', id: 'prio-color', checked: prioColorOn() });
  box.onchange = () => (box.checked ? localStorage.setItem(PRIO_COLOR_KEY, '1') : localStorage.removeItem(PRIO_COLOR_KEY));
  const preview = h('p', { class: 'small muted prio-preview', id: 'prio-preview' });
  const fill = () => preview.replaceChildren('Stufen: ',
    ...PRIO_LEVELS.slice().reverse().flatMap(([v, label], i) => [i ? ' · ' : '', prioMark(v, true), ` ${label}`]));
  const styles = h('div', { class: 'row tight', id: 'prio-style' }, PRIO_STYLES.map(([id, label]) => {
    const b = h('button', { class: 'btn small prio-style-btn' + (prioStyle() === id ? ' on' : ''), type: 'button', 'data-style': id, 'aria-pressed': String(prioStyle() === id) },
      prioMark(4, true, id), label);
    b.onclick = () => {
      localStorage.setItem(PRIO_STYLE_KEY, id);
      styles.querySelectorAll('button').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      fill();
    };
    return b;
  }));
  fill();
  return h('div', { class: 'card', id: 'prio-card' },
    h('h3', {}, 'To-dos: Priorität'),
    h('p', { class: 'small muted', style: 'margin-bottom:6px' }, 'Darstellung (5 = am wichtigsten, 3 = Normal ohne Zeichen)'),
    styles,
    preview,
    h('label', { class: 'check', for: 'prio-color' }, box, 'Aufgaben nach Priorität farbig hinterlegen'),
    h('p', { class: 'small muted' }, 'Leichter Farbton und Streifen links, Normal bleibt ohne Farbe. Gilt pro Gerät.'));
}

function demoCard() {
  const on = demoOn();
  return h('div', { class: 'card', id: 'demo-card' },
    h('h3', {}, 'Beispieldaten'),
    h('p', { class: 'small muted' }, 'Füllt die ganze App (Heute, Kalender, Tracker, To-dos, Notizen) mit Beispieldaten zum Anschauen und Ausprobieren. Nichts davon wird gespeichert oder abgeglichen, deine echten Daten bleiben unberührt. Änderungen an den Beispieldaten sind nach dem Ausschalten oder Neuladen wieder weg. Gilt pro Gerät.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn' + (on ? '' : ' primary'), type: 'button', id: 'demo-toggle', onclick: () => {
        setDemoOn(!on);
        window.dispatchEvent(new HashChangeEvent('hashchange')); // alles neu zeichnen
      } }, on ? 'Beispieldaten ausschalten' : 'Beispieldaten einschalten')),
    h('p', { class: 'small muted' }, 'Abendroutine nach Mitternacht prüfen: Die App tut mit Beispieldaten so, als wäre es 0:30 Uhr.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', id: 'demo-night', onclick: () => {
        const start = !demoNight();
        setDemoNight(start);
        if (start) location.hash = '#heute/abend/1';
        else window.dispatchEvent(new HashChangeEvent('hashchange'));
      } }, demoNight() ? 'Wieder echte Uhrzeit' : 'Abendroutine um 0:30 Uhr zeigen')));
}

/** Ein Schalter für Abgleich und Google-Kalender. */
function autoCard() {
  const auto = h('input', { type: 'checkbox', id: 'auto-sync', checked: autoOn() });
  const text = h('p', { class: 'small muted', id: 'auto-text' });
  const fill = () => {
    text.textContent = !autoOn()
      ? `Aus: Tagwerk gleicht nur ab, wenn du oben auf den Knopf klickst${isApp() ? '. Termine kommen weiter direkt aus dem Handy-Kalender' : '; das gilt auch für Google-Termine'}. Neue Einträge bleiben bis dahin nur auf diesem Gerät. Gilt pro Gerät.`
      : isApp()
        ? 'Gleicht beim Öffnen und nach Änderungen ab und meldet sich bei Google selbst wieder an. Gilt pro Gerät.'
        : signInInfo().coupled
          ? 'Gleicht beim Öffnen, nach Änderungen und alle 15 Minuten ab, Termine alle 5 Minuten. Die Google-Anmeldung erneuert sich selbst. Gilt pro Gerät.'
        : 'Gleicht beim Öffnen, nach Änderungen und alle 15 Minuten ab, Termine alle 5 Minuten. Die Google-Anmeldung gilt im Browser nur eine Stunde; danach geht beim nächsten Klick kurz ein Google-Fenster auf. Sind Pop-ups für diese Seite erlaubt, geht es beim Öffnen auch ohne Klick. Gilt pro Gerät.';
  };
  auto.onchange = () => {
    setAuto(auto.checked);
    fill();
  };
  fill();
  const info = h('p', { class: 'small', id: 'auth-info' });
  const test = h('button', { class: 'btn small', type: 'button', id: 'auth-expire', onclick: expireSignIn }, 'Anmeldung ablaufen lassen');
  const testBox = h('div', {}, h('div', { class: 'row' }, test),
    h('p', { class: 'small muted' }, isApp()
      ? 'Zum Testen: App danach schließen und neu öffnen, sie muss sich selbst wieder anmelden.'
      : 'Zum Testen: tut so, als wäre die Stunde um. Mit Automatik holt der nächste Klick die Anmeldung zurück, ein gekoppeltes Gerät schafft es allein.'));
  const clock = (ts) => new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const fillInfo = () => {
    const s = signInInfo();
    info.hidden = testBox.hidden = !s.on;
    info.textContent = 'Google-Anmeldung: ' + (s.until ? `gültig bis ${clock(s.until)}`
      : s.pausedUntil ? `abgelaufen, pausiert bis ${clock(s.pausedUntil)} (Google-Fenster geschlossen). Der Knopf oben geht sofort.`
      : !autoOn() ? 'abgelaufen, der Knopf oben meldet wieder an'
      : isApp() || s.coupled ? 'abgelaufen, erneuert sich beim nächsten Abgleich' : 'abgelaufen, der nächste Klick meldet wieder an');
  };
  fillInfo();
  let shown = false;
  const unsub = onOverall(() => {
    if (!card.isConnected && shown) return unsub();
    shown ||= card.isConnected;
    fill();
    fillInfo();
  });
  const card = h('div', { class: 'card', id: 'auto-card' },
    h('h3', {}, 'Automatik'),
    h('label', { class: 'check', for: 'auto-sync' }, auto, isApp() ? 'Automatisch anmelden und abgleichen' : 'Automatisch anmelden und abgleichen (Daten und Google-Kalender)'),
    text, info, testBox);
  return card;
}

/** Testprotokoll: welche Situationen die Anmeldung schon ohne Klick geschafft hat. */
function checkCard() {
  const list = h('ul', { class: 'sync-check', id: 'sync-check' });
  const fill = () => list.replaceChildren(...checks().map((c) => h('li', { class: c.kind, 'data-check': c.id },
    h('span', { class: 'sc-mark', 'aria-hidden': 'true' }, c.mark),
    h('div', {}, h('div', {}, c.title), h('div', { class: 'small muted' }, `Soll: ${c.goal}`), h('div', { class: 'small' }, c.text)))));
  const copy = h('button', { class: 'btn small', type: 'button', id: 'check-copy' }, 'Bericht kopieren');
  copy.onclick = async () => {
    const ok = await navigator.clipboard.writeText(report()).then(() => true, () => false);
    copy.textContent = ok ? '✓ Kopiert' : 'Kopieren ging nicht';
    setTimeout(() => (copy.textContent = 'Bericht kopieren'), 2000);
  };
  const card = h('div', { class: 'card', id: 'check-card' },
    h('h3', {}, 'Anmeldung prüfen'),
    h('p', { class: 'small muted' }, 'Situationen auf diesem Gerät. Hakt sich im Alltag von selbst ab: ✓ ohne Klick, ~ erst nach einem Klick, ✗ nicht innerhalb einer Minute. Zählt nur mit eingeschalteter Automatik.'),
    list,
    h('div', { class: 'row' }, copy, h('button', { class: 'btn small', type: 'button', id: 'check-clear', onclick: clearChecks }, 'Liste und Protokoll leeren')),
    h('p', { class: 'small muted' }, 'Der Bericht enthält auch das Protokoll, aber keine Konten, Schlüssel oder Inhalte.'));
  let shown = false;
  const update = () => {
    if (!card.isConnected && shown) return window.removeEventListener(CHECK_EVENT, update);
    shown ||= card.isConnected;
    fill();
  };
  fill();
  window.addEventListener(CHECK_EVENT, update);
  return card;
}

/** Was wann abgeglichen wurde und woran es lag, wenn nicht. Neueste zuerst. */
function logCard() {
  const list = h('ul', { class: 'sync-log', id: 'sync-log' });
  const fill = () => {
    const all = entries().reverse();
    list.replaceChildren(...(all.length ? all.map((e) => h('li', { class: e.ok ? 'ok' : 'bad' },
      h('span', { class: 'sl-time' }, formatTime(e.t)),
      h('span', {}, h('strong', {}, `${e.what}: ${e.text}`),
        h('span', { class: 'muted' }, ` · ${e.why}${e.n > 1 ? ` · ${e.n}× seit ${formatTime(e.since)}` : ''}`)))) : [h('li', { class: 'muted' }, 'Noch keine Einträge.')]));
  };
  const card = h('div', { class: 'card', id: 'log-card' },
    h('h3', {}, 'Protokoll'),
    h('p', { class: 'small muted' }, 'Die letzten 100 Abgleiche und Anmeldungen mit Auslöser und Ergebnis. Bleibt auf diesem Gerät, enthält keine Inhalte.'),
    h('details', {}, h('summary', {}, 'Anzeigen'), list));
  let shown = false;
  const update = () => {
    if (!card.isConnected && shown) return window.removeEventListener(LOG_EVENT, update);
    shown ||= card.isConnected;
    fill();
  };
  fill();
  window.addEventListener(LOG_EVENT, update);
  return card;
}

function syncCard() {
  const card = h('div', { class: 'card', id: 'sync-card' });
  const msg = msgLine();
  const render = async () => {
    const st = sync.syncState();
    const connected = await sync.isConnected();
    const children = [h('h3', {}, 'Abgleich (Google Drive)')];
    if (!drive.configured()) {
      children.push(h('p', { class: 'small muted' }, 'Abgleich nicht eingerichtet: Die Google-Client-ID fehlt noch. Bis dahin bleiben die Daten nur auf diesem Gerät.'));
    } else if (!connected) {
      const btn = h('button', { class: 'btn primary' }, 'Mit Google verbinden');
      btn.onclick = () =>
        busy(btn, msg, async () => {
          await drive.signIn({ consent: true });
          await sync.connect();
          render();
        });
      children.push(
        h('p', { class: 'small muted' }, 'Die Daten werden verschlüsselt im versteckten App-Ordner deines Google Drive abgelegt.'),
        h('div', { class: 'row' }, btn)
      );
    } else {
      const now = h('button', { class: 'btn primary' }, 'Jetzt abgleichen');
      now.onclick = () => busy(now, msg, syncAll);
      const off = h('button', { class: 'btn danger' }, 'Trennen');
      off.onclick = async () => {
        await sync.disconnect();
        render();
      };
      children.push(
        h('p', { class: 'small' }, `Status: ${st.message || '–'}`),
        h('p', { class: 'small muted' }, `Letzter Abgleich: ${formatTime(st.lastSync)}`),
        h('div', { class: 'row' }, now, off)
      );
    }
    children.push(msg);
    card.replaceChildren(...children);
  };
  const unsub = sync.onSyncState(() => (card.isConnected ? render() : unsub()));
  render();
  return card;
}

function calendarCard() {
  const card = h('div', { class: 'card', id: 'cal-card' });
  const lastLine = h('p', { class: 'small muted', id: 'cal-last' });
  const fillLast = () => {
    if (!card.isConnected && shown) return window.removeEventListener(gcal.INFO_EVENT, fillLast);
    shown ||= card.isConnected;
    const { last, error } = gcal.info();
    lastLine.textContent = `Termine zuletzt geholt: ${formatTime(last)}${error ? ` (${error})` : ''}`;
  };
  let shown = false;
  fillLast();
  window.addEventListener(gcal.INFO_EVENT, fillLast);
  const msg = msgLine();
  const render = async () => {
    const children = [h('h3', {}, isApp() ? 'Kalender (Handy, nur lesen)' : 'Kalender (Google, nur lesen)')];
    if (!gcal.configured()) {
      children.push(h('p', { class: 'small muted' }, 'Google ist noch nicht eingerichtet.'));
    } else if (!gcal.isOn()) {
      const btn = h('button', { class: 'btn primary', id: 'cal-connect' }, 'Kalender verbinden');
      btn.onclick = () => busy(btn, msg, async () => {
        await gcal.connect({ consent: true });
        render();
      });
      children.push(
        h('p', { class: 'small muted' }, (isApp() ? 'Liest die Termine aus dem Kalender des Handys (alle dort eingerichteten Konten). ' : '') + 'Termine erscheinen auf Heute, in der Abendplanung und im Kalender-Reiter. Sie werden nur angezeigt, nie gespeichert oder abgeglichen. Die Verbindung gilt pro Gerät.'),
        h('div', { class: 'row' }, btn));
    } else {
      const off = h('button', { class: 'btn danger', id: 'cal-disconnect' }, 'Trennen');
      off.onclick = () => {
        gcal.disconnect();
        render();
      };
      if (!gcal.hasToken()) {
        const login = h('button', { class: 'btn', id: 'cal-login' }, 'Anmelden, um Kalender zu wählen');
        login.onclick = () => busy(login, msg, async () => {
          await gcal.connect();
          render();
        });
        children.push(h('p', { class: 'small muted' }, 'Verbunden. Die Anmeldung ist abgelaufen.'), h('div', { class: 'row' }, login, off));
      } else {
        children.push(h('p', { class: 'small muted' }, 'Welche Kalender angezeigt werden:'));
        const listEl = h('div', { class: 'cal-list', id: 'cal-list' }, h('p', { class: 'small muted' }, 'Lade …'));
        children.push(listEl, h('div', { class: 'row' }, off));
        gcal.calendars().then((cals) => {
          listEl.replaceChildren(...cals.map((c) => {
            const cb = h('input', { type: 'checkbox', checked: c.on, 'data-cal': c.id });
            cb.onchange = () => {
              const ids = [...listEl.querySelectorAll('input:checked')].map((x) => x.dataset.cal);
              gcal.setSelected(ids);
            };
            return h('label', { class: 'check' }, cb, h('span', {}, c.name + (c.primary ? ' (Hauptkalender)' : '')));
          }));
        }).catch((e) => {
          listEl.replaceChildren(h('p', { class: 'small msg error' }, e.message));
        });
      }
    }
    if (gcal.isOn() && !isApp()) children.splice(1, 0, lastLine);
    children.push(msg);
    card.replaceChildren(...children);
    loggedIn = gcal.hasToken();
  };
  let loggedIn = null;
  gcal.onRefresh(() => gcal.hasToken() !== loggedIn && render(), card);
  render();
  return card;
}

function eveningCard() {
  const cur = eveningTime();
  const on = h('input', { type: 'checkbox', id: 'evening-on', checked: cur !== 'aus' });
  const time = h('input', { type: 'time', id: 'evening-time', value: cur === 'aus' ? '21:00' : cur, disabled: cur === 'aus' });
  const every = h('select', { id: 'evening-every', disabled: cur === 'aus' },
    notify.EVENING_EVERY.map((m) => h('option', { value: String(m), selected: notify.eveningEvery() === m }, `${m} Minuten`)));
  const store = () => {
    localStorage.setItem(EVENING_KEY, on.checked ? time.value || '21:00' : 'aus');
    time.disabled = every.disabled = !on.checked;
    localStorage.setItem(notify.EVENING_EVERY_KEY, every.value);
    notify.syncEvening();
  };
  on.onchange = store;
  time.onchange = store;
  every.onchange = store;
  return h('div', { class: 'card', id: 'evening-card' },
    h('h3', {}, 'Abendroutine'),
    h('p', { class: 'small muted' }, isApp() ? 'Ab dieser Uhrzeit bleibt eine lila Benachrichtigung da, bis die Abendroutine gemacht ist. Weggewischt erscheint sie gleich wieder. Für heute beenden: oben in der App „Heute nicht“. Gilt pro Gerät.' : 'Ab dieser Uhrzeit erscheint oben ein Hinweis, bis die Abendroutine gemacht ist. Gilt pro Gerät; in der Handy-App kommt zusätzlich eine Benachrichtigung.'),
    h('div', { class: 'row' }, h('label', { class: 'check', for: 'evening-on' }, on, h('span', {}, 'Hinweis ab')), time),
    isApp() ? h('div', { class: 'row' }, h('label', { for: 'evening-every' }, 'Neu einblenden alle'), every) : null,
    isApp() ? playerRow() : null,
    deadlineRow());
}

const playerGroup = (label, apps, cur) => apps.length
  ? h('optgroup', { label }, apps.map((p) => h('option', { value: p.id, selected: p.id === cur }, p.name)))
  : null;

// Musikstart in der gewählten Player-App erinnert auch (nur Handy-App, braucht Benachrichtigungszugriff).
function playerRow() {
  const box = h('div', { id: 'evening-player-box' });
  const render = async () => {
    let r;
    try {
      r = await notify.musicPlayers();
    } catch {
      return; // Liste nicht lesbar: Zeile weglassen
    }
    const cur = notify.eveningPlayer();
    const sel = h('select', { id: 'evening-player' },
      h('option', { value: '', selected: !cur }, 'aus'),
      playerGroup('Musik-Apps', r.players.filter((p) => p.music), cur),
      playerGroup('Alle anderen Apps', r.players.filter((p) => !p.music), cur));
    sel.onchange = async () => {
      localStorage.setItem(notify.EVENING_PLAYER_KEY, sel.value);
      await notify.syncEvening();
      render();
    };
    const parts = [h('div', { class: 'row' }, h('label', { for: 'evening-player' }, 'Auch bei Musikstart in'), sel)];
    if (cur && !r.access) {
      const btn = h('button', { class: 'btn', type: 'button', id: 'evening-player-access', onclick: () => notify.openPlayerAccess() }, 'Zugriff erlauben');
      parts.push(h('p', { class: 'small muted' }, 'Dafür braucht Tagwerk den Benachrichtigungszugriff. Ausgewertet wird nur, ob diese App spielt; gespeichert wird nur die Uhrzeit des letzten Starts.'),
        h('div', { class: 'row' }, btn));
    } else if (cur) {
      parts.push(h('p', { class: 'small muted', id: 'evening-player-seen' }, r.seen
        ? `✓ Zuletzt erkannt: ${new Date(r.seen).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}`
        : 'Noch kein Musikstart erkannt. Zum Testen dort kurz etwas abspielen und hierher zurückkommen (geht zu jeder Uhrzeit).'));
    }
    box.replaceChildren(...parts);
  };
  // Zurück aus den Android-Einstellungen: Zugriff neu prüfen
  const back = () => {
    if (!box.isConnected) return document.removeEventListener('visibilitychange', back);
    if (document.visibilityState === 'visible') render();
  };
  render().then(() => document.addEventListener('visibilitychange', back));
  return box;
}

// „Deadline naht“ in der Abendroutine: Aufgaben mit Deadline in so vielen Tagen (pro Gerät).
function deadlineRow() {
  const n = h('input', { type: 'number', id: 'deadline-days', min: 1, max: 60, value: deadlineDays(), class: 'num' });
  n.onchange = () => {
    const v = Math.max(1, Math.min(60, Math.round(Number(n.value)) || 7));
    n.value = v;
    localStorage.setItem(DEADLINE_DAYS_KEY, String(v));
  };
  // „(heute)“ / „(morgen)“ hinter den Wochentagen der To-dos
  const hint = h('input', { type: 'checkbox', id: 'day-hint', checked: dayHintOn() });
  hint.onchange = () => setDayHint(hint.checked);
  // Kasten in der Abendroutine nach Mitternacht
  const note = h('input', { type: 'checkbox', id: 'day-note-on', checked: dayNoteOn() });
  note.onchange = () => setDayNote(note.checked);
  return [
    h('div', { class: 'row' }, h('label', { for: 'deadline-days' }, '„Deadline naht“ zeigen ab'), n, h('span', {}, 'Tage vorher')),
    h('div', { class: 'row' }, h('label', { class: 'check', for: 'day-hint' }, hint, h('span', {}, 'Bei den To-dos „(heute)“ und „(morgen)“ hinter dem Wochentag zeigen'))),
    h('div', { class: 'row' }, h('label', { class: 'check', for: 'day-note-on' }, note, h('span', {}, 'Nach Mitternacht zeigen, welcher Tag zählt (mit „Ändern“)'))),
  ];
}

function notifyCard() {
  const card = h('div', { class: 'card', id: 'notify-card' });
  const msg = msgLine();
  const render = async () => {
    const perm = await notify.permission();
    const exact = await notify.exactAllowed();
    const children = [h('h3', {}, 'Benachrichtigungen erlauben'),
      h('p', { class: 'small muted' }, 'To-do-Erinnerungen und Abendroutine. Werden auf dem Handy geplant, auch wenn die App zu ist.')];
    if (perm !== 'granted') {
      const btn = h('button', { class: 'btn primary', id: 'notify-allow' }, 'Erlauben');
      btn.onclick = () => busy(btn, msg, async () => {
        const r = await notify.requestPermission();
        if (r !== 'granted') msg.show('Nicht erlaubt. Ändern in Android: Einstellungen → Apps → Tagwerk → Benachrichtigungen.');
        render();
      });
      children.push(h('p', { class: 'small' }, 'Status: nicht erlaubt'), h('div', { class: 'row' }, btn));
    } else {
      const testBtn = h('button', { class: 'btn', id: 'notify-test' }, 'Probe in 5 Sekunden');
      testBtn.onclick = () => busy(testBtn, msg, async () => {
        await notify.test();
        msg.show('Kommt gleich. Gern die App dafür schließen.');
      });
      children.push(h('p', { class: 'small' }, 'Status: erlaubt'));
      if (!exact) {
        const ex = h('button', { class: 'btn', id: 'notify-exact' }, 'Genaue Uhrzeit erlauben');
        ex.onclick = () => notify.openExactSetting().then(render);
        children.push(h('p', { class: 'small muted' }, 'Ohne „Wecker und Erinnerungen“ kann Android Benachrichtigungen einige Minuten später zeigen.'), h('div', { class: 'row' }, ex, testBtn));
      } else children.push(h('div', { class: 'row' }, testBtn));
    }
    children.push(msg);
    card.replaceChildren(...children);
  };
  render();
  return card;
}

function widgetCard() {
  const sel = h('select', { id: 'widget-theme' }, widget.WIDGET_THEMES.map(([v, t]) => h('option', { value: v, selected: widget.widgetTheme() === v }, t)));
  const alpha = h('input', { type: 'range', min: '0', max: '100', step: '10', value: String(widget.widgetAlpha()), id: 'widget-alpha', 'aria-label': 'Deckkraft des Hintergrunds' });
  const val = h('span', { class: 'small', id: 'widget-alpha-val' }, `${widget.widgetAlpha()} %`);
  sel.onchange = () => widget.setWidgetLook({ theme: sel.value });
  alpha.oninput = () => (val.textContent = `${alpha.value} %`);
  alpha.onchange = () => widget.setWidgetLook({ alpha: Number(alpha.value) });
  return h('div', { class: 'card', id: 'widget-card' },
    h('h3', {}, 'Widgets'),
    h('p', { class: 'small muted' }, 'Farben und Hintergrund der Widgets „Heute“ und „To-dos“. 0 % = ganz durchsichtig.'),
    h('div', { class: 'row' }, h('label', { for: 'widget-theme' }, 'Farbthema'), sel),
    h('div', { class: 'row' }, h('label', { for: 'widget-alpha' }, 'Hintergrund'), alpha, val));
}

function ongoingCard() {
  const ong = h('input', { type: 'checkbox', id: 'ongoing-on', checked: widget.ongoingOn() });
  ong.onchange = () => widget.setOngoing(ong.checked);
  return h('div', { class: 'card', id: 'ongoing-card' },
    h('h3', {}, 'Tagesübersicht'),
    h('label', { class: 'check', for: 'ongoing-on' }, ong, h('span', {}, 'Tagesübersicht dauerhaft in den Benachrichtigungen')),
    h('p', { class: 'small muted' }, 'Jetziger und nächster Zeitblock, offene Tagesziele und To-dos. Weggewischt erscheint sie gleich wieder; ausschalten geht nur hier.'));
}

function photoRemindCard() {
  const cfg = notify.photoRemind();
  const on = h('input', { type: 'checkbox', id: 'pr-on', checked: cfg.on });
  const mode = h('select', { id: 'pr-mode' },
    h('option', { value: 'zufall', selected: cfg.mode === 'zufall' }, 'zufällig zwischen'),
    h('option', { value: 'fest', selected: cfg.mode === 'fest' }, 'jeden Tag um'));
  const at = h('input', { type: 'time', id: 'pr-at', value: cfg.at });
  const from = h('input', { type: 'time', id: 'pr-from', value: cfg.from });
  const to = h('input', { type: 'time', id: 'pr-to', value: cfg.to });
  const range = h('span', { class: 'row tight pr-range' }, from, h('span', {}, 'und'), to);
  const show = () => {
    at.hidden = mode.value !== 'fest';
    range.hidden = mode.value === 'fest';
    [mode, at, from, to].forEach((x) => (x.disabled = !on.checked));
  };
  const save = () => {
    show();
    notify.setPhotoRemind({ on: on.checked, mode: mode.value, at: at.value || '12:00', from: from.value || '10:00', to: to.value || '22:00' });
  };
  [on, mode, at, from, to].forEach((x) => (x.onchange = save));
  show();
  return h('div', { class: 'card', id: 'photo-remind-card' },
    h('h3', {}, 'Tagesfoto-Erinnerung'),
    h('p', { class: 'small muted' }, 'Eine Benachrichtigung pro Tag, solange Tagesfoto oder Sekunde des Tages fehlen. Bei „zufällig“ ist die Uhrzeit jeden Tag anders. Gilt pro Gerät.'),
    h('div', { class: 'row' }, h('label', { class: 'check', for: 'pr-on' }, on, h('span', {}, 'Erinnern')), mode, at, range));
}

function photoPlaceCard() {
  const on = h('input', { type: 'checkbox', id: 'pp-on', checked: placeOn(), onchange: () => setPlaceOn(on.checked) });
  return h('div', { class: 'card', id: 'photo-place-card' },
    h('h3', {}, 'Tagesfoto: Ort'),
    h('p', { class: 'small muted' }, 'Speichert zu neuen Fotos den ungefähren Ort (Stadtteil, Stadt, Land), verschlüsselt wie alles andere. Die Namen kommen von OpenStreetMap; dorthin geht nur die auf etwa 100 m gerundete Position. Gilt pro Gerät.'),
    h('label', { class: 'check', for: 'pp-on' }, on, h('span', {}, 'Ort speichern')));
}

function passwordCard() {
  const old = h('input', { type: 'password', id: 'old-pw', autocomplete: 'current-password' });
  const pw = h('input', { type: 'password', id: 'new-pw', autocomplete: 'new-password' });
  const pw2 = h('input', { type: 'password', id: 'new-pw2', autocomplete: 'new-password' });
  const msg = msgLine();
  const go = h('button', { class: 'btn', type: 'submit' }, 'Passwort ändern');
  return h('form', {
      class: 'card',
      onsubmit: (e) => {
        e.preventDefault();
        busy(go, msg, async () => {
          checkNewPassword(pw.value, pw2.value);
          const kf = await meta.get('keyfile');
          let next;
          try {
            next = await changePassword(kf, old.value, pw.value);
          } catch {
            throw new Error('Aktuelles Passwort falsch.');
          }
          await unlock(next, pw.value); // Gegenprobe
          await meta.set('keyfile', next);
          await sync.keysChanged();
          old.value = pw.value = pw2.value = '';
          msg.show('Passwort geändert. Andere Geräte übernehmen es beim nächsten Abgleich.', 'ok');
        });
      },
    },
    h('h3', {}, 'Passwort'),
    h('p', { class: 'small muted' }, 'Der Notfallschlüssel bleibt dabei gleich.'),
    h('label', { for: 'old-pw' }, 'Aktuelles Passwort'), old,
    h('label', { for: 'new-pw' }, 'Neues Passwort'), pw,
    h('label', { for: 'new-pw2' }, 'Neues Passwort wiederholen'), pw2,
    h('div', { class: 'row' }, go),
    msg
  );
}
