package io.github.martyrium10.daytracker;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Build;

/**
 * Farben der Widgets. Wahl in der App (Einstellungen → Widgets): wie die App, wie das System,
 * hell, dunkel oder Material You (Farben vom Hintergrundbild, ab Android 12).
 * Dazu die Deckkraft des Hintergrunds (0 = ganz durchsichtig, 100 = deckend).
 */
final class WidgetTheme {

    final int bg;
    final int text;
    final int muted;
    final int accent;
    final int line;
    final int cal;
    final int alpha; // 0–255 für den Hintergrund

    private WidgetTheme(int bg, int text, int muted, int accent, int line, int cal, int alpha) {
        this.bg = bg;
        this.text = text;
        this.muted = muted;
        this.accent = accent;
        this.line = line;
        this.cal = cal;
        this.alpha = alpha;
    }

    static WidgetTheme get(Context c) {
        SharedPreferences p = DayData.prefs(c);
        String mode = p.getString("theme", "app");
        int pct = Math.max(0, Math.min(100, p.getInt("alpha", 100)));
        int a = Math.round(pct * 2.55f);
        boolean sysDark = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        boolean dark;
        switch (mode) {
            case "hell": dark = false; break;
            case "dunkel": dark = true; break;
            case "system":
            case "you": dark = sysDark; break;
            default: dark = !"light".equals(p.getString("appTheme", "dark")); // wie die App
        }
        if ("you".equals(mode) && Build.VERSION.SDK_INT >= 31) {
            return dark
                ? new WidgetTheme(c.getColor(android.R.color.system_neutral1_900), c.getColor(android.R.color.system_neutral1_50),
                    c.getColor(android.R.color.system_neutral2_300), c.getColor(android.R.color.system_accent1_200),
                    c.getColor(android.R.color.system_neutral2_700), c.getColor(android.R.color.system_accent3_200), a)
                : new WidgetTheme(c.getColor(android.R.color.system_accent1_50), c.getColor(android.R.color.system_neutral1_900),
                    c.getColor(android.R.color.system_neutral2_600), c.getColor(android.R.color.system_accent1_600),
                    c.getColor(android.R.color.system_accent1_100), c.getColor(android.R.color.system_accent3_600), a);
        }
        return dark
            ? new WidgetTheme(0xFF1C1B21, 0xFFECEAF0, 0xFF9A95A3, 0xFFA37BF5, 0xFF3A3542, 0xFF3B9EF5, a)
            : new WidgetTheme(0xFFF7F4FC, 0xFF1E1B24, 0xFF6E6878, 0xFF7C4FD6, 0xFFDDD6E8, 0xFF1F78C8, a);
    }
}
