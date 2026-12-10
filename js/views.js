// Seiten der App. Heute, Tracker, To-dos und Notizen werden in den Etappen ②–⑤ gefüllt.

import { h, msgLine, busy, checkNewPassword, formatTime } from './ui.js';
import { meta } from './db.js';
import { store, keyring } from './store.js';
import { changePassword, unlock } from './crypto.js';
import * as drive from './drive.js';
import * as sync from './sync.js';
import { APP_VERSION } from './config.js';

const placeholder = (title, text) =>
  h('section', {}, h('h2', {}, title), h('div', { class: 'card placeholder' }, text));

export const views = {
  heute: () => {
    const today = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return h('section', {},
      h('h2', {}, today),
      h('div', { class: 'card placeholder' }, 'Hier entsteht deine Heute-Seite (Etappe ④).'));
  },
  tracker: () => placeholder('Tracker', 'Gewohnheiten, Stimmung und Monatsseite kommen in Etappe ②.'),
  todos: () => placeholder('To-dos', 'Aufgaben mit Listen, Prioritäten und Fälligkeiten kommen in Etappe ③.'),
  notizen: () => placeholder('Notizen', 'Notizen mit Tags, Anheften und Suche kommen in Etappe ⑤.'),
  einstellungen: (ctx) => settings(ctx),
};

function settings({ onLock }) {
  return h('section', {},
    h('h2', {}, 'Einstellungen'),
    syncCard(),
    passwordCard(),
    testCard(),
    h('div', { class: 'card' },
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
      h('p', { class: 'small muted' }, `Version ${APP_VERSION}`)
    )
  );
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
      now.onclick = () =>
        busy(now, msg, async () => {
          if (!drive.hasToken()) await drive.signIn();
          await sync.syncNow();
        });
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

/** Vorläufig: kleine Testnotizen, um Speicher und Abgleich zwischen Geräten auszuprobieren. */
function testCard() {
  const text = h('textarea', { id: 'test-text', placeholder: 'z. B. „Hallo vom PC“' });
  const list = h('ul', { class: 'testlist', id: 'test-list' });
  const msg = msgLine();
  const add = h('button', { class: 'btn', type: 'submit' }, 'Speichern');
  const refresh = async () => {
    const items = await store.list('test');
    list.replaceChildren(
      ...items.map((it) =>
        h('li', {},
          h('span', {}, it.data.text),
          h('span', { class: 'small muted', style: 'flex:0' }, formatTime(it.updatedAt)),
          h('button', { class: 'btn danger', type: 'button', onclick: async () => (await store.remove('test', it.id), refresh()) }, 'Löschen')
        )
      )
    );
    if (!items.length) list.append(h('li', { class: 'muted small' }, 'Noch keine Testnotizen.'));
  };
  const unsub = sync.onSyncState((st) => {
    if (!list.isConnected) return unsub();
    if (st.status === 'ok') refresh();
  });
  refresh();
  return h('form', {
      class: 'card',
      onsubmit: (e) => {
        e.preventDefault();
        busy(add, msg, async () => {
          if (!text.value.trim()) return;
          await store.put('test', { text: text.value.trim() });
          text.value = '';
          refresh();
        });
      },
    },
    h('h3', {}, 'Test: Speicher und Abgleich'),
    h('p', { class: 'small muted' }, 'Vorläufig, bis die echten Bereiche da sind. Eine Notiz hier speichern und auf dem anderen Gerät „Jetzt abgleichen“.'),
    text,
    h('div', { class: 'row' }, add),
    msg,
    list
  );
}
