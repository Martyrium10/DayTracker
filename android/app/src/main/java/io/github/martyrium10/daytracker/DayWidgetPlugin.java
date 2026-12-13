package io.github.martyrium10.daytracker;

import android.content.Intent;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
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
