// „Dieses Gerät koppeln“ (Einstellungen → Sync): dauerhafte Google-Anmeldung im Browser über das eigene
// Google-Skript. Die Technik steht in js/drive.js, hier Anzeige und Abschluss.

import { h, busy, msgLine } from './ui.js';
import * as drive from './drive.js';
import * as gcal from './gcal.js';
import * as sync from './sync.js';
import { isApp } from './native.js';
import { signInInfo, onOverall } from './autosync.js';

const EVENT = 'dt-koppeln';
let state = { text: '', kind: '' };
const show = (text, kind = '') => {
  state = { text, kind };
  window.dispatchEvent(new Event(EVENT));
};

/** Nach der Rückkehr von Google: Gerät eintragen und gleich abgleichen. */
export async function completeCoupling(result) {
  show('Koppeln läuft …');
  try {
    await drive.finishCoupling(result);
    show('Gekoppelt.', 'ok');
    sync.autoSync('Gekoppelt');
  } catch (e) {
    show(e.message, 'error');
  }
}

export function coupleCard() {
  if (!drive.canCouple()) return null;
  const card = h('div', { class: 'card', id: 'couple-card' });
  const msg = msgLine();
  const render = () => {
    const on = drive.coupled();
    card.hidden = !on && !signInInfo().on;
    const calNote = on && gcal.isOn() && !isApp() && !drive.renewsPartner()
      ? 'Der Kalender gehört zu einem anderen Google-Konto oder wurde beim Koppeln nicht erlaubt. Dort bleibt ab und zu ein Klick nötig.' : '';
    const btn = on
      ? h('button', { class: 'btn danger', type: 'button', id: 'uncouple', onclick: () => {
        drive.uncouple();
        show('Kopplung gelöst.');
      } }, 'Kopplung lösen')
      : h('button', { class: 'btn primary', type: 'button', id: 'couple' }, 'Dieses Gerät koppeln');
    if (!on) btn.onclick = () => busy(btn, msg, async () => drive.startCoupling());
    msg.show(state.text, state.kind);
    card.replaceChildren(
      h('h3', {}, 'Dauerhaft angemeldet'),
      h('p', { class: 'small' }, on ? 'Gekoppelt: Dieses Gerät meldet sich bei Google selbst an, ohne Klick.' : 'Einmal koppeln, dann meldet sich dieses Gerät bei Google selbst an, ohne Klick.'),
      ...(calNote ? [h('p', { class: 'small muted' }, calNote)] : []),
      ...(on ? [] : [h('p', { class: 'small muted' }, 'Du wechselst kurz zu Google und kommst hierher zurück. Die dauerhafte Freigabe (App-Ordner in Drive, Kalender nur lesen) liegt danach in deinem eigenen Google-Skript.')]),
      h('div', { class: 'row' }, btn), msg);
  };
  render();
  let shown = false;
  const unsub = onOverall(() => update());
  const update = () => {
    if (!card.isConnected && shown) {
      unsub();
      return window.removeEventListener(EVENT, update);
    }
    shown ||= card.isConnected;
    render();
  };
  window.addEventListener(EVENT, update);
  return card;
}
