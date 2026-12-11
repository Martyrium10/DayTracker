// Brücke zur Android-App (Capacitor). Im Browser ist window.Capacitor nicht da,
// dann tun alle Funktionen hier nichts. Bausteine (Plugins) werden über
// window.Capacitor.Plugins angesprochen, damit die Web-App ohne Build-Schritt bleibt.

export const isApp = () => !!window.Capacitor?.isNativePlatform?.();

export const plugin = (name) => (isApp() ? window.Capacitor.Plugins?.[name] || null : null);

/** Farbe der Statusleiste-Symbole an Hell/Dunkel anpassen (DARK = helle Symbole). */
export function systemBars(light) {
  plugin('SystemBars')?.setStyle({ style: light ? 'LIGHT' : 'DARK' }).catch(() => {});
}

export const APP_LATER = 'In der Handy-App kommt die Google-Anmeldung mit dem nächsten Update.';
