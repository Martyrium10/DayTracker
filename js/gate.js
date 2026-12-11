// Einrichtung und Entsperren (vor der eigentlichen App).

import { h, mount, msgLine, busy, checkNewPassword } from './ui.js';
import { meta } from './db.js';
import { keyring } from './store.js';
import { createKeyfile, unlock, changePassword, formatRecoveryKey } from './crypto.js';
import * as drive from './drive.js';
import * as sync from './sync.js';
import { isApp } from './native.js';

const logo = () => h('div', { class: 'logo' }, 'Day', h('span', {}, 'Tracker'));

/** Zeigt den passenden Bildschirm; ruft onReady() auf, sobald entsperrt. */
export async function showGate(onReady) {
  const keyfile = await meta.get('keyfile');
  if (!keyfile) return welcome(onReady);
  return locked(keyfile, onReady);
}

function welcome(onReady) {
  const canJoin = drive.configured();
  mount(
    h('div', { class: 'gate' },
      logo(),
      h('p', { class: 'muted' }, 'Willkommen. Deine Daten werden auf diesem Gerät verschlüsselt gespeichert.'),
      h('div', { class: 'card' },
        h('h3', {}, 'Neu einrichten'),
        h('p', { class: 'small muted' }, 'Erstes Gerät: Passwort festlegen, Notfallschlüssel notieren.'),
        h('button', { class: 'btn primary', onclick: () => setupNew(onReady) }, 'Neu einrichten')
      ),
      h('div', { class: 'card' },
        h('h3', {}, 'Schon auf einem anderen Gerät eingerichtet'),
        h('p', { class: 'small muted' },
          canJoin ? 'Mit Google anmelden und dein Passwort eingeben.' : 'Geht erst, wenn der Abgleich mit Google eingerichtet ist.'),
        h('button', { class: 'btn', disabled: !canJoin, onclick: () => join(onReady) }, 'Mit Google anmelden')
      )
    )
  );
}

function setupNew(onReady) {
  const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'new-password' });
  const pw2 = h('input', { type: 'password', id: 'pw2', autocomplete: 'new-password' });
  const msg = msgLine();
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Weiter');
  mount(
    h('div', { class: 'gate' },
      logo(),
      h('form', {
          class: 'card',
          onsubmit: (e) => {
            e.preventDefault();
            busy(go, msg, async () => {
              checkNewPassword(pw.value, pw2.value);
              msg.show('Verschlüssele …');
              const { keyfile, recoveryKey } = await createKeyfile(pw.value);
              const key = await unlock(keyfile, pw.value);
              showRecovery(recoveryKey, async () => {
                await meta.set('keyfile', keyfile);
                await keyring.set(key);
                onReady();
              });
            });
          },
        },
        h('h3', {}, 'Passwort festlegen'),
        h('p', { class: 'small muted' }, 'Pro Gerät gibst du es einmal ein. Mindestens 8 Zeichen.'),
        h('label', { for: 'pw' }, 'Passwort'), pw,
        h('label', { for: 'pw2' }, 'Passwort wiederholen'), pw2,
        h('div', { class: 'row' }, go, h('button', { class: 'btn', type: 'button', onclick: () => welcome(onReady) }, 'Zurück')),
        msg
      )
    )
  );
  pw.focus();
}

