package io.github.martyrium10.daytracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Abhaken im Widget, geplante Aktualisierung, weggewischte Tagesübersicht, Neustart des Handys. */
public class WidgetReceiver extends BroadcastReceiver {

    static final String ACTION_TOGGLE = "io.github.martyrium10.daytracker.WIDGET_TOGGLE";
    static final String ACTION_REFRESH = "io.github.martyrium10.daytracker.WIDGET_REFRESH";
    static final String ACTION_MOMENT = "io.github.martyrium10.daytracker.WIDGET_MOMENT";
    static final String ACTION_REPOST = "io.github.martyrium10.daytracker.WIDGET_REPOST";

    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (ACTION_TOGGLE.equals(a)) {
            DayData.toggle(c, intent.getStringExtra("kind"), intent.getStringExtra("day"), intent.getStringExtra("id"));
            DayWidgetPlugin.actionsChanged();
        } else if (ACTION_MOMENT.equals(a)) {
            DayData.addMoment(c, intent.getStringExtra("field"), intent.getStringExtra("day"), intent.getIntExtra("v", 3), java.time.LocalDateTime.now());
            DayWidgetPlugin.actionsChanged();
        }
        // Alles andere (Wecker, Wegwischen, Neustart, Uhrzeit geändert): einfach neu zeichnen.
        WidgetRender.refreshAll(c);
    }
}
