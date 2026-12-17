package io.github.martyrium10.daytracker;

import android.content.ComponentName;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Wechselt das Symbol auf dem Startbildschirm. Im Manifest gibt es pro Symbol einen
 * Eintrag (activity-alias .Symbol1 … .Symbol10); genau einer ist eingeschaltet.
 */
@CapacitorPlugin(name = "AppSymbol")
public class AppSymbolPlugin extends Plugin {

    static final int COUNT = 10;
    static final int DEFAULT = 10;

    private ComponentName alias(int nr) {
        return new ComponentName(getContext().getPackageName(), getContext().getPackageName() + ".Symbol" + nr);
    }

    private boolean isOn(PackageManager pm, int nr) {
        int st = pm.getComponentEnabledSetting(alias(nr));
        if (st == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT) return nr == DEFAULT;
        return st == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    @PluginMethod
    public void get(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        int cur = DEFAULT;
        for (int i = 1; i <= COUNT; i++) if (isOn(pm, i)) { cur = i; break; }
        JSObject r = new JSObject();
        r.put("nr", cur);
        call.resolve(r);
    }

    @PluginMethod
    public void set(PluginCall call) {
        Integer nr = call.getInt("nr");
        if (nr == null || nr < 1 || nr > COUNT) {
            call.reject("Symbol 1 bis " + COUNT + " erwartet");
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        // Erst das neue einschalten, dann die anderen aus: so gibt es nie keinen Eintrag.
        pm.setComponentEnabledSetting(alias(nr), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        for (int i = 1; i <= COUNT; i++) {
            if (i == nr) continue;
            pm.setComponentEnabledSetting(alias(i), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        }
        JSObject r = new JSObject();
        r.put("nr", nr);
        call.resolve(r);
    }
}
