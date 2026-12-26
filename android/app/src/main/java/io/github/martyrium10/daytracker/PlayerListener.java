package io.github.martyrium10.daytracker;

import android.content.ComponentName;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.SystemClock;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Musikstart in der gewählten Player-App → Abendroutine-Erinnerung neu einblenden, falls noch offen.
 * Braucht den Benachrichtigungszugriff. Ausgewertet wird nur, ob dieser eine Player spielt;
 * Inhalte werden weder gelesen noch gespeichert. Unterhaltungen sind im Manifest ausgeschlossen.
 */
public class PlayerListener extends NotificationListenerService {

    private static final long MIN_GAP_MS = 5 * 60_000L; // Pause/Weiter soll nicht jedes Mal melden

    private boolean playing = false;
    private long lastAlert = 0;

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (!isPlayer(sbn)) return;
        boolean now = isPlaying(sbn.getPackageName());
        boolean started = now && !playing;
        playing = now;
        if (!started) return;
        long t = SystemClock.elapsedRealtime();
        if (lastAlert != 0 && t - lastAlert < MIN_GAP_MS) return;
        if (EveningReminder.isDue(this)) {
            lastAlert = t;
            EveningReminder.refresh(this, true);
        }
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        if (isPlayer(sbn)) playing = false;
    }

    private boolean isPlayer(StatusBarNotification sbn) {
        String player = EveningReminder.player(this);
        return sbn != null && !player.isEmpty() && player.equals(sbn.getPackageName());
    }

    private boolean isPlaying(String pkg) {
        try {
            MediaSessionManager m = getSystemService(MediaSessionManager.class);
            for (MediaController mc : m.getActiveSessions(new ComponentName(this, PlayerListener.class))) {
                if (!pkg.equals(mc.getPackageName())) continue;
                PlaybackState s = mc.getPlaybackState();
                return s != null && isPlayingState(s.getState());
            }
        } catch (SecurityException e) {
            // Zugriff gerade entzogen
        }
        return true; // Player ohne Mediensteuerung: seine Benachrichtigung gilt als Musikstart
    }

    /** Laden und Titelwechsel zählen als „spielt weiter“. */
    static boolean isPlayingState(int s) {
        return s == PlaybackState.STATE_PLAYING || s == PlaybackState.STATE_BUFFERING
            || s == PlaybackState.STATE_SKIPPING_TO_NEXT || s == PlaybackState.STATE_SKIPPING_TO_PREVIOUS
            || s == PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM;
    }
}
