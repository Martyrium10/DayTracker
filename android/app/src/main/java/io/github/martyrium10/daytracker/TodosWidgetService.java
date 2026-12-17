package io.github.martyrium10.daytracker;

import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.time.LocalDate;
import org.json.JSONArray;
import org.json.JSONObject;

/** Liefert die Zeilen der scrollbaren To-do-Liste. */
public class TodosWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context c;
        private JSONArray items = new JSONArray();
        private WidgetTheme th;

        Factory(Context c) {
            this.c = c;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            JSONObject snap = DayData.snapshot(c);
            JSONArray all = snap == null ? null : snap.optJSONArray("all");
            items = all == null ? new JSONArray() : all;
            th = WidgetTheme.get(c);
        }

        @Override
        public void onDestroy() {}

        @Override
        public int getCount() {
            return items.length();
        }

        @Override
        public RemoteViews getViewAt(int pos) {
            RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_todo_item);
            JSONObject t = items.optJSONObject(pos);
            if (t == null) return r;
            boolean done = t.optBoolean("done");
            String id = t.optString("id");
            if (th == null) th = WidgetTheme.get(c);
            WidgetRender.tintCheck(r, R.id.wg_check, done, th);
            r.setTextColor(R.id.wg_text, th.text);
            r.setTextColor(R.id.wg_meta, th.muted);
            r.setTextViewText(R.id.wg_text, WidgetRender.strike(t.optString("title"), done));
            r.setFloat(R.id.wg_text, "setAlpha", done ? 0.5f : 1f);
            String meta = meta(t);
            r.setViewVisibility(R.id.wg_meta, meta.isEmpty() ? View.GONE : View.VISIBLE);
            r.setTextViewText(R.id.wg_meta, meta);
            r.setOnClickFillInIntent(R.id.wg_check, new Intent()
                .putExtra(WidgetActionActivity.EXTRA_ACTION, "toggle").putExtra("id", id));
            r.setOnClickFillInIntent(R.id.wg_main, new Intent()
                .putExtra(WidgetActionActivity.EXTRA_ACTION, "open").putExtra("id", id));
            return r;
        }

        /** „!! · ⚑ 20.12. · 📅 morgen · ↻ · heute geplant“ (Priorität 1–5, 3 ohne Zeichen; ⚑ Deadline, 📅 vorgenommen für) */
        private String meta(JSONObject t) {
            StringBuilder sb = new StringBuilder();
            sb.append(prioMark(t.opt("prio")));
            String dl = t.optString("deadline");
            if (!dl.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(deadlineText(dl));
            }
            String due = t.optString("due");
            if (!due.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(dueText(due));
                if (!t.optString("dueTime").isEmpty()) sb.append(' ').append(t.optString("dueTime"));
            }
            if (t.optBoolean("repeat")) sb.append(sb.length() > 0 ? " · ↻" : "↻");
            if (t.optBoolean("planned")) sb.append(sb.length() > 0 ? " · heute" : "heute");
            return sb.toString();
        }

        private String prioMark(Object p) {
            int n = 3;
            if (p instanceof Number) n = ((Number) p).intValue();
            else if ("hoch".equals(p)) n = 5;
            else if ("niedrig".equals(p)) n = 2;
            switch (n) {
                case 5: return "!!";
                case 4: return "!";
                case 2: return "↓";
                case 1: return "↓↓";
                default: return "";
            }
        }

        private String dueText(String due) {
            try {
                LocalDate d = LocalDate.parse(due);
                LocalDate today = LocalDate.now();
                long diff = java.time.temporal.ChronoUnit.DAYS.between(today, d);
                if (diff < 0) return "📅 verpasst";
                if (diff == 0) return "📅 heute";
                if (diff == 1) return "📅 morgen";
                return "📅 " + d.getDayOfMonth() + "." + d.getMonthValue() + ".";
            } catch (Exception e) {
                return due;
            }
        }

        private String deadlineText(String dl) {
            try {
                LocalDate d = LocalDate.parse(dl);
                long diff = java.time.temporal.ChronoUnit.DAYS.between(LocalDate.now(), d);
                if (diff < 0) return "⚑ drüber";
                if (diff == 0) return "⚑ heute";
                if (diff == 1) return "⚑ morgen";
                return "⚑ " + d.getDayOfMonth() + "." + d.getMonthValue() + ".";
            } catch (Exception e) {
                return dl;
            }
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int pos) {
            JSONObject t = items.optJSONObject(pos);
            return t == null ? pos : t.optString("id").hashCode();
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
