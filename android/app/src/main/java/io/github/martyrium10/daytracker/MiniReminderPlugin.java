package io.github.martyrium10.daytracker;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/**
 * Brücke zwischen App (js/mini.js) und den Erinnerungen an kleine Gewohnheiten (MiniReminder).
 * configure: Gewohnheiten und Haken von heute übergeben. takeActions: in Benachrichtigungen Abgehaktes holen.
 */
@CapacitorPlugin(name = "MiniReminder")
public class MiniReminderPlugin extends Plugin {

    private static MiniReminderPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void configure(PluginCall call) {
        MiniReminder.configure(getContext(), call.getArray("items", new JSArray()).toString(), call.getString("day", ""),
            call.getArray("done", new JSArray()).toString());
        call.resolve();
    }

    @PluginMethod
    public void takeActions(PluginCall call) {
        JSObject r = new JSObject();
        try {
            r.put("actions", new JSArray(MiniReminder.takeActions(getContext())));
        } catch (JSONException e) {
            r.put("actions", new JSArray());
        }
        call.resolve(r);
    }

    /** In einer Benachrichtigung wurde abgehakt (läuft die App, holt sie es gleich ab). */
    static void actionsChanged() {
        MiniReminderPlugin p = instance;
        if (p == null || p.getBridge() == null) return;
        try {
            p.notifyListeners("actions", new JSObject());
        } catch (Exception e) {
            // App gerade beendet
        }
    }
}
