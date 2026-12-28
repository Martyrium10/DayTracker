package io.github.martyrium10.daytracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Abendroutine: Wecker (neu einblenden), weggewischt oder Neustart/Uhrzeit geändert (still zeigen). */
public class EveningReceiver extends BroadcastReceiver {

    static final String ACTION_ALARM = "io.github.martyrium10.daytracker.EVENING_ALARM";
    static final String ACTION_SWIPED = "io.github.martyrium10.daytracker.EVENING_SWIPED";

    @Override
    public void onReceive(Context c, Intent intent) {
        EveningReminder.refresh(c, ACTION_ALARM.equals(intent.getAction()));
    }
}
