package io.github.martyrium10.daytracker;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

// Das Interface ist nötig, damit der Google-Login eigene Berechtigungen (Drive-App-Ordner)
// anfragen darf. Die Antwort von Googles Berechtigungsfenster wird an den Baustein weitergereicht.
public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(MiniReminderPlugin.class); // eigener Baustein: Erinnerungen an Routinen
        registerPlugin(DayWidgetPlugin.class); // eigener Baustein: Widgets + Tagesübersicht
        registerPlugin(AppSymbolPlugin.class); // eigener Baustein: App-Symbol wechseln
        registerPlugin(SleepUsagePlugin.class); // eigener Baustein: Handynutzung für Schlaf-Vorschläge
        registerPlugin(FilmSaverPlugin.class); // eigener Baustein: Jahresfilm in die Galerie speichern
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN || requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) return;
        PluginHandle handle = getBridge().getPlugin("SocialLogin");
        if (handle == null) return;
        Plugin plugin = handle.getInstance();
        if (plugin instanceof SocialLoginPlugin) ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
    }

    // Wird nie aufgerufen; markiert nur, dass diese Activity angepasst ist.
    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
