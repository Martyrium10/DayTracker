package io.github.martyrium10.daytracker;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Kalender fürs Widget „Heute“ als Bild (Widgets können nicht frei zeichnen), senkrecht wie in
 * der App: links Uhrzeiten, Zeitblöcke lila (der jetzige kräftig), Termine blau, Linie = jetzt.
 * Beginnt kurz vor jetzt und zeigt so viele Stunden, wie Platz ist. Text läuft quer, also lesbar.
 */
final class Timeline {

    static final float PX_HOUR_DP = 46; // Höhe einer Stunde
    static final float GUTTER_DP = 30; // Spalte für die Uhrzeiten

    private Timeline() {}

    private static final class Item {
        final int from;
        final int to;
        final String title;
        final String time;
        final boolean event;
        float left = 0f; // Anteil der Breite (0–1)
        float right = 1f;

        Item(int from, int to, String title, String time, boolean event) {
            this.from = from;
            this.to = to;
            this.title = title;
            this.time = time;
            this.event = event;
        }
    }

    static Bitmap draw(Context c, JSONObject day, LocalDateTime now, int widthDp, int heightDp, WidgetTheme th) {
        float dp = c.getResources().getDisplayMetrics().density;
        int w = Math.max(100, Math.round(widthDp * dp));
        int h = Math.max(60, Math.round(heightDp * dp));
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);

        // Ganztägige Termine oben als Leiste
        List<String> allDay = new ArrayList<>();
        List<Item> items = new ArrayList<>();
        JSONArray ev = day == null ? null : day.optJSONArray("events");
        for (int i = 0; ev != null && i < ev.length(); i++) {
            JSONObject e = ev.optJSONObject(i);
            if (e == null) continue;
            if (e.optBoolean("allDay")) {
                allDay.add(e.optString("title"));
                continue;
            }
            int from = DayData.minOf(e.optString("from"));
            int to = DayData.minOf(e.optString("to"));
            if (from < 0) continue;
            if (to <= from) to = from + 30;
            items.add(new Item(from, to, e.optString("title"), e.optString("from") + "–" + e.optString("to"), true));
        }
        JSONArray blocks = day == null ? null : day.optJSONArray("blocks");
        for (int i = 0; blocks != null && i < blocks.length(); i++) {
            JSONObject b = blocks.optJSONObject(i);
            if (b == null) continue;
            int from = DayData.minOf(b.optString("from"));
            if (from < 0) continue;
            items.add(new Item(from, DayData.endMin(b), b.optString("title"), b.optString("from") + "–" + b.optString("to"), false));
        }
        // Überschneidung Block ↔ Termin: Block links (62 %), Termin rechts
        for (Item a : items) {
            for (Item b : items) {
                if (a.event || !b.event || a.to <= b.from || b.to <= a.from) continue;
                a.right = 0.62f;
                b.left = 0.62f;
            }
        }

        TextPaint label = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        label.setTextSize(10 * dp);
        label.setColor(th.muted);
        Paint grid = new Paint();
        grid.setColor(th.line);
        grid.setStrokeWidth(Math.max(1, dp * 0.8f));

        float top = 0;
        if (!allDay.isEmpty()) {
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            p.setColor(th.cal);
            p.setAlpha(70);
            RectF r = new RectF(GUTTER_DP * dp, 0, w, 18 * dp);
            cv.drawRoundRect(r, 5 * dp, 5 * dp, p);
            TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            tp.setTextSize(11 * dp);
            tp.setColor(th.text);
            CharSequence t = TextUtils.ellipsize(TextUtils.join(" · ", allDay), tp, r.width() - 10 * dp, TextUtils.TruncateAt.END);
            cv.drawText(t, 0, t.length(), r.left + 6 * dp, 13 * dp, tp);
            top = 22 * dp;
        }

        float pxMin = PX_HOUR_DP * dp / 60f;
        int nowMin = DayData.nowMin(now);
        int start = Math.max(0, ((nowMin - 30) / 60) * 60); // volle Stunde kurz vor jetzt
        float x0 = GUTTER_DP * dp;
        float usable = w - x0;

        // Stundenlinien
        for (int m = start; top + (m - start) * pxMin < h; m += 60) {
            float y = top + (m - start) * pxMin;
            cv.drawLine(x0 - 4 * dp, y, w, y, grid);
            String s = String.format(java.util.Locale.ROOT, "%d", (m / 60) % 24);
            cv.drawText(s, x0 - 8 * dp - label.measureText(s), y + 10 * dp, label);
        }

        for (Item it : items) {
            float y1 = top + (it.from - start) * pxMin;
            float y2 = top + (it.to - start) * pxMin;
            if (y2 <= top || y1 >= h) continue;
            y1 = Math.max(y1, top);
            boolean current = !it.event && it.from <= nowMin && nowMin < it.to;
            int color = it.event ? th.cal : th.accent;
            RectF r = new RectF(x0 + it.left * usable + dp, y1 + dp, x0 + it.right * usable - dp, Math.max(y2 - dp, y1 + 14 * dp));
            Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
            fill.setColor(color);
            fill.setAlpha(current ? 255 : 70);
            cv.drawRoundRect(r, 6 * dp, 6 * dp, fill);
            Paint edge = new Paint(Paint.ANTI_ALIAS_FLAG);
            edge.setColor(color);
            cv.drawRect(r.left, r.top + 2 * dp, r.left + 3 * dp, r.bottom - 2 * dp, edge);
            text(cv, r, it, current, th, dp);
        }

        // Jetzt-Linie
        float ny = top + (nowMin - start) * pxMin;
        if (ny >= top && ny < h) {
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            p.setColor(th.accent);
            p.setStrokeWidth(2 * dp);
            cv.drawLine(x0 - 2 * dp, ny, w, ny, p);
            cv.drawCircle(x0 - 2 * dp, ny, 4 * dp, p);
        }
        return bmp;
    }

    /** Titel (fett, wenn jetzt) und darunter die Uhrzeit, wenn genug Höhe da ist. */
    private static void text(Canvas cv, RectF r, Item it, boolean current, WidgetTheme th, float dp) {
        TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        tp.setTextSize(12 * dp);
        tp.setColor(current ? 0xFF170D27 : th.text);
        tp.setTypeface(current ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        float avail = r.width() - 12 * dp;
        if (avail < 16 * dp) return;
        float x = r.left + 8 * dp;
        boolean twoLines = r.height() >= 32 * dp;
        Paint.FontMetrics fm = tp.getFontMetrics();
        String line1 = twoLines ? it.title : it.title + "  " + it.time;
        CharSequence t = TextUtils.ellipsize(line1, tp, avail, TextUtils.TruncateAt.END);
        float y = twoLines ? r.top + 4 * dp - fm.ascent : r.centerY() - (fm.ascent + fm.descent) / 2;
        cv.drawText(t, 0, t.length(), x, y, tp);
        if (twoLines) {
            TextPaint sp = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            sp.setTextSize(10.5f * dp);
            sp.setColor(current ? 0xCC170D27 : th.muted);
            CharSequence s = TextUtils.ellipsize(it.time, sp, avail, TextUtils.TruncateAt.END);
            cv.drawText(s, 0, s.length(), x, y + fm.descent - sp.getFontMetrics().ascent + dp, sp);
        }
    }
}
