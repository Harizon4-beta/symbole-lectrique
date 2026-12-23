package io.github.harizon4beta.schemelec;

import android.annotation.TargetApi;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Ce que l'application web peut demander à la tablette pour un export : l'enregistrer, l'ouvrir, l'envoyer ou l'imprimer.
 * Le fichier arrive par morceaux dans le cache (begin, append), puis run agit dessus. Chaque run reçoit une réponse.
 */
final class Bridge {
    static final int CREATE = 2;
    private static final String TAG = "Schemelec";
    private static final long DAY = 24 * 60 * 60 * 1000L;

    private final MainActivity activity;
    private final File dir;
    /** Export qui attend l'emplacement choisi par la personne (Android 9 et moins). */
    private String waiting;

    Bridge(MainActivity activity) {
        this.activity = activity;
        dir = folder(activity);
        File[] old = dir.listFiles();
        if (old != null) for (File d : old) if (d.lastModified() < System.currentTimeMillis() - DAY) delete(d);
    }

    /** Chaque export a son dossier : le fichier garde son nom, sans jamais en écraser un autre. */
    static File folder(Context c) {
        return new File(c.getCacheDir(), "exports");
    }

    private static void delete(File d) {
        File[] all = d.listFiles();
        if (all != null) for (File f : all) delete(f);
        if (!d.delete()) Log.w(TAG, "Fichier non effacé : " + d);
    }

    private File file(String id) throws IOException {
        File[] f = id.matches("[0-9a-z]+") ? new File(dir, id).listFiles() : null;
        if (f == null || f.length != 1) throw new IOException("Export inconnu : " + id);
        return f[0];
    }

    /** Une fenêtre s'ouvre ou se ferme : les bandes des barres système s'assombrissent avec le reste. */
    @JavascriptInterface
    public void veil(boolean on) {
        activity.runOnUiThread(() -> activity.veil(on));
    }

    /** Prépare un fichier vide et renvoie son numéro, ou une chaîne vide si l'espace manque. */
    @JavascriptInterface
    public String begin(String name) {
        String id = Long.toString(System.nanoTime(), 36);
        File d = new File(dir, id);
        try {
            if (!d.mkdirs() || !new File(d, name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-")).createNewFile()) return "";
            return id;
        } catch (IOException e) {
            Log.w(TAG, "Export impossible", e);
            return "";
        }
    }

    @JavascriptInterface
    public boolean append(String id, String base64) {
        try (OutputStream out = new FileOutputStream(file(id), true)) {
            out.write(Base64.decode(base64, Base64.DEFAULT));
            return true;
        } catch (IOException | IllegalArgumentException e) {
            Log.w(TAG, "Export impossible", e);
            return false;
        }
    }

    /** `action` : save, open, share ou print. `format` : A4 ou A3, pour l'impression. */
    @JavascriptInterface
    public void run(String id, String action, String type, String format) {
        try {
            File f = file(id);
            // L'enregistrement direct reste sur ce fil d'arrière-plan ; le reste touche à l'écran.
            if (action.equals("save") && Build.VERSION.SDK_INT >= 29) done(id, toDownloads(f, type), activity.getString(R.string.telechargements));
            else activity.runOnUiThread(() -> onScreen(id, f, action, type, format));
        } catch (IOException e) {
            failed(id, R.string.echec, e);
        }
    }

    private void onScreen(String id, File f, String action, String type, String format) {
        try {
            switch (action) {
                case "save":
                    waiting = id;
                    activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, f.getName()), CREATE);
                    return;
                case "print":
                    PrintAttributes.MediaSize sheet = "A3".equals(format) ? PrintAttributes.MediaSize.ISO_A3 : PrintAttributes.MediaSize.ISO_A4;
                    activity.getSystemService(PrintManager.class).print(f.getName(), new PdfPrint(f), new PrintAttributes.Builder().setMediaSize(sheet.asLandscape()).build());
                    break;
                default:
                    Uri u = ExportProvider.uri(activity, f);
                    boolean open = action.equals("open");
                    Intent i = open ? new Intent(Intent.ACTION_VIEW).setDataAndType(u, type) : new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, u);
                    i.setClipData(ClipData.newRawUri(f.getName(), u));
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    activity.startActivity(open ? i : Intent.createChooser(i, null));
            }
            done(id, f.getName(), null);
        } catch (ActivityNotFoundException e) {
            failed(id, R.string.sans_application, e);
        } catch (RuntimeException e) {
            failed(id, R.string.echec, e);
        }
    }

    /** Suite de ACTION_CREATE_DOCUMENT : `to` est nul si la personne a renoncé. */
    void created(Uri to) {
        String id = waiting;
        waiting = null;
        if (id == null) return;
        if (to == null) {
            answer(id, false, null, null, null);
            return;
        }
        new Thread(() -> {
            try {
                File f = file(id);
                copy(f, to);
                done(id, f.getName(), null);
            } catch (IOException | RuntimeException e) {
                failed(id, R.string.echec, e);
            }
        }).start();
    }

    @TargetApi(29)
    private String toDownloads(File f, String type) throws IOException {
        ContentResolver r = activity.getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName());
        v.put(MediaStore.MediaColumns.MIME_TYPE, type);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u;
        try {
            u = r.insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
        } catch (RuntimeException e) {
            throw new IOException(e);
        }
        if (u == null) throw new IOException("Téléchargements indisponible");
        try {
            copy(f, u);
        } catch (IOException e) {
            r.delete(u, null, null);
            throw e;
        }
        v.clear();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        r.update(u, v, null, null);
        // Android numérote le fichier si son nom était déjà pris.
        try (Cursor c = r.query(u, new String[] {MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            return c != null && c.moveToFirst() ? c.getString(0) : f.getName();
        }
    }

    private void copy(File from, Uri to) throws IOException {
        try (InputStream in = new FileInputStream(from); OutputStream out = activity.getContentResolver().openOutputStream(to)) {
            if (out == null) throw new IOException("Écriture refusée : " + to);
            pour(in, out);
        }
    }

    static void pour(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    }

    private void done(String id, String name, String place) {
        answer(id, true, name, place, null);
    }

    private void failed(String id, int why, Exception e) {
        Log.w(TAG, "Action impossible", e);
        answer(id, false, null, null, activity.getString(why));
    }

    private void answer(String id, boolean ok, String name, String place, String error) {
        try {
            activity.tell(new JSONObject().put("id", id).put("ok", ok).putOpt("name", name).putOpt("place", place).putOpt("error", error));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
