package io.github.martyrium10.daytracker;

import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import org.json.JSONException;

/**
 * Brücke zwischen App (js/widget.js) und Widgets/Tagesübersicht.
 * update: Kurzfassung speichern und alles neu zeichnen. takeActions: im Widget Abgehaktes holen.
 * takeOpen / Ereignis „open“: Stelle, die beim Antippen eines Widgets geöffnet werden soll.
 */
@CapacitorPlugin(name = "DayWidget")
public class DayWidgetPlugin extends Plugin {

    private static DayWidgetPlugin instance;
    private String pendingHash;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void update(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("data fehlt");
            return;
        }
        Integer alpha = call.getInt("alpha", 100);
        DayData.save(getContext(), DayData.mergePending(getContext(), data), Boolean.TRUE.equals(call.getBoolean("ongoing", true)),
            call.getString("theme", "app"), call.getString("appTheme", "dark"), alpha == null ? 100 : alpha);
        WidgetRender.refreshAll(getContext());
        call.resolve();
    }

    /** Abendroutine-Erinnerung (js/notify.js): Uhrzeit, Abstand, erledigte Tage, Player-App. */
    @PluginMethod
    public void setEvening(PluginCall call) {
        JSArray days = call.getArray("done", new JSArray());
        String[] done = new String[days.length()];
        for (int i = 0; i < done.length; i++) done[i] = days.optString(i);
        Integer every = call.getInt("every", 15);
        EveningReminder.configure(getContext(), call.getString("time", "aus"), every == null ? 15 : every, done,
            call.getString("player", ""));
        call.resolve();
    }

    /**
     * Alle Apps auf dem Handy, die man öffnen kann (music: meldet sich bei Android als Musik-Player; selbst gebaute
     * Player tun das oft nicht), ob der Benachrichtigungszugriff erlaubt ist und der letzte erkannte Musikstart.
     */
    @PluginMethod
    public void players(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        List<ResolveInfo> found = new ArrayList<>(pm.queryIntentServices(new Intent("android.media.browse.MediaBrowserService"), 0));
        found.addAll(pm.queryIntentActivities(new Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse("content://x/a.mp3"), "audio/mpeg"), 0));
        found.addAll(pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MUSIC), 0));
        Set<String> music = new HashSet<>();
        for (ResolveInfo r : found) music.add(appOf(r).packageName);
        found.addAll(pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0));
        TreeMap<String, String> byName = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        for (ResolveInfo r : found) {
            ApplicationInfo a = appOf(r);
            if (!a.packageName.equals(getContext().getPackageName())) byName.put(a.loadLabel(pm) + "\n" + a.packageName, a.packageName);
        }
        JSArray list = new JSArray();
        for (Map.Entry<String, String> e : byName.entrySet()) {
            JSObject o = new JSObject();
            o.put("name", e.getKey().substring(0, e.getKey().lastIndexOf('\n')));
            o.put("id", e.getValue());
            o.put("music", music.contains(e.getValue()));
            list.put(o);
        }
        JSObject r = new JSObject();
        r.put("players", list);
        NotificationManager nm = getContext().getSystemService(NotificationManager.class);
        r.put("access", Build.VERSION.SDK_INT >= 27 && nm.isNotificationListenerAccessGranted(new ComponentName(getContext(), PlayerListener.class)));
        r.put("seen", EveningReminder.lastPlayerSeen(getContext()));
        call.resolve(r);
    }

    private static ApplicationInfo appOf(ResolveInfo r) {
        return r.activityInfo != null ? r.activityInfo.applicationInfo : r.serviceInfo.applicationInfo;
    }

    /** Android-Seite „Benachrichtigungszugriff“ öffnen (ab Android 11 direkt für Tagwerk). */
    @PluginMethod
    public void openAccess(PluginCall call) {
        Intent i = Build.VERSION.SDK_INT >= 30
            ? new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
                Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(getContext(), PlayerListener.class).flattenToString())
            : new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        getContext().startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        call.resolve();
    }

    @Override
    protected void handleOnResume() {
        EveningReminder.appVisible = true;
    }

    @Override
    protected void handleOnPause() {
        EveningReminder.appVisible = false;
    }

    @PluginMethod
    public void takeActions(PluginCall call) {
        JSObject r = new JSObject();
        try {
            r.put("actions", new JSArray(DayData.takeActions(getContext()).toString()));
        } catch (JSONException e) {
            r.put("actions", new JSArray());
        }
        call.resolve(r);
    }

    @PluginMethod
    public void takeOpen(PluginCall call) {
        JSObject r = new JSObject();
        if (pendingHash != null) r.put("hash", pendingHash);
        pendingHash = null;
        call.resolve(r);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        String hash = intent == null ? null : intent.getStringExtra(DayData.EXTRA_HASH);
        if (hash == null) return;
        intent.removeExtra(DayData.EXTRA_HASH);
        if (hasListeners("open")) {
            JSObject d = new JSObject();
            d.put("hash", hash);
            notifyListeners("open", d);
        } else pendingHash = hash; // App startet gerade: JS holt es mit takeOpen
    }

    /** Im Widget wurde etwas abgehakt (läuft die App, holt sie es gleich ab). */
    static void actionsChanged() {
        DayWidgetPlugin p = instance;
        if (p != null && p.getBridge() != null) {
            try {
                p.notifyListeners("actions", new JSObject());
            } catch (Exception e) {
                // App gerade beendet
            }
        }
    }
}
