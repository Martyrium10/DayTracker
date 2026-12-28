package io.github.martyrium10.daytracker;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Process;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Für die Schlaf-Vorschläge: wann der Bildschirm an/aus ging und das Handy entsperrt wurde.
 * Welche Apps benutzt wurden, wird nicht weitergegeben. Auswertung in js/schlaf.js.
 */
@CapacitorPlugin(name = "SleepUsage")
public class SleepUsagePlugin extends Plugin {

    private boolean granted() {
        Context c = getContext();
        AppOpsManager ops = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
        int mode = ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName());
        if (mode == AppOpsManager.MODE_DEFAULT) {
            return c.checkCallingOrSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED;
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", granted());
        call.resolve(r);
    }

    /** Öffnet „Nutzungsdatenzugriff“, möglichst direkt bei dieser App. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent list = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Intent own = new Intent(list).setData(Uri.parse("package:" + getContext().getPackageName()));
        try {
            getContext().startActivity(own);
        } catch (ActivityNotFoundException e) {
            try {
                getContext().startActivity(list);
            } catch (ActivityNotFoundException e2) {
                call.reject("Einstellung nicht gefunden");
                return;
            }
        }
        call.resolve();
    }

    /** Ereignisse zwischen from und to (Millisekunden) als [[Zeit, Art], …]. */
    @PluginMethod
    public void events(PluginCall call) {
        Long from = call.getLong("from");
        Long to = call.getLong("to");
        if (from == null || to == null) {
            call.reject("from und to erwartet");
            return;
        }
        if (!granted()) {
            call.reject("Nutzungsdatenzugriff fehlt");
            return;
        }
        UsageStatsManager usm = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
        UsageEvents ev = usm.queryEvents(from, to);
        JSArray out = new JSArray();
        UsageEvents.Event e = new UsageEvents.Event();
        while (ev != null && ev.hasNextEvent()) {
            ev.getNextEvent(e);
            int type = e.getEventType();
            // 15/16 Bildschirm an/aus, 17/18 gesperrt/entsperrt, 26/27 Handy aus/an (Konstanten erst ab Android 9/10)
            if ((type >= 15 && type <= 18) || type == 26 || type == 27) {
                JSArray one = new JSArray();
                one.put(e.getTimeStamp());
                one.put(type);
                out.put(one);
            }
        }
        JSObject r = new JSObject();
        r.put("events", out);
        call.resolve(r);
    }
}
