package io.github.martyrium10.daytracker;

import android.content.Context;
import android.content.SharedPreferences;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Kurzfassung des Tages für Widgets und Tagesübersicht. Die App (js/widget.js) schreibt sie
 * bei jeder Änderung; sie liegt nur im privaten App-Speicher (kein Backup, kein Netz).
 * Im Widget Abgehaktes wird hier vermerkt und beim nächsten Öffnen von der App übernommen.
 */
final class DayData {

    static final String PREFS = "daywidget";
    static final String EXTRA_HASH = "dt_hash";
    static final int DAY_START_HOUR = 5; // Tageswechsel wie in der App (js/todos.js)

    private DayData() {}

    static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void save(Context c, String json, boolean ongoing, String theme, String appTheme, int alpha) {
        prefs(c).edit().putString("snap", json).putBoolean("ongoing", ongoing).putBoolean("known", true)
            .putString("theme", theme).putString("appTheme", appTheme).putInt("alpha", alpha).apply();
    }

    static boolean ongoing(Context c) {
        SharedPreferences p = prefs(c);
        return p.getBoolean("known", false) && p.getBoolean("ongoing", true);
    }

    static JSONObject snapshot(Context c) {
        String s = prefs(c).getString("snap", null);
        if (s == null) return null;
        try {
            return new JSONObject(s);
        } catch (JSONException e) {
            return null;
        }
    }

    // ---------- Zeit ----------

    /** Tag im Sinne der App (wechselt um 5 Uhr). */
    static LocalDate logicalDay(LocalDateTime now) {
        return now.minusHours(DAY_START_HOUR).toLocalDate();
    }

    /** Minuten seit 0 Uhr des logischen Tages (0–5 Uhr nachts zählt als 24–29 Uhr). */
    static int nowMin(LocalDateTime now) {
        int m = now.getHour() * 60 + now.getMinute();
        return now.getHour() < DAY_START_HOUR ? m + 1440 : m;
    }

