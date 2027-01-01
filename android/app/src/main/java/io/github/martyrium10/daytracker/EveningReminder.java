package io.github.martyrium10.daytracker;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Hartnäckige Erinnerung an die Abendroutine: ab der eingestellten Uhrzeit lila in den
 * Benachrichtigungen, nach dem Wegwischen gleich wieder da und alle paar Minuten neu eingeblendet,
 * bis die Routine gemacht ist („Fertig“ oder „Heute nicht“ in der App) oder der Tag um 4 Uhr endet.
 * Die App (js/notify.js) übergibt Uhrzeit, Abstand und die erledigten Tage.
 */
final class EveningReminder {

    static final String PREFS = "eveningreminder";
    static final String CHANNEL = "abend"; // gleicher Kanal wie bisher, eigene Einstellungen bleiben
    static final int NOTIF_ID = 3001;
    private static final int PURPLE = 0xFF6D3FD1;

    /** Ist die App gerade offen? Dann nicht einblenden, nur in der Leiste zeigen. */
    static boolean appVisible = false;

    private EveningReminder() {}

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** time: „HH:MM“ oder „aus“; every: Minuten; done: erledigte bzw. ausgelassene Tage (JJJJ-MM-TT); player: Paketname oder leer. */
    static void configure(Context c, String time, int every, String[] done, String player) {
        boolean other = !player.equals(player(c));
        SharedPreferences.Editor e = prefs(c).edit().putString("time", time).putInt("every", Math.max(10, every)).putString("player", player)
            .putStringSet("done", new HashSet<>(Arrays.asList(done)));
        if (other) e.remove("playerSeen");
        e.apply();
        if (other) PlayerListener.playerChanged();
        refresh(c, false);
    }

    /** Player-App, deren Musikstart auch erinnert (Paketname), sonst leer. */
    static String player(Context c) {
        return prefs(c).getString("player", "");
    }

    /** Musikstart der gewählten App erkannt (auch tagsüber): Zeitpunkt für die Anzeige in den Einstellungen. */
    static void playerSeen(Context c) {
        prefs(c).edit().putLong("playerSeen", System.currentTimeMillis()).apply();
    }

    /** Letzter erkannter Musikstart (Millisekunden), 0 = noch keiner. */
    static long lastPlayerSeen(Context c) {
        return prefs(c).getLong("playerSeen", 0);
    }

    static boolean isDue(Context c) {
        LocalTime t = time(c);
        return t != null && due(LocalDateTime.now(), t, prefs(c).getStringSet("done", new HashSet<>()));
    }

    // ---------- Zeiten ----------

    private static LocalTime time(Context c) {
        try {
            return LocalTime.parse(prefs(c).getString("time", "aus"));
        } catch (DateTimeParseException e) {
            return null; // aus
        }
    }

    /** Beginn der Erinnerung an einem Tag (Uhrzeiten vor 4 Uhr gehören zur Nacht danach). */
    static LocalDateTime start(LocalDate day, LocalTime t) {
        return (t.getHour() < DayData.DAY_START_HOUR ? day.plusDays(1) : day).atTime(t);
    }

    static LocalDateTime end(LocalDate day) {
        return day.plusDays(1).atTime(DayData.DAY_START_HOUR, 0);
    }

    /** Ist die Routine jetzt fällig und noch offen? */
    static boolean due(LocalDateTime now, LocalTime t, Set<String> done) {
        LocalDate day = DayData.logicalDay(now);
        return !now.isBefore(start(day, t)) && !done.contains(day.toString());
    }

    /** Nächster Wecker: Beginn, nächstes Einblenden oder Ende des Tages (dann verschwindet sie). */
    static LocalDateTime next(LocalDateTime now, LocalTime t, int every, Set<String> done) {
        LocalDate day = DayData.logicalDay(now);
        if (due(now, t, done)) {
            LocalDateTime from = start(day, t);
            long k = java.time.Duration.between(from, now).toMinutes() / every + 1;
            LocalDateTime at = from.plusMinutes(k * every);
            return at.isBefore(end(day)) ? at : end(day);
        }
        while (done.contains(day.toString()) || !start(day, t).isAfter(now)) day = day.plusDays(1);
        return start(day, t);
    }

    // ---------- Zeigen und planen ----------

    /** alert: neu einblenden (Wecker); sonst still zeigen bzw. aktualisieren. */
    static void refresh(Context c, boolean alert) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (nm == null || am == null) return;
        LocalTime t = time(c);
        PendingIntent alarm = broadcast(c, EveningReceiver.ACTION_ALARM);
        if (t == null) {
            nm.cancel(NOTIF_ID);
            am.cancel(alarm);
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        Set<String> done = prefs(c).getStringSet("done", new HashSet<>());
        if (due(now, t, done)) show(c, nm, t, alert && !appVisible);
        else nm.cancel(NOTIF_ID);

        long at = next(now, t, prefs(c).getInt("every", 15), done).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        try {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
        }
    }

    private static PendingIntent broadcast(Context c, String action) {
        Intent i = new Intent(c, EveningReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void show(Context c, NotificationManager nm, LocalTime t, boolean alert) {
        if (!nm.areNotificationsEnabled()) return;
        // Wichtigkeit hoch = Einblenden oben, auch über Videos und bei lautlosem Handy
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.ev_channel), NotificationManager.IMPORTANCE_HIGH);
        nm.createNotificationChannel(ch);

        String text = c.getString(R.string.ev_text, t.toString());
        PendingIntent open = WidgetRender.open(c, "#heute/abend/1");
        Notification.Builder b = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_daytracker)
            .setColor(PURPLE)
            .setContentTitle(c.getString(R.string.ev_title))
            .setContentText(text)
            .setStyle(new Notification.DecoratedCustomViewStyle())
            .setCustomContentView(view(c, R.layout.notif_evening, text))
            .setCustomHeadsUpContentView(view(c, R.layout.notif_evening, text))
            .setCustomBigContentView(view(c, R.layout.notif_evening_big, text))
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(open)
            // Seit Android 14 lässt sich jede Benachrichtigung wegwischen: dann gleich wieder zeigen.
            .setDeleteIntent(broadcast(c, EveningReceiver.ACTION_SWIPED));
        // Still: Einzelne Benachrichtigung einer Gruppe, in der nur die (fehlende) Zusammenfassung meldet.
        if (!alert) b.setGroup("abend-still").setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY);
        try {
            nm.notify(NOTIF_ID, b.build());
        } catch (SecurityException e) {
            // keine Erlaubnis für Benachrichtigungen
        }
    }

    private static RemoteViews view(Context c, int layout, String text) {
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        v.setTextViewText(R.id.ev_text, text);
        return v;
    }
}
