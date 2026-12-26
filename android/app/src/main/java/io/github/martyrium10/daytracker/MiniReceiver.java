package io.github.martyrium10.daytracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Kleine Gewohnheiten: Wecker, Knöpfe „Erledigt“ und „In 30 Min.“, Neustart oder Uhrzeit geändert. */
public class MiniReceiver extends BroadcastReceiver {

    static final String ACTION_ALARM = "io.github.martyrium10.daytracker.MINI_ALARM";
    static final String ACTION_DONE = "io.github.martyrium10.daytracker.MINI_DONE";
    static final String ACTION_LATER = "io.github.martyrium10.daytracker.MINI_LATER";

    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (ACTION_DONE.equals(a)) {
            MiniReminder.done(c, intent.getStringExtra("day"), intent.getStringExtra("time"));
            MiniReminderPlugin.actionsChanged();
        } else if (ACTION_LATER.equals(a)) {
            MiniReminder.later(c, intent.getStringExtra("day"), intent.getStringExtra("time"));
        } else {
            MiniReminder.run(c);
        }
    }
}
