package io.github.martyrium10.daytracker;

import android.content.ComponentName;
import android.content.Context;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.Collections;
import java.util.List;

/**
 * Musikstart in der gewählten Player-App → Abendroutine-Erinnerung neu einblenden, falls noch offen.
 * Zwei Wege: die Mediensteuerung der App (auch ohne Benachrichtigung) oder, ohne Mediensteuerung, ihre
 * Benachrichtigung. Braucht den Benachrichtigungszugriff. Ausgewertet wird nur, ob diese eine App spielt;
 * Inhalte werden weder gelesen noch gespeichert, nur der Zeitpunkt des letzten erkannten Starts.
 * Unterhaltungen sind im Manifest ausgeschlossen.
 */
public class PlayerListener extends NotificationListenerService {

    private static final long MIN_GAP_MS = 5 * 60_000L; // Pause/Weiter soll nicht jedes Mal melden

    private static PlayerListener instance;

    private final MediaSessionManager.OnActiveSessionsChangedListener onSessions = this::watch;
    private final MediaController.Callback onState = new MediaController.Callback() {
        @Override
        public void onPlaybackStateChanged(PlaybackState state) {
            setPlaying(sessionState() == Boolean.TRUE);
        }
    };
    private MediaController watched;
    private boolean playing = false;
    private long lastAlert = 0;

    @Override
    public void onListenerConnected() {
        instance = this;
        try {
            sessions().addOnActiveSessionsChangedListener(onSessions, self(this));
        } catch (SecurityException e) {
            return; // Zugriff gerade entzogen
        }
        restart();
    }

    @Override
    public void onListenerDisconnected() {
        stop();
    }

    @Override
    public void onDestroy() {
        stop();
        super.onDestroy();
    }

    /** In den Einstellungen wurde eine andere App gewählt. */
    static void playerChanged() {
        PlayerListener l = instance;
        if (l != null) new Handler(Looper.getMainLooper()).post(l::restart);
    }

    private void stop() {
        if (instance == this) instance = null;
        sessions().removeOnActiveSessionsChangedListener(onSessions);
        unwatch();
    }

    /** Neu ansetzen: was gerade schon läuft, gilt nicht als Start. */
    private void restart() {
        playing = sessionState() == Boolean.TRUE;
        watch(active());
    }

    /** Mediensteuerung der gewählten App beobachten; die der anderen Apps bleiben unbeachtet. */
    private void watch(List<MediaController> all) {
        boolean had = watched != null;
        unwatch();
        String player = EveningReminder.player(this);
        if (all == null || player.isEmpty()) return;
        for (MediaController mc : all) {
            if (!player.equals(mc.getPackageName())) continue;
            watched = mc;
            mc.registerCallback(onState);
            break;
        }
        if (watched != null) setPlaying(sessionState() == Boolean.TRUE);
        else if (had) playing = false; // Mediensteuerung beendet
    }

    private void unwatch() {
        if (watched != null) watched.unregisterCallback(onState);
        watched = null;
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (!isPlayer(sbn)) return;
        // App ohne Mediensteuerung: ihre Benachrichtigung gilt als Musikstart
        setPlaying(sessionState() != Boolean.FALSE);
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        if (isPlayer(sbn)) setPlaying(sessionState() == Boolean.TRUE);
    }

    private void setPlaying(boolean now) {
        boolean started = now && !playing;
        playing = now;
        if (!started) return;
        EveningReminder.playerSeen(this);
        long t = SystemClock.elapsedRealtime();
        if (lastAlert != 0 && t - lastAlert < MIN_GAP_MS) return;
        if (EveningReminder.isDue(this)) {
            lastAlert = t;
            EveningReminder.refresh(this, true);
        }
    }

    private boolean isPlayer(StatusBarNotification sbn) {
        String player = EveningReminder.player(this);
        return sbn != null && !player.isEmpty() && player.equals(sbn.getPackageName());
    }

    /** Spielt die gewählte App laut Mediensteuerung? null = sie hat keine. */
    private Boolean sessionState() {
        String player = EveningReminder.player(this);
        Boolean found = null;
        for (MediaController mc : active()) {
            if (player.isEmpty() || !player.equals(mc.getPackageName())) continue;
            PlaybackState s = mc.getPlaybackState();
            if (s != null && isPlayingState(s.getState())) return Boolean.TRUE;
            found = Boolean.FALSE;
        }
        return found;
    }

    private List<MediaController> active() {
        try {
            return sessions().getActiveSessions(self(this));
        } catch (SecurityException e) {
            return Collections.emptyList(); // Zugriff gerade entzogen
        }
    }

    private MediaSessionManager sessions() {
        return getSystemService(MediaSessionManager.class);
    }

    private static ComponentName self(Context c) {
        return new ComponentName(c, PlayerListener.class);
    }

    /** Laden und Titelwechsel zählen als „spielt weiter“. */
    static boolean isPlayingState(int s) {
        return s == PlaybackState.STATE_PLAYING || s == PlaybackState.STATE_BUFFERING
            || s == PlaybackState.STATE_SKIPPING_TO_NEXT || s == PlaybackState.STATE_SKIPPING_TO_PREVIOUS
            || s == PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM;
    }
}
