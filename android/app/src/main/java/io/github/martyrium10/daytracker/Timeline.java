package io.github.martyrium10.daytracker;

import android.content.Context;
import android.content.res.Resources;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;
import java.time.LocalDateTime;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Tages-Zeitleiste fürs Widget „Heute“ als Bild (Widgets können nicht frei zeichnen):
 * oben Stunden, darunter Zeitblöcke (lila) und Termine (blau), senkrechte Linie = jetzt.
 * Gezeigt werden 8 Stunden ab einer Stunde vor jetzt.
 */
final class Timeline {

    static final int HOURS = 8;

    private Timeline() {}

    static Bitmap draw(Context c, JSONObject day, LocalDateTime now, int widthDp) {
        Resources r = c.getResources();
        float dp = r.getDisplayMetrics().density;
        int w = Math.max(100, Math.round(widthDp * dp));
        int h = Math.round(62 * dp);
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);

        int nowMin = DayData.nowMin(now);
        int start = Math.max(0, (nowMin / 60 - 1) * 60);
        int end = start + HOURS * 60;
        float pxPerMin = w / (float) (end - start);

        int text = r.getColor(R.color.wg_text, null);
        int muted = r.getColor(R.color.wg_muted, null);
        int line = r.getColor(R.color.wg_line, null);
        int accent = r.getColor(R.color.wg_accent, null);
        int cal = r.getColor(R.color.wg_cal, null);

        TextPaint label = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        label.setTextSize(10 * dp);
        label.setColor(muted);
        Paint grid = new Paint();
        grid.setColor(line);
        grid.setStrokeWidth(Math.max(1, dp * 0.8f));

        float laneTop = 14 * dp;
        float blockH = 24 * dp;
        float evTop = laneTop + blockH + 4 * dp;
        float evH = 16 * dp;

        // Stunden
        for (int m = start; m <= end; m += 60) {
            float x = (m - start) * pxPerMin;
            cv.drawLine(x, laneTop - 2 * dp, x, h, grid);
            if (m < end) cv.drawText(String.valueOf((m / 60) % 24), x + 3 * dp, 10 * dp, label);
        }

        // Zeitblöcke
        JSONArray blocks = day == null ? null : day.optJSONArray("blocks");
        for (int i = 0; blocks != null && i < blocks.length(); i++) {
            JSONObject b = blocks.optJSONObject(i);
            if (b == null) continue;
            int from = DayData.minOf(b.optString("from"));
            if (from < 0) continue;
            bar(cv, from, DayData.endMin(b), start, end, pxPerMin, laneTop, blockH, accent, text, b.optString("title"), dp,
                from <= nowMin && nowMin < DayData.endMin(b));
        }

        // Termine (ganztägige als dünner Strich oben in der Terminspur)
        JSONArray ev = day == null ? null : day.optJSONArray("events");
        for (int i = 0; ev != null && i < ev.length(); i++) {
            JSONObject e = ev.optJSONObject(i);
            if (e == null) continue;
            if (e.optBoolean("allDay")) {
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                p.setColor(cal);
                p.setAlpha(140);
                cv.drawRoundRect(new RectF(0, evTop + evH - 3 * dp, w, evTop + evH), dp, dp, p);
                continue;
            }
            int from = DayData.minOf(e.optString("from"));
            int to = DayData.minOf(e.optString("to"));
            if (from < 0) continue;
            if (to <= from) to = from + 30;
            bar(cv, from, to, start, end, pxPerMin, evTop, evH, cal, text, e.optString("title"), dp, false);
        }

        // Jetzt-Linie
        Paint nowP = new Paint(Paint.ANTI_ALIAS_FLAG);
        nowP.setColor(accent);
        nowP.setStrokeWidth(2 * dp);
        float nx = (nowMin - start) * pxPerMin;
        cv.drawLine(nx, laneTop - 4 * dp, nx, h, nowP);
        cv.drawCircle(nx, laneTop - 4 * dp, 3 * dp, nowP);
        return bmp;
    }

    private static void bar(Canvas cv, int from, int to, int start, int end, float ppm, float top, float height,
                            int color, int textColor, String title, float dp, boolean current) {
        if (to <= start || from >= end) return;
        float x1 = (Math.max(from, start) - start) * ppm + dp;
        float x2 = (Math.min(to, end) - start) * ppm - dp;
        if (x2 - x1 < 2 * dp) x2 = x1 + 2 * dp;
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        fill.setColor(color);
        fill.setAlpha(current ? 255 : 90);
        RectF rect = new RectF(x1, top, x2, top + height);
        cv.drawRoundRect(rect, 5 * dp, 5 * dp, fill);
        TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        tp.setTextSize((height > 18 * dp ? 11 : 9.5f) * dp);
        tp.setColor(current ? 0xFF170D27 : textColor);
        if (current) tp.setTypeface(Typeface.DEFAULT_BOLD);
        float avail = x2 - x1 - 8 * dp;
        if (avail < 14 * dp || title == null) return;
        CharSequence t = TextUtils.ellipsize(title, tp, avail, TextUtils.TruncateAt.END);
        Paint.FontMetrics fm = tp.getFontMetrics();
        float y = top + height / 2 - (fm.ascent + fm.descent) / 2;
        cv.drawText(t, 0, t.length(), x1 + 4 * dp, y, tp);
    }
}
