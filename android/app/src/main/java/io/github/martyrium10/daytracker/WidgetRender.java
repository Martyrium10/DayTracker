package io.github.martyrium10.daytracker;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.StrikethroughSpan;
import android.view.View;
import android.widget.RemoteViews;
import java.time.LocalDateTime;
import org.json.JSONArray;
import org.json.JSONObject;

/** Zeichnet Widgets und Tagesübersicht aus der Kurzfassung und plant die nächste Aktualisierung. */
final class WidgetRender {

    static final String CHANNEL = "tagesuebersicht";
    static final int NOTIF_ID = 3000;
    static final int ACCENT = 0xFFA37BF5;

    private WidgetRender() {}

    /** Alles neu zeichnen: beide Widgets, Tagesübersicht, nächster Wecker. */
    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, TodayWidget.class))) today(c, m, id);
        int[] todoIds = m.getAppWidgetIds(new ComponentName(c, TodosWidget.class));
        for (int id : todoIds) todos(c, m, id);
        if (todoIds.length > 0) m.notifyAppWidgetViewDataChanged(todoIds, R.id.wg_list);
        notification(c);
        scheduleNext(c);
    }

    // ---------- Intents ----------

    /** Öffnet die App an einer Stelle (#hash). */
    static PendingIntent open(Context c, String hash) {
        Intent i = new Intent(c, MainActivity.class)
            .setData(Uri.parse("daytracker://open/" + Uri.encode(hash)))
            .putExtra(DayData.EXTRA_HASH, hash)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Abhaken ohne die App zu öffnen. */
    static PendingIntent toggle(Context c, String kind, String day, String id) {
        Intent i = new Intent(c, WidgetReceiver.class)
            .setAction(WidgetReceiver.ACTION_TOGGLE)
            .setData(Uri.parse("daytracker://toggle/" + kind + "/" + day + "/" + Uri.encode(id)))
            .putExtra("kind", kind)
            .putExtra("day", day)
            .putExtra("id", id);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static PendingIntent broadcast(Context c, String action) {
        Intent i = new Intent(c, WidgetReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static CharSequence strike(String s, boolean on) {
        if (!on) return s;
        SpannableString sp = new SpannableString(s);
        sp.setSpan(new StrikethroughSpan(), 0, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return sp;
    }

    /** Hintergrund (Farbe + Deckkraft) und Titel nach dem gewählten Farbthema. */
    static void frame(RemoteViews v, WidgetTheme t) {
        v.setInt(R.id.wg_bg, "setColorFilter", t.bg);
        v.setInt(R.id.wg_bg, "setImageAlpha", t.alpha);
        v.setTextColor(R.id.wg_title, t.text);
    }

    /** Runder Haken in Themenfarbe (offen = gedämpft, erledigt = Akzent). */
    static void tintCheck(RemoteViews r, int id, boolean done, WidgetTheme t) {
        r.setImageViewResource(id, done ? R.drawable.wg_check_on : R.drawable.wg_check_off);
        r.setInt(id, "setColorFilter", done ? t.accent : t.muted);
    }

    static String range(JSONObject b) {
        return b.optString("from") + "–" + b.optString("to");
    }

    // ---------- Widget „Heute“ ----------

    /** Höhe und Breite des Widgets in dp (Hochformat: Breite = MIN_WIDTH, Höhe = MAX_HEIGHT). */
    private static int heightDp(AppWidgetManager m, int id) {
        Bundle o = m.getAppWidgetOptions(id);
        int h = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return h <= 0 ? 330 : h;
    }

    private static int widthDp(AppWidgetManager m, int id) {
        Bundle o = m.getAppWidgetOptions(id);
        int w = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        return (w <= 0 ? 300 : w) - 24;
    }

    static final int ROW_DP = 30;
    static final int SECTION_DP = 24;
    static final int MIN_CAL_DP = 110; // so viel Kalender soll mindestens bleiben

    static void today(Context c, AppWidgetManager m, int widgetId) {
        LocalDateTime now = LocalDateTime.now();
        WidgetTheme th = WidgetTheme.get(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
        frame(v, th);
        JSONObject snap0 = DayData.snapshot(c);
        boolean demo = snap0 != null && snap0.optBoolean("demo");
        v.setTextViewText(R.id.wg_title, (demo ? "Beispiel · " : "") + DayData.longDate(DayData.logicalDay(now)));
        v.setOnClickPendingIntent(R.id.wg_title, open(c, "#heute"));
        v.setOnClickPendingIntent(R.id.wg_root, open(c, "#heute"));
        v.removeAllViews(R.id.wg_rows);
        JSONObject day = DayData.today(c, now);
        String dayId = DayData.snapshot(c) == null ? null : DayData.logicalDay(now).toString();
        if (day == null) {
            v.setViewVisibility(R.id.wg_timeline, android.view.View.GONE);
            v.addView(R.id.wg_rows, text(c, dayId == null ? c.getString(R.string.wg_empty) : "Für heute ist noch nichts geplant.", "#heute", th));
            m.updateAppWidget(widgetId, v);
            return;
        }

        // Reihenfolge: Ziele → To-dos für heute → Kalender senkrecht (Rest der Höhe)
        JSONArray blocks = day.optJSONArray("blocks");
        JSONArray ev = day.optJSONArray("events");
        boolean hasCal = (blocks != null && blocks.length() > 0) || (ev != null && ev.length() > 0);
        int free = heightDp(m, widgetId) - 18 - 26; // Ränder, Kopf
        int forRows = hasCal ? Math.max(ROW_DP * 2 + SECTION_DP, free - MIN_CAL_DP) : free;
        int used = 0;

        // Ziele: auch abgehakte (durchgestrichen); in der Tagesübersicht nur offene
        JSONArray goals = day.optJSONArray("goals");
        if (goals == null) goals = new JSONArray();
        JSONArray todos = day.optJSONArray("todos");
        int total = todos == null ? 0 : todos.length();
        JSONArray openTodos = open(todos);
        if (goals.length() > 0 && forRows - used >= SECTION_DP + ROW_DP) {
            v.addView(R.id.wg_rows, section(c, "Ziele", th));
            used += SECTION_DP;
            for (int i = 0; i < goals.length() && forRows - used >= ROW_DP; i++, used += ROW_DP) {
                v.addView(R.id.wg_rows, check(c, goals.optJSONObject(i), "goal", dayId, "#heute", th));
            }
        }
        if (total > 0 && forRows - used >= SECTION_DP + ROW_DP) {
            v.addView(R.id.wg_rows, section(c, "To-dos  " + (total - openTodos.length()) + "/" + total, th));
            used += SECTION_DP;
            int shown = 0;
            for (int i = 0; i < openTodos.length(); i++, shown++) {
                boolean last = i == openTodos.length() - 1;
                if (forRows - used < ROW_DP * (last ? 1 : 2)) break; // Platz für „+ N weitere“ lassen
                JSONObject t = openTodos.optJSONObject(i);
                v.addView(R.id.wg_rows, check(c, t, "todo", dayId, "#todos/aktiv/alle/!" + t.optString("id"), th));
                used += ROW_DP;
            }
            if (shown < openTodos.length()) {
                v.addView(R.id.wg_rows, text(c, "+ " + (openTodos.length() - shown) + " weitere", "#heute", th));
                used += ROW_DP;
            } else if (openTodos.length() == 0) {
                v.addView(R.id.wg_rows, text(c, "Alles erledigt.", "#heute", th));
                used += ROW_DP;
            }
        }

        int calDp = free - used - 6;
        if (hasCal && calDp >= 60) {
            v.setViewVisibility(R.id.wg_timeline, android.view.View.VISIBLE);
            v.setViewVisibility(R.id.wg_fill, android.view.View.GONE);
            v.setImageViewBitmap(R.id.wg_timeline, Timeline.draw(c, day, now, widthDp(m, widgetId), calDp, th));
            v.setOnClickPendingIntent(R.id.wg_timeline, open(c, "#heute"));
        } else {
            v.setViewVisibility(R.id.wg_timeline, android.view.View.GONE);
            v.setViewVisibility(R.id.wg_fill, android.view.View.VISIBLE);
        }
        if (!hasCal && goals.length() == 0 && total == 0) {
            v.addView(R.id.wg_rows, text(c, "Für heute ist noch nichts geplant.", "#heute", th));
        }
        m.updateAppWidget(widgetId, v);
    }

    /** Nur nicht Erledigtes. */
    static JSONArray open(JSONArray arr) {
        JSONArray out = new JSONArray();
        for (int i = 0; arr != null && i < arr.length(); i++) {
            JSONObject x = arr.optJSONObject(i);
            if (x != null && !x.optBoolean("done")) out.put(x);
        }
        return out;
    }

    private static RemoteViews section(Context c, String label, WidgetTheme th) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_section);
        r.setTextViewText(R.id.wg_text, label);
        r.setTextColor(R.id.wg_text, th.accent);
        return r;
    }

    private static RemoteViews text(Context c, String s, String hash, WidgetTheme th) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
        r.setTextColor(R.id.wg_text, th.muted);
        r.setViewVisibility(R.id.wg_check, View.GONE);
        r.setTextViewText(R.id.wg_text, s);
        r.setFloat(R.id.wg_text, "setAlpha", 0.7f);
        r.setOnClickPendingIntent(R.id.wg_row, open(c, hash));
        return r;
    }

    private static RemoteViews check(Context c, JSONObject x, String kind, String day, String hash, WidgetTheme th) {
        boolean done = x.optBoolean("done");
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
        tintCheck(r, R.id.wg_check, done, th);
        r.setTextColor(R.id.wg_text, th.text);
        r.setTextViewText(R.id.wg_text, strike(x.optString("title"), done));
        r.setFloat(R.id.wg_text, "setAlpha", done ? 0.5f : 1f);
        r.setOnClickPendingIntent(R.id.wg_check, toggle(c, kind, day, x.optString("id")));
        r.setOnClickPendingIntent(R.id.wg_text, open(c, hash));
        return r;
    }

    // ---------- Widget „To-dos“ ----------

    static void todos(Context c, AppWidgetManager m, int widgetId) {
        WidgetTheme th = WidgetTheme.get(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_todos);
        frame(v, th);
        v.setTextColor(R.id.wg_empty, th.muted);
        JSONObject snap = DayData.snapshot(c);
        JSONArray all = snap == null ? null : snap.optJSONArray("all");
        int open = 0;
        for (int i = 0; all != null && i < all.length(); i++) if (!all.optJSONObject(i).optBoolean("done")) open++;
        v.setTextViewText(R.id.wg_title, (snap == null ? "To-dos" : "To-dos  " + open) + (snap != null && snap.optBoolean("demo") ? "  · Beispiel" : ""));
        v.setOnClickPendingIntent(R.id.wg_title, open(c, "#todos"));
        Intent svc = new Intent(c, TodosWidgetService.class)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
        v.setRemoteAdapter(R.id.wg_list, svc);
        v.setEmptyView(R.id.wg_list, R.id.wg_empty);
        if (snap == null) v.setTextViewText(R.id.wg_empty, c.getString(R.string.wg_empty));
        Intent tpl = new Intent(c, WidgetActionActivity.class);
        v.setPendingIntentTemplate(R.id.wg_list,
            PendingIntent.getActivity(c, 1, tpl, PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        m.updateAppWidget(widgetId, v);
    }

    // ---------- Tagesübersicht (Benachrichtigung) ----------

    static void notification(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (!DayData.ongoing(c) || !nm.areNotificationsEnabled()) {
            nm.cancel(NOTIF_ID);
            return;
        }
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.wg_channel), NotificationManager.IMPORTANCE_LOW);
        ch.setDescription(c.getString(R.string.wg_channel_desc));
        ch.setShowBadge(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);

        LocalDateTime now = LocalDateTime.now();
        JSONObject day = DayData.today(c, now);
        JSONObject[] nn = DayData.nowNext(day, now);
        String title;
        String text;
        RemoteViews small = head(c, day, nn, now);
        RemoteViews big = new RemoteViews(c.getPackageName(), R.layout.notif_big);
        fillHead(c, big, day, nn, now);
        if (nn[0] != null) {
            title = name(nn[0]) + " · bis " + nn[0].optString("to");
            text = nn[1] != null ? "Danach " + nn[1].optString("from") + " " + name(nn[1]) : "Danach nichts geplant";
        } else {
            title = nn[1] != null ? "Als Nächstes " + nn[1].optString("from") + " " + name(nn[1]) : "Nichts geplant";
            text = day == null ? "Für heute ist noch nichts geplant." : "";
        }
        big.removeAllViews(R.id.nt_rows);
        if (day != null) {
            String dayId = day.optString("day");
            int left = 7; // Platz in der aufgeklappten Benachrichtigung
            String cal = calLine(day, nn, now);
            if (cal != null) {
                RemoteViews sec = new RemoteViews(c.getPackageName(), R.layout.notif_cal);
                sec.setTextViewText(R.id.nt_text, cal);
                big.addView(R.id.nt_rows, sec);
                left--;
            }
            JSONArray goals = open(day.optJSONArray("goals"));
            JSONArray todos = open(day.optJSONArray("todos"));
            left = rows(c, big, "Ziele", goals, "goal", dayId, left);
            rows(c, big, "To-dos", todos, "todo", dayId, left);
            if (goals.length() == 0 && todos.length() == 0) {
                RemoteViews sec = new RemoteViews(c.getPackageName(), R.layout.notif_section);
                sec.setTextViewText(R.id.nt_text, "Ziele und To-dos für heute: alles erledigt");
                big.addView(R.id.nt_rows, sec);
            }
        }
        Notification n = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_daytracker)
            .setColor(ACCENT)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new Notification.DecoratedCustomViewStyle())
            .setCustomContentView(small)
            .setCustomBigContentView(big)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_STATUS)
            .setContentIntent(open(c, "#heute"))
            // Seit Android 14 lässt sich jede Benachrichtigung wegwischen: dann gleich wieder zeigen.
            .setDeleteIntent(broadcast(c, WidgetReceiver.ACTION_REPOST))
            .build();
        try {
            nm.notify(NOTIF_ID, n);
        } catch (SecurityException e) {
            // keine Erlaubnis für Benachrichtigungen
        }
    }

    private static RemoteViews head(Context c, JSONObject day, JSONObject[] nn, LocalDateTime now) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.notif_head);
        fillHead(c, r, day, nn, now);
        return r;
    }

    /** Titel; Kalendertermine mit Kalender-Zeichen, damit man sie von Zeitblöcken unterscheidet. */
    private static String name(JSONObject b) {
        return (b.optBoolean("cal") ? "\uD83D\uDCC5 " : "") + b.optString("title");
    }

    /** Eine Zeile „Termine: …“ mit den übrigen Terminen von heute (ganztägige zuerst), sonst null. */
    private static String calLine(JSONObject day, JSONObject[] nn, LocalDateTime now) {
        JSONArray ev = day.optJSONArray("events");
        if (ev == null || ev.length() == 0) return null;
        long nowMs = now.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli();
        java.util.List<String> parts = new java.util.ArrayList<>();
        int allDay = 0; // ganztägige vorne
        for (int i = 0; i < ev.length(); i++) {
            JSONObject e = ev.optJSONObject(i);
            if (e == null) continue;
            if (e.optBoolean("allDay")) {
                parts.add(allDay++, e.optString("title") + " (ganztägig)");
                continue;
            }
            if (e.optLong("endMs") <= nowMs) continue; // schon vorbei
            if (same(e, nn[0]) || same(e, nn[1])) continue; // steht schon oben
            parts.add(e.optString("from") + " " + e.optString("title"));
        }
        String s = String.join(", ", parts);
        return s.isEmpty() ? null : "Termine: " + s;
    }

    private static boolean same(JSONObject e, JSONObject b) {
        return b != null && b.optBoolean("cal") && e.optString("title").equals(b.optString("title"))
            && e.optString("from").equals(b.optString("from"));
    }

    /** Kopf: „Jetzt Training … bis 10:30“ + Fortschritt, darunter der nächste Block. */
    private static void fillHead(Context c, RemoteViews r, JSONObject day, JSONObject[] nn, LocalDateTime now) {
        JSONObject cur = nn[0];
        JSONObject next = nn[1];
        // Beschriftung blau bei einem Kalendertermin, sonst lila (wie in der App)
        JSONObject shown = cur != null ? cur : next;
        r.setTextColor(R.id.nt_label, c.getColor(shown != null && shown.optBoolean("cal") ? R.color.wg_cal : R.color.wg_accent));
        if (cur != null) {
            int from = DayData.minOf(cur.optString("from"));
            int to = DayData.endMin(cur);
            int prog = (int) Math.round(1000.0 * (DayData.nowMin(now) - from) / Math.max(1, to - from));
            r.setTextViewText(R.id.nt_label, cur.optBoolean("cal") ? "Termin" : "Jetzt");
            r.setTextViewText(R.id.nt_title, name(cur));
            r.setTextViewText(R.id.nt_time, "bis " + cur.optString("to"));
            r.setViewVisibility(R.id.nt_progress, android.view.View.VISIBLE);
            r.setProgressBar(R.id.nt_progress, 1000, Math.max(0, Math.min(1000, prog)), false);
            r.setTextViewText(R.id.nt_next, next != null ? "Danach  " + range(next) + "  " + name(next) : "Danach nichts geplant");
        } else {
            r.setViewVisibility(R.id.nt_progress, android.view.View.GONE);
            if (next != null) {
                r.setTextViewText(R.id.nt_label, "Als Nächstes");
                r.setTextViewText(R.id.nt_title, name(next));
                r.setTextViewText(R.id.nt_time, range(next));
                r.setTextViewText(R.id.nt_next, "Gerade nichts");
            } else {
                r.setTextViewText(R.id.nt_label, "Heute");
                r.setTextViewText(R.id.nt_title, day == null ? "Noch nichts geplant" : "Nichts mehr geplant");
                r.setTextViewText(R.id.nt_time, "");
                r.setTextViewText(R.id.nt_next, "");
            }
        }
    }

    /** Offene Einträge mit rundem Haken; antippen = erledigt (verschwindet dann). */
    private static int rows(Context c, RemoteViews big, String head, JSONArray items, String kind, String day, int left) {
        if (items.length() == 0 || left < 2) return left;
        RemoteViews sec = new RemoteViews(c.getPackageName(), R.layout.notif_section);
        int max = left - 1;
        sec.setTextViewText(R.id.nt_text, head + (items.length() > max ? "  (" + items.length() + ")" : ""));
        big.addView(R.id.nt_rows, sec);
        left--;
        for (int i = 0; i < items.length() && left > 0; i++, left--) {
            JSONObject x = items.optJSONObject(i);
            RemoteViews row = new RemoteViews(c.getPackageName(), R.layout.notif_row);
            row.setTextViewText(R.id.nt_text, x.optString("title"));
            row.setOnClickPendingIntent(R.id.nt_check, toggle(c, kind, day, x.optString("id")));
            big.addView(R.id.nt_rows, row);
        }
        return left;
    }

    // ---------- Nächste Aktualisierung ----------

    static void scheduleNext(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return;
        PendingIntent pi = broadcast(c, WidgetReceiver.ACTION_REFRESH);
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        boolean any = DayData.ongoing(c)
            || m.getAppWidgetIds(new ComponentName(c, TodayWidget.class)).length > 0;
        if (!any) {
            am.cancel(pi);
            return;
        }
        long at = DayData.nextChange(c, LocalDateTime.now()) + 1000;
        // RTC (ohne Aufwecken): Ist das Handy im Ruhezustand, kommt die Aktualisierung beim Einschalten.
        try {
            am.setExact(AlarmManager.RTC, at, pi);
        } catch (SecurityException e) {
            am.set(AlarmManager.RTC, at, pi);
        }
    }
}
