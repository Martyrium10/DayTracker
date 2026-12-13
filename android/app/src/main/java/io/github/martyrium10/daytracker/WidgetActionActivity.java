package io.github.martyrium10.daytracker;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import java.time.LocalDateTime;

/**
 * Unsichtbarer Zwischenschritt für die To-do-Liste im Widget: Android erlaubt in Listen nur
 * eine Art von Klick. Haken = abhaken (App bleibt zu), Titel = Aufgabe in der App öffnen.
 */
public class WidgetActionActivity extends Activity {

    static final String EXTRA_ACTION = "dt_action";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        String id = in.getStringExtra("id");
        if ("toggle".equals(in.getStringExtra(EXTRA_ACTION)) && id != null) {
            DayData.toggle(this, "todo", DayData.logicalDay(LocalDateTime.now()).toString(), id);
            DayWidgetPlugin.actionsChanged();
            WidgetRender.refreshAll(this);
        } else {
            String hash = id == null ? "#todos" : "#todos/aktiv/alle/!" + id;
            startActivity(new Intent(this, MainActivity.class)
                .setData(Uri.parse("daytracker://open/" + Uri.encode(hash)))
                .putExtra(DayData.EXTRA_HASH, hash)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        }
        finish();
        overridePendingTransition(0, 0);
    }
}
