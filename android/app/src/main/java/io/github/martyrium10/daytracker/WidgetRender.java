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

    static String range(JSONObject b) {
        return b.optString("from") + "–" + b.optString("to");
    }

    // ---------- Widget „Heute“ ----------

    /** Wie viele Zeilen passen ungefähr (aus der eingestellten Widget-Höhe). */
    private static int rowBudget(AppWidgetManager m, int id) {
        Bundle o = m.getAppWidgetOptions(id);
        int h = o == null ? 0 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (h <= 0) return 9;
        return Math.max(2, (h - 36) / 28);
    }

    static void today(Context c, AppWidgetManager m, int widgetId) {
        LocalDateTime now = LocalDateTime.now();
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
        v.setTextViewText(R.id.wg_title, DayData.longDate(DayData.logicalDay(now)));
        v.setOnClickPendingIntent(R.id.wg_title, open(c, "#heute"));
        v.setOnClickPendingIntent(R.id.wg_root, open(c, "#heute"));
        v.removeAllViews(R.id.wg_rows);
        JSONObject day = DayData.today(c, now);
        int budget = rowBudget(m, widgetId);
        if (day == null) {
            v.addView(R.id.wg_rows, text(c, DayData.snapshot(c) == null ? c.getString(R.string.wg_empty) : "Für heute ist noch nichts geplant.", "#heute"));
            m.updateAppWidget(widgetId, v);
            return;
        }
        String dayId = day.optString("day");

        JSONObject[] nn = DayData.nowNext(day, now);
        if (nn[0] != null && budget > 0) {
            v.addView(R.id.wg_rows, block(c, "Jetzt", nn[0].optString("title"), "bis " + nn[0].optString("to")));
            budget--;
        }
        if (nn[1] != null && budget > 0) {
            v.addView(R.id.wg_rows, block(c, nn[0] == null ? "Als Nächstes" : "Danach", nn[1].optString("title"), range(nn[1])));
            budget--;
        }

        JSONArray goals = day.optJSONArray("goals");
        if (goals != null && goals.length() > 0 && budget > 1) {
            v.addView(R.id.wg_rows, section(c, "Ziele"));
            budget--;
            for (int i = 0; i < goals.length() && budget > 0; i++, budget--) {
                JSONObject g = goals.optJSONObject(i);
                v.addView(R.id.wg_rows, check(c, g, "goal", dayId, "#heute"));
            }
        }

        // Termine: nur, was noch nicht vorbei ist
        long nowMs = System.currentTimeMillis();
        JSONArray ev = day.optJSONArray("events");
        JSONArray upcoming = new JSONArray();
        for (int i = 0; ev != null && i < ev.length(); i++) {
            JSONObject e = ev.optJSONObject(i);
            if (e != null && e.optLong("endMs") > nowMs) upcoming.put(e);
        }
        if (upcoming.length() > 0 && budget > 1) {
            v.addView(R.id.wg_rows, section(c, "Termine"));
            budget--;
            for (int i = 0; i < upcoming.length() && i < 3 && budget > 0; i++, budget--) {
                JSONObject e = upcoming.optJSONObject(i);
                v.addView(R.id.wg_rows, event(c, e));
            }
        }

        JSONArray todos = day.optJSONArray("todos");
        if (todos != null && todos.length() > 0 && budget > 1) {
            int done = 0;
            for (int i = 0; i < todos.length(); i++) if (todos.optJSONObject(i).optBoolean("done")) done++;
            v.addView(R.id.wg_rows, section(c, "To-dos  " + done + "/" + todos.length()));
            budget--;
            int shown = 0;
            for (int i = 0; i < todos.length() && budget > (i == todos.length() - 1 ? 0 : 1); i++, budget--, shown++) {
                JSONObject t = todos.optJSONObject(i);
                v.addView(R.id.wg_rows, check(c, t, "todo", dayId, "#todos/aktiv/alle/!" + t.optString("id")));
            }
            if (shown < todos.length()) v.addView(R.id.wg_rows, text(c, "+ " + (todos.length() - shown) + " weitere", "#heute"));
        }
        if (nn[0] == null && nn[1] == null && (goals == null || goals.length() == 0) && upcoming.length() == 0 && (todos == null || todos.length() == 0)) {
            v.addView(R.id.wg_rows, text(c, "Für heute ist noch nichts geplant.", "#heute"));
        }
        m.updateAppWidget(widgetId, v);
    }

    private static RemoteViews section(Context c, String label) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_section);
        r.setTextViewText(R.id.wg_text, label);
        return r;
    }

    private static RemoteViews block(Context c, String label, String title, String time) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_block);
        r.setTextViewText(R.id.wg_label, label);
        r.setTextViewText(R.id.wg_text, title);
        r.setTextViewText(R.id.wg_time, time);
        r.setOnClickPendingIntent(R.id.wg_row, open(c, "#heute"));
        return r;
    }

    private static RemoteViews text(Context c, String s, String hash) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
        r.setViewVisibility(R.id.wg_check, View.GONE);
        r.setTextViewText(R.id.wg_text, s);
        r.setFloat(R.id.wg_text, "setAlpha", 0.7f);
        r.setOnClickPendingIntent(R.id.wg_row, open(c, hash));
        return r;
    }

    private static RemoteViews event(Context c, JSONObject e) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
        r.setViewVisibility(R.id.wg_check, View.GONE);
        r.setViewVisibility(R.id.wg_time, View.VISIBLE);
        r.setTextViewText(R.id.wg_time, e.optBoolean("allDay") ? "ganztags" : e.optString("from"));
        r.setTextViewText(R.id.wg_text, e.optString("title"));
        r.setOnClickPendingIntent(R.id.wg_row, open(c, "#kalender"));
        return r;
    }

    private static RemoteViews check(Context c, JSONObject x, String kind, String day, String hash) {
        boolean done = x.optBoolean("done");
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
        r.setImageViewResource(R.id.wg_check, done ? R.drawable.wg_check_on : R.drawable.wg_check_off);
        r.setTextViewText(R.id.wg_text, strike(x.optString("title"), done));
        r.setFloat(R.id.wg_text, "setAlpha", done ? 0.5f : 1f);
        r.setOnClickPendingIntent(R.id.wg_check, toggle(c, kind, day, x.optString("id")));
        r.setOnClickPendingIntent(R.id.wg_text, open(c, hash));
        return r;
    }

    // ---------- Widget „To-dos“ ----------

    static void todos(Context c, AppWidgetManager m, int widgetId) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_todos);
        JSONObject snap = DayData.snapshot(c);
        JSONArray all = snap == null ? null : snap.optJSONArray("all");
        int open = 0;
        for (int i = 0; all != null && i < all.length(); i++) if (!all.optJSONObject(i).optBoolean("done")) open++;
        v.setTextViewText(R.id.wg_title, snap == null ? "To-dos" : "To-dos  " + open);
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
        String title = nn[0] != null ? "Jetzt: " + nn[0].optString("title") + " · bis " + nn[0].optString("to") : "Jetzt kein Zeitblock";
        String text = nn[1] != null ? "Danach: " + nn[1].optString("title") + " · " + range(nn[1]) : "Danach: nichts geplant";
        StringBuilder big = new StringBuilder(text);
        if (day == null) {
            title = "Heute";
            text = "Für heute ist noch nichts geplant.";
            big = new StringBuilder(text);
        } else {
            list(big, "Ziele", day.optJSONArray("goals"));
            list(big, "To-dos", day.optJSONArray("todos"));
        }
        Notification n = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_daytracker)
            .setColor(ACCENT)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(big.toString()))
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

    private static void list(StringBuilder sb, String head, JSONArray arr) {
        if (arr == null || arr.length() == 0) return;
        sb.append("\n\n").append(head);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject x = arr.optJSONObject(i);
            if (x == null) continue;
            sb.append('\n').append(x.optBoolean("done") ? "☑ " : "☐ ").append(x.optString("title"));
        }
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
