package io.github.martyrium10.daytracker;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Widget „To-dos“: alle aktiven To-dos, scrollbar, abhakbar. */
public class TodosWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) WidgetRender.todos(c, m, id);
        m.notifyAppWidgetViewDataChanged(ids, R.id.wg_list);
    }
}
