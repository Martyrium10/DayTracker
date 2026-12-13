package io.github.martyrium10.daytracker;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/** Widget „Heute“: Datum, jetziger und nächster Zeitblock, Ziele, Termine, Tages-To-dos. */
public class TodayWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) WidgetRender.today(c, m, id);
        WidgetRender.scheduleNext(c);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) {
        WidgetRender.today(c, m, id); // Größe geändert: mehr oder weniger Zeilen
    }

    @Override
    public void onDisabled(Context c) {
        WidgetRender.scheduleNext(c);
    }
}