    /** „HH:MM“ → Minuten; Zeiten vor 5 Uhr gehören zum Ende des Tages. */
    static int minOf(String t) {
        if (t == null || t.length() < 5) return -1;
        try {
            int h = Integer.parseInt(t.substring(0, 2));
            int m = Integer.parseInt(t.substring(3, 5));
            int v = h * 60 + m;
            return h < DAY_START_HOUR ? v + 1440 : v;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    static int endMin(JSONObject b) {
        int from = minOf(b.optString("from"));
        int to = minOf(b.optString("to"));
        return to <= from ? to + 1440 : to;
    }

    static String longDate(LocalDate d) {
        String s = d.format(DateTimeFormatter.ofPattern("EEEE, d. MMMM", Locale.GERMAN));
        return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    /** Teil der Kurzfassung für den heutigen (logischen) Tag, sonst null. */
    static JSONObject today(Context c, LocalDateTime now) {
        JSONObject snap = snapshot(c);
        if (snap == null) return null;
        String day = logicalDay(now).toString();
        JSONArray days = snap.optJSONArray("days");
        if (days == null) return null;
        for (int i = 0; i < days.length(); i++) {
            JSONObject d = days.optJSONObject(i);
            if (d != null && day.equals(d.optString("day"))) return d;
        }
        return null;
    }

    /**
     * [jetziger Eintrag oder null, nächster Eintrag oder null]. Zeitblöcke und Kalendertermine (ohne ganztägige);
     * Termine tragen "cal": true. Laufen ein Block und ein Termin gleichzeitig, gilt der Block.
     */
    static JSONObject[] nowNext(JSONObject day, LocalDateTime now) {
        JSONObject cur = null;
        JSONObject next = null;
        if (day == null) return new JSONObject[] { null, null };
        int n = nowMin(now);
        long nowMs = now.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        for (JSONObject b : timed(day)) {
            int from = minOf(b.optString("from"));
            if (from < 0) continue;
            boolean cal = b.optBoolean("cal");
            // Termine über Beginn/Ende als Zeitpunkt (stimmt auch über Mitternacht oder mehrere Tage)
            boolean calTimes = cal && b.has("startMs");
            boolean running = calTimes ? b.optLong("startMs") <= nowMs && b.optLong("endMs") > nowMs
                : cal ? from <= n && b.optLong("endMs") > nowMs : from <= n && n < endMin(b);
            boolean later = calTimes ? b.optLong("startMs") > nowMs : from > n;
            if (running) {
                if (cur == null || (cur.optBoolean("cal") && !cal)) cur = b;
            } else if (later && (next == null || from < minOf(next.optString("from"))
                || (from == minOf(next.optString("from")) && next.optBoolean("cal") && !cal))) next = b;
        }
        return new JSONObject[] { cur, next };
    }

    /** Zeitblöcke und Termine mit Uhrzeit eines Tages (Termine mit "cal": true markiert). */
    static java.util.List<JSONObject> timed(JSONObject day) {
        java.util.List<JSONObject> out = new java.util.ArrayList<>();
        JSONArray blocks = day.optJSONArray("blocks");
        for (int i = 0; blocks != null && i < blocks.length(); i++) {
            JSONObject b = blocks.optJSONObject(i);
            if (b != null) out.add(b);
        }
        JSONArray ev = day.optJSONArray("events");
        for (int i = 0; ev != null && i < ev.length(); i++) {
            JSONObject e = ev.optJSONObject(i);
            if (e == null || e.optBoolean("allDay")) continue;
            try {
                out.add(new JSONObject(e.toString()).put("cal", true));
            } catch (JSONException x) {
                // ungültiger Eintrag: weglassen
            }
        }
        return out;
    }

    /** Nächster Zeitpunkt, an dem sich die Anzeige ändert (Blockgrenze, Terminende, Tageswechsel). */
    static long nextChange(Context c, LocalDateTime now) {
        ZoneId z = ZoneId.systemDefault();
        LocalDate ld = logicalDay(now);
        long nowMs = now.atZone(z).toInstant().toEpochMilli();
        long best = ld.plusDays(1).atTime(DAY_START_HOUR, 0).atZone(z).toInstant().toEpochMilli();
        JSONObject day = today(c, now);
        if (day == null) return best;
        long base = ld.atStartOfDay(z).toInstant().toEpochMilli();
        int n = nowMin(now);
        JSONArray blocks = day.optJSONArray("blocks");
        for (int i = 0; blocks != null && i < blocks.length(); i++) {
            JSONObject b = blocks.optJSONObject(i);
            if (b == null) continue;
            int from = minOf(b.optString("from"));
            if (from < 0) continue;
            for (int m : new int[] { from, endMin(b) }) {
                if (m > n) best = Math.min(best, base + m * 60_000L);
            }
        }
        JSONArray ev = day.optJSONArray("events");
        for (int i = 0; ev != null && i < ev.length(); i++) {
            JSONObject e = ev.optJSONObject(i);
            long end = e == null ? 0 : e.optLong("endMs");
            if (end > nowMs) best = Math.min(best, end);
            // Beginn eines Termins (Tagesübersicht wechselt dann auf „Termin“)
            long start = e == null || e.optBoolean("allDay") ? 0 : e.optLong("startMs");
            if (start > nowMs) best = Math.min(best, start);
        }
        return best;
    }

    // ---------- Abhaken im Widget ----------

    /** Abhaken bzw. wieder öffnen: Kurzfassung sofort ändern, Aktion für die App merken. */
    static synchronized void toggle(Context c, String kind, String day, String id) {
        JSONObject snap = snapshot(c);
        if (snap == null || id == null) return;
        boolean done = !isDone(snap, kind, day, id);
        try {
            JSONArray days = snap.optJSONArray("days");
            for (int i = 0; days != null && i < days.length(); i++) {
                JSONObject d = days.getJSONObject(i);
                if (day != null && !day.equals(d.optString("day"))) continue;
                setDone(d.optJSONArray("goal".equals(kind) ? "goals" : "todos"), id, done);
            }
            if ("todo".equals(kind)) setDone(snap.optJSONArray("all"), id, done);
            JSONArray actions = new JSONArray(prefs(c).getString("actions", "[]"));
            JSONArray out = new JSONArray();
            for (int i = 0; i < actions.length(); i++) {
                JSONObject a = actions.getJSONObject(i);
                if (!(kind.equals(a.optString("kind")) && id.equals(a.optString("id")))) out.put(a);
            }
            out.put(new JSONObject().put("kind", kind).put("id", id).put("day", day).put("done", done).put("at", System.currentTimeMillis()));
            prefs(c).edit().putString("snap", snap.toString()).putString("actions", out.toString()).apply();
        } catch (JSONException e) {
            // Kurzfassung kaputt: nichts tun, die App schreibt sie beim nächsten Öffnen neu
        }
    }

    private static boolean isDone(JSONObject snap, String kind, String day, String id) {
        if ("todo".equals(kind)) {
            JSONObject t = find(snap.optJSONArray("all"), id);
            if (t != null) return t.optBoolean("done");
        }
        JSONArray days = snap.optJSONArray("days");
        for (int i = 0; days != null && i < days.length(); i++) {
            JSONObject d = days.optJSONObject(i);
            if (d == null || (day != null && !day.equals(d.optString("day")))) continue;
            JSONObject x = find(d.optJSONArray("goal".equals(kind) ? "goals" : "todos"), id);
            if (x != null) return x.optBoolean("done");
        }
        return false;
    }

    private static JSONObject find(JSONArray arr, String id) {
        for (int i = 0; arr != null && i < arr.length(); i++) {
            JSONObject x = arr.optJSONObject(i);
            if (x != null && id.equals(x.optString("id"))) return x;
        }
        return null;
    }

    private static void setDone(JSONArray arr, String id, boolean done) throws JSONException {
        JSONObject x = find(arr, id);
        if (x != null) x.put("done", done);
    }

    /** Gemerkte Aktionen an die App geben und leeren. */
    static synchronized JSONArray takeActions(Context c) {
        JSONArray a;
        try {
            a = new JSONArray(prefs(c).getString("actions", "[]"));
        } catch (JSONException e) {
            a = new JSONArray();
        }
        prefs(c).edit().remove("actions").apply();
        return a;
    }

    /** Hängen noch Aktionen, die die App nicht kennt? Dann deren Haken über die neue Kurzfassung legen. */
    static synchronized String mergePending(Context c, String json) {
        try {
            JSONArray actions = new JSONArray(prefs(c).getString("actions", "[]"));
            if (actions.length() == 0) return json;
            JSONObject snap = new JSONObject(json);
            for (int i = 0; i < actions.length(); i++) {
                JSONObject a = actions.getJSONObject(i);
                String kind = a.optString("kind");
                String id = a.optString("id");
                boolean done = a.optBoolean("done");
                JSONArray days = snap.optJSONArray("days");
                for (int k = 0; days != null && k < days.length(); k++) {
                    setDone(days.getJSONObject(k).optJSONArray("goal".equals(kind) ? "goals" : "todos"), id, done);
                }
                if ("todo".equals(kind)) setDone(snap.optJSONArray("all"), id, done);
            }
            return snap.toString();
        } catch (JSONException e) {
            return json;
        }
    }
}