function showRecovery(recoveryKey, onDone) {
  const shown = formatRecoveryKey(recoveryKey);
  const ok = h('input', { type: 'checkbox', id: 'rk-ok' });
  const go = h('button', { class: 'btn primary', disabled: true, onclick: onDone }, 'Fertig');
  ok.addEventListener('change', () => (go.disabled = !ok.checked));
  const download = () => {
    const text = `DayTracker – Notfallschlüssel\n\n${shown}\n\nErstellt am ${new Date().toLocaleDateString('de-DE')}.\nSicher aufbewahren (ausdrucken oder Passwort-Manager). Nicht in die Cloud legen.\n`;
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: 'DayTracker-Notfallschluessel.txt' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  mount(
    h('div', { class: 'gate' },
      logo(),
      h('div', { class: 'card' },
        h('h3', {}, 'Dein Notfallschlüssel'),
        h('p', { class: 'small' }, 'Damit kommst du an deine Daten, falls du das Passwort vergisst. Er wird nur jetzt angezeigt.'),
        h('div', { class: 'recovery', id: 'recovery-key' }, shown),
        isApp() ? null : h('div', { class: 'row' }, h('button', { class: 'btn', onclick: download }, 'Als Datei herunterladen')),
        h('p', { class: 'small muted' }, 'Abschreiben oder ausdrucken und sicher aufbewahren, nicht unverschlüsselt in die Cloud legen.'),
        h('label', { class: 'check', for: 'rk-ok' }, ok, 'Ich habe den Notfallschlüssel sicher notiert.'),
        h('div', { class: 'row' }, go)
      )
    )
  );
}

function locked(keyfile, onReady, mode = 'pw') {
  const msg = msgLine();
  if (mode === 'pw') {
    const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password' });
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Entsperren');
    mount(
      h('div', { class: 'gate' },
        logo(),
        h('form', {
            class: 'card',
            onsubmit: (e) => {
              e.preventDefault();
              busy(go, msg, async () => {
                let key;
                try {
                  key = await unlock(keyfile, pw.value);
                } catch {
                  throw new Error('Passwort falsch.');
                }
                await keyring.set(key);
                onReady();
              });
            },
          },
          h('h3', {}, 'Gerät entsperren'),
          h('label', { for: 'pw' }, 'Passwort'), pw,
          h('div', { class: 'row' }, go),
          msg,
          h('p', { class: 'small' }, h('button', { class: 'link', type: 'button', onclick: () => locked(keyfile, onReady, 'rk') }, 'Passwort vergessen? Mit Notfallschlüssel entsperren'))
        )
      )
    );
    pw.focus();
    return;
  }
  // Notfallschlüssel + neues Passwort
  const rk = h('input', { type: 'text', id: 'rk', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXXXX-XXXXXX-XXXXXX-XXXXXX' });
  const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'new-password' });
  const pw2 = h('input', { type: 'password', id: 'pw2', autocomplete: 'new-password' });
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Entsperren und Passwort setzen');
  mount(
    h('div', { class: 'gate' },
      logo(),
      h('form', {
          class: 'card',
          onsubmit: (e) => {
            e.preventDefault();
            busy(go, msg, async () => {
              checkNewPassword(pw.value, pw2.value);
              let kf;
              try {
                kf = await changePassword(keyfile, rk.value, pw.value, { recovery: true });
              } catch {
                throw new Error('Notfallschlüssel falsch.');
              }
              const key = await unlock(kf, pw.value);
              await meta.set('keyfile', kf);
              await keyring.set(key);
              await sync.keysChanged();
              onReady();
            });
          },
        },
        h('h3', {}, 'Mit Notfallschlüssel entsperren'),
        h('label', { for: 'rk' }, 'Notfallschlüssel'), rk,
        h('label', { for: 'pw' }, 'Neues Passwort'), pw,
        h('label', { for: 'pw2' }, 'Neues Passwort wiederholen'), pw2,
        h('div', { class: 'row' }, go, h('button', { class: 'btn', type: 'button', onclick: () => locked(keyfile, onReady) }, 'Zurück')),
        msg
      )
    )
  );
  rk.focus();
}

async function join(onReady) {
  const msg = msgLine();
  const signBtn = h('button', { class: 'btn primary' }, 'Mit Google anmelden');
  const card = h('div', { class: 'card' },
    h('h3', {}, 'Mit bestehendem DayTracker verbinden'),
    h('p', { class: 'small muted' }, 'Melde dich mit demselben Google-Konto an wie auf dem anderen Gerät.'),
    h('div', { class: 'row' }, signBtn, h('button', { class: 'btn', onclick: () => welcome(onReady) }, 'Zurück')),
    msg
  );
  mount(h('div', { class: 'gate' }, logo(), card));
  signBtn.addEventListener('click', () =>
    busy(signBtn, msg, async () => {
      await drive.signIn({ consent: true });
      msg.show('Suche Daten in Google Drive …');
      const keyfile = await sync.fetchRemoteKeyfile();
      if (!keyfile) throw new Error('In diesem Google-Konto ist noch kein DayTracker eingerichtet.');
      askPassword(keyfile);
    })
  );

  function askPassword(keyfile) {
    const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password' });
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Verbinden');
    const m2 = msgLine();
    mount(
      h('div', { class: 'gate' },
        logo(),
        h('form', {
            class: 'card',
            onsubmit: (e) => {
              e.preventDefault();
              busy(go, m2, async () => {
                let key;
                try {
                  key = await unlock(keyfile, pw.value);
                } catch {
                  throw new Error('Passwort falsch.');
                }
                await meta.set('keyfile', keyfile);
                await keyring.set(key);
                m2.show('Lade Daten …');
                await sync.connect();
                onReady();
              });
            },
          },
          h('h3', {}, 'Passwort eingeben'),
          h('p', { class: 'small muted' }, 'Dasselbe Passwort wie auf deinem anderen Gerät.'),
          h('label', { for: 'pw' }, 'Passwort'), pw,
          h('div', { class: 'row' }, go),
          m2
        )
      )
    );
    pw.focus();
  }
}
