package io.github.martyrium10.daytracker;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;

/**
 * Speichert den Jahresfilm in die Galerie (Filme/Tagwerk). Die Web-App schickt ihn in Stücken:
 * begin → write … → finish. Bis finish ist die Datei für andere Apps unsichtbar; abort löscht sie.
 * Ab Android 10 ohne Berechtigung (eigene Datei im MediaStore).
 */
@CapacitorPlugin(name = "FilmSaver")
public class FilmSaverPlugin extends Plugin {

    private Uri uri;
    private OutputStream out;

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    @PluginMethod
    public synchronized void begin(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Speichern in die Galerie geht erst ab Android 10");
            return;
        }
        discard(); // Rest eines abgebrochenen Versuchs
        ContentValues v = new ContentValues();
        v.put(MediaStore.Video.Media.DISPLAY_NAME, call.getString("name", "Tagwerk Film.mp4"));
        v.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
        v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Tagwerk");
        v.put(MediaStore.Video.Media.IS_PENDING, 1);
        try {
            uri = resolver().insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            out = uri == null ? null : resolver().openOutputStream(uri, "w");
            if (out == null) throw new IOException("Datei konnte nicht angelegt werden");
            call.resolve();
        } catch (Exception e) {
            discard();
            call.reject("Galerie nicht erreichbar: " + e.getMessage());
        }
    }

    @PluginMethod
    public synchronized void write(PluginCall call) {
        String data = call.getString("data");
        if (out == null || data == null) {
            call.reject("Kein Film offen");
            return;
        }
        try {
            out.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            discard();
            call.reject("Schreiben fehlgeschlagen (Speicher voll?): " + e.getMessage());
        }
    }

    @PluginMethod
    public synchronized void finish(PluginCall call) {
        if (out == null) {
            call.reject("Kein Film offen");
            return;
        }
        try {
            out.close();
            out = null;
            ContentValues v = new ContentValues();
            v.put(MediaStore.Video.Media.IS_PENDING, 0);
            resolver().update(uri, v, null, null);
            uri = null;
            call.resolve();
        } catch (Exception e) {
            discard();
            call.reject("Speichern fehlgeschlagen: " + e.getMessage());
        }
    }

    @PluginMethod
    public synchronized void abort(PluginCall call) {
        discard();
        call.resolve();
    }

    private void discard() {
        try {
            if (out != null) out.close();
        } catch (IOException ignored) {
            // Datei wird ohnehin gelöscht
        }
        out = null;
        if (uri != null) resolver().delete(uri, null, null);
        uri = null;
    }
}
