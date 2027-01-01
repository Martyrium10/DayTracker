// Schalter „Automatisch anmelden und abgleichen“ (Einstellungen → Sync), pro Gerät.
// Gilt für den Abgleich (Drive) und den Google-Kalender zusammen. Aus = Google wird nur noch nach einem Klick
// gefragt: kein Anmeldefenster, kein Abgleich und keine Termine von selbst.

const KEY = 'dt_autoSync'; // „aus“ = nur per Klick
export const AUTO_EVENT = 'dt-auto';

localStorage.removeItem('dt_calAuto'); // früher eigener Schalter für den Kalender

export const autoOn = () => localStorage.getItem(KEY) !== 'aus';
export function setAuto(on) {
  if (on) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, 'aus');
  window.dispatchEvent(new Event(AUTO_EVENT));
}
