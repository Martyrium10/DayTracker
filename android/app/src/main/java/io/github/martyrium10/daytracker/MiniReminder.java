package io.github.martyrium10.daytracker;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Erinnerungen an Routinen (js/mini.js): jede hat ihre eigene Uhrzeit und Wochentage.
 * Gleiche Uhrzeit = eine gemeinsame Benachrichtigung. Es gibt immer nur einen Wecker für den nächsten
 * Zeitpunkt; danach plant sich der Baustein selbst weiter, auch wenn die App lange nicht geöffnet wird.
 * Abgehaktes wird vermerkt und beim nächsten Öffnen von der App übernommen.
 * Der Tag wechselt nachts (DayData.DAY_START_HOUR): 0:30 Uhr gehört noch zum Vortag.
 */
final class MiniReminder {

    static final String PREFS = "minireminder";
    static final String CHANNEL = "kleine";
    static final int NOTIF_BASE = 4000; // + Minute des Tages (0–1439)
    static final int LATER_MIN = 30;
    /** Verpasst (Handy aus, Uhrzeit umgestellt): so lange danach noch zeigen. */
    static final int CATCH_UP_MIN = 120;

    private MiniReminder() {}

    static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------- Daten ----------

    /** items: [{ id, name, time "HH:MM", days [0–6, 0 = Mo], since "JJJJ-MM-TT",
     * goal (Wochenziel, 0 = jeden Tag), ticked [Tage dieser Woche mit Haken] }]; done: IDs, die am Tag day schon abgehakt sind. */
    static synchronized void configure(Context c, String items, String day, String done) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit().putString("items", items).putString("doneDay", day);
        // Haken, die die App noch nicht abgeholt hat, nicht verlieren
        Set<String> ids = new HashSet<>(strings(array(done)));
        JSONArray actions = array(p.getString("actions", "[]"));
        for (int i = 0; i < actions.length(); i++) {
            JSONObject a = actions.optJSONObject(i);
            if (a != null && day.equals(a.optString("day"))) ids.addAll(strings(a.optJSONArray("ids")));
        }
        e.putStringSet("done", ids);
        // Neu eingerichtet: nichts nachholen, was heute schon vorbei war
        if (!p.contains("last")) e.putLong("last", System.currentTimeMillis());
        e.apply();
        tidy(c);
        run(c);
    }

    static synchronized String takeActions(Context c) {
        String a = prefs(c).getString("actions", "[]");
        prefs(c).edit().remove("actions").apply();
        return a;
    }

    private static JSONArray array(String s) {
        try {
            return new JSONArray(s);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static List<String> strings(JSONArray a) {
        List<String> out = new ArrayList<>();
        for (int i = 0; a != null && i < a.length(); i++) out.add(a.optString(i));
        return out;
    }

    /** Offene Gewohnheiten eines Tages, die an diese Uhrzeit erinnern. */
    static List<JSONObject> open(Context c, LocalDate day, String time) {
        SharedPreferences p = prefs(c);
        Set<String> done = day.toString().equals(p.getString("doneDay", "")) ? p.getStringSet("done", new HashSet<>()) : new HashSet<>();
        List<JSONObject> out = new ArrayList<>();
        JSONArray items = array(p.getString("items", "[]"));
        for (int i = 0; i < items.length(); i++) {
            JSONObject x = items.optJSONObject(i);
            if (x == null || !time.equals(x.optString("time")) || done.contains(x.optString("id"))) continue;
            if (x.optString("since").compareTo(day.toString()) > 0) continue; // gilt erst später
            if (goalReached(p, x, day)) continue;
            JSONArray days = x.optJSONArray("days");
            for (int k = 0; days != null && k < days.length(); k++) {
                if (days.optInt(k, -1) == day.getDayOfWeek().getValue() - 1) {
                    out.add(x);
                    break;
                }
            }
        }
        return out;
    }

    /** Wochenziel in der Woche (Mo–So) von day erreicht? Zählt auch Haken, die die App noch nicht abgeholt hat. */
    private static boolean goalReached(SharedPreferences p, JSONObject x, LocalDate day) {
        int goal = x.optInt("goal");
        if (goal <= 0) return false;
        Set<String> ticked = new HashSet<>(strings(x.optJSONArray("ticked")));
        JSONArray actions = array(p.getString("actions", "[]"));
        for (int i = 0; i < actions.length(); i++) {
            JSONObject a = actions.optJSONObject(i);
            if (a != null && strings(a.optJSONArray("ids")).contains(x.optString("id"))) ticked.add(a.optString("day"));
        }
        LocalDate monday = day.minusDays(day.getDayOfWeek().getValue() - 1);
        int n = 0;
        for (int i = 0; i < 7; i++) if (ticked.contains(monday.plusDays(i).toString())) n++;
        return n >= goal;
    }

    private static Set<String> times(Context c) {
        Set<String> out = new TreeSet<>();
        JSONArray items = array(prefs(c).getString("items", "[]"));
        for (int i = 0; i < items.length(); i++) {
            String t = items.optJSONObject(i) == null ? "" : items.optJSONObject(i).optString("time");
            if (DayData.minOf(t) >= 0) out.add(t);
        }
        return out;
    }

    // ---------- Zeiten ----------

    /** Zeitpunkt der Erinnerung: Uhrzeiten vor dem Tageswechsel gehören zur Nacht nach dem Tag. */
    static LocalDateTime at(LocalDate day, String time) {
        int m = DayData.minOf(time);
        return day.plusDays(m / 1440).atTime(m % 1440 / 60, m % 60);
    }

    private static long ms(LocalDateTime t) {
        return t.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private static String laterKey(LocalDate day, String time) {
        return "later:" + day + ":" + time;
    }

    /** Fälliges zeigen und den nächsten Wecker stellen. */
    static synchronized void run(Context c) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit();
        LocalDateTime now = LocalDateTime.now();
        long nowMs = ms(now);
        long last = Math.min(nowMs, Math.max(p.getLong("last", nowMs), nowMs - CATCH_UP_MIN * 60_000L));
        LocalDate today = DayData.logicalDay(now);
        for (String t : times(c)) {
            long due = ms(at(today, t));
            if (due > last && due <= nowMs) show(c, today, t, true);
        }
        long next = Long.MAX_VALUE;
        // „In 30 Min.“
        for (String key : p.getAll().keySet()) {
            if (!key.startsWith("later:")) continue;
            long due = p.getLong(key, 0);
            LocalDate day = LocalDate.parse(key.substring(6, 16));
            if (due > nowMs) {
                next = Math.min(next, due);
                continue;
            }
            e.remove(key);
            if (day.equals(today)) show(c, day, key.substring(17), true);
        }
        for (String t : times(c)) {
            for (int i = 0; i <= 40; i++) { // auch Gewohnheiten, die erst in ein paar Wochen gelten
                LocalDate day = today.plusDays(i);
                long due = ms(at(day, t));
                if (due > nowMs && !open(c, day, t).isEmpty()) {
                    next = Math.min(next, due);
                    break;
                }
            }
        }
        e.putLong("last", nowMs).apply();

        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        PendingIntent alarm = PendingIntent.getBroadcast(c, 0, new Intent(c, MiniReceiver.class).setAction(MiniReceiver.ACTION_ALARM),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (next == Long.MAX_VALUE) {
            am.cancel(alarm);
            return;
        }
        try {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
        } catch (SecurityException x) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarm);
        }
    }

    // ---------- Knöpfe ----------

    /** „Erledigt“: alles Offene dieser Uhrzeit abhaken. */
    static synchronized void done(Context c, String day, String time) {
        SharedPreferences p = prefs(c);
        JSONArray ids = new JSONArray();
        for (JSONObject x : open(c, LocalDate.parse(day), time)) ids.put(x.optString("id"));
        cancel(c, time);
        if (ids.length() == 0) return;
        JSONArray actions = array(p.getString("actions", "[]"));
        try {
            actions.put(new JSONObject().put("day", day).put("ids", ids));
        } catch (JSONException e) {
            return;
        }
        Set<String> done = day.equals(p.getString("doneDay", "")) ? new HashSet<>(p.getStringSet("done", new HashSet<>())) : new HashSet<>();
        done.addAll(strings(ids));
        p.edit().putString("actions", actions.toString()).putString("doneDay", day).putStringSet("done", done)
            .remove(laterKey(LocalDate.parse(day), time)).apply();
    }

    static synchronized void later(Context c, String day, String time) {
        cancel(c, time);
        prefs(c).edit().putLong(laterKey(LocalDate.parse(day), time), System.currentTimeMillis() + LATER_MIN * 60_000L).apply();
        run(c);
    }

    // ---------- Zeigen ----------

    private static int notifId(String time) {
        return NOTIF_BASE + DayData.minOf(time) % 1440;
    }

    private static void cancel(Context c, String time) {
        c.getSystemService(NotificationManager.class).cancel(notifId(time));
    }

    /** Sichtbare Erinnerungen anpassen, wenn in der App abgehakt, geändert oder gelöscht wurde. */
    private static void tidy(Context c) {
        LocalDate today = DayData.logicalDay(LocalDateTime.now());
        for (android.service.notification.StatusBarNotification n : c.getSystemService(NotificationManager.class).getActiveNotifications()) {
            int m = n.getId() - NOTIF_BASE;
            if (m < 0 || m >= 1440) continue;
            show(c, today, String.format(java.util.Locale.ROOT, "%02d:%02d", m / 60, m % 60), false);
        }
    }

    private static PendingIntent action(Context c, String action, LocalDate day, String time) {
        Intent i = new Intent(c, MiniReceiver.class).setAction(action).setData(Uri.parse("daytracker://mini/" + day + "/" + time))
            .putExtra("day", day.toString()).putExtra("time", time);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** alert: melden; sonst nur den Text einer schon sichtbaren Erinnerung ändern. Ist nichts offen, verschwindet sie. */
    private static void show(Context c, LocalDate day, String time, boolean alert) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        List<JSONObject> open = open(c, day, time);
        if (open.isEmpty()) {
            nm.cancel(notifId(time));
            return;
        }
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, c.getString(R.string.mini_channel), NotificationManager.IMPORTANCE_HIGH));
        List<String> names = new ArrayList<>();
        for (JSONObject x : open) names.add(x.optString("name"));
        boolean one = names.size() == 1;
        String text = one ? c.getString(R.string.mini_one) : String.join(" · ", names);
        Notification n = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_daytracker)
            .setColor(0xFFA37BF5)
            .setContentTitle(one ? names.get(0) : c.getString(R.string.mini_many, names.size()))
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setOnlyAlertOnce(!alert)
            .setTimeoutAfter(Math.max(60_000L, ms(day.plusDays(1).atTime(DayData.DAY_START_HOUR, 0)) - System.currentTimeMillis()))
            .setContentIntent(WidgetRender.open(c, "#heute"))
            .addAction(new Notification.Action.Builder(null, c.getString(one ? R.string.mini_done : R.string.mini_done_all),
                action(c, MiniReceiver.ACTION_DONE, day, time)).build())
            .addAction(new Notification.Action.Builder(null, c.getString(R.string.mini_later, LATER_MIN),
                action(c, MiniReceiver.ACTION_LATER, day, time)).build())
            .build();
        try {
            nm.notify(notifId(time), n);
        } catch (SecurityException e) {
            // keine Erlaubnis für Benachrichtigungen
        }
    }
}
