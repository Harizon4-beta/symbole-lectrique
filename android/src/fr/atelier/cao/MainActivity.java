package fr.atelier.cao;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Enveloppe Android : l'application web embarquée, les fichiers, le partage et la touche Retour. */
public class MainActivity extends Activity {
    private static final String TAG = "AtelierCAO";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final int PICK = 1;

    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    /** Fichier reçu d'une autre application, en attente de lecture par la page. */
    private volatile Uri incoming;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(0xEE, 0xF1, 0xF4));
        setContentView(root);
        edgeToEdge();
        createWeb();
        receive(getIntent());
    }

    /** Plein écran ; la page se réduit quand le clavier s'affiche. */
    private void edgeToEdge() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                    android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    v.setPadding(i.left, i.top, i.right, i.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        }
        hideBars();
    }

    private void hideBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = w.getDecorView().getWindowInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
            }
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) {
            hideBars();
            // les touches du clavier physique (Suppr, Echap...) doivent arriver dans l'application
            if (web != null && !web.hasFocus()) web.requestFocus();
        }
    }

    private void createWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(0xEE, 0xF1, 0xF4));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Host(), "AndroidHost");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        web.loadUrl(HOME);
    }

    // ---------------------------------------------------------------- contenu embarqué

    private static final Map<String, String> TYPES = new HashMap<String, String>();
    static {
        TYPES.put("html", "text/html");
        TYPES.put("js", "text/javascript");
        TYPES.put("css", "text/css");
        TYPES.put("wasm", "application/wasm");
        TYPES.put("json", "application/json");
        TYPES.put("svg", "image/svg+xml");
        TYPES.put("txt", "text/plain");
    }

    private static WebResourceResponse reply(int code, String why, String type, InputStream in) {
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "no-cache");
        boolean text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("xml");
        return new WebResourceResponse(type, text ? "utf-8" : null, code, why, h, in != null ? in : new ByteArrayInputStream(new byte[0]));
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return reply(403, "Interdit", "text/plain", null);
            String p = u.getPath() == null ? "" : u.getPath();
            try {
                if (p.equals("/_ouvrir")) {
                    Uri f = incoming;
                    incoming = null;
                    if (f == null) return reply(404, "Absent", "text/plain", null);
                    return reply(200, "OK", "application/octet-stream", getContentResolver().openInputStream(f));
                }
                if (p.equals("/") || p.isEmpty()) p = "/index.html";
                String ext = p.substring(p.lastIndexOf('.') + 1);
                String type = TYPES.containsKey(ext) ? TYPES.get(ext) : "application/octet-stream";
                return reply(200, "OK", type, getAssets().open("www" + p));
            } catch (IOException | SecurityException e) {
                return reply(404, "Absent", "text/plain", null);
            }
        }

        /** Rien d'autre que l'application ne s'affiche dans cette fenêtre. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return !HOST.equals(r.getUrl().getHost());
        }

        /** Mémoire saturée : on relance la page ; les pièces sont enregistrées en continu. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            Log.w(TAG, "Processus de rendu perdu, relance");
            root.removeView(v);
            v.destroy();
            createWeb();
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (chooser != null) chooser.onReceiveValue(null);
            chooser = cb;
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            try {
                startActivityForResult(i, PICK);
            } catch (RuntimeException e) {
                chooser = null;
                return false;
            }
            return true;
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            Log.i(TAG, m.messageLevel() + " " + m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
            return true;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != PICK || chooser == null) return;
        Uri u = res == RESULT_OK && data != null ? data.getData() : null;
        chooser.onReceiveValue(u == null ? null : new Uri[] {u});
        chooser = null;
    }

    // ---------------------------------------------------------------- fichiers reçus

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        receive(i);
    }

    private void receive(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        Uri u = null;
        if (Intent.ACTION_VIEW.equals(i.getAction())) u = i.getData();
        else if (Intent.ACTION_SEND.equals(i.getAction())) u = (Uri) i.getParcelableExtra(Intent.EXTRA_STREAM);
        // uniquement des contenus partagés explicitement, jamais un chemin interne
        if (u == null || !ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) return;
        incoming = u;
        web.evaluateJavascript("window.__incoming && window.__incoming()", null);
    }

    private String displayName(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException e) {
            Log.w(TAG, "Nom de fichier illisible", e);
        }
        String s = u.getLastPathSegment();
        return s == null ? "fichier" : s;
    }

    // ---------------------------------------------------------------- pont JavaScript

    public final class Host {
        private Uri uri;
        private OutputStream out;
        private String mime = "";

        /** Nom du fichier reçu d'une autre application, ou chaîne vide. */
        @JavascriptInterface
        public String incoming() {
            Uri u = incoming;
            return u == null ? "" : displayName(u);
        }

        /** Ouvre un fichier dans Téléchargements/Atelier CAO. */
        @JavascriptInterface
        public synchronized boolean begin(String name, String type) {
            abort();
            mime = "application/pdf".equals(type) ? type : "application/octet-stream";
            String known = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            // le type connu du système pour cette extension, sinon Android ajouterait une seconde extension
            v.put(MediaStore.MediaColumns.MIME_TYPE, known != null ? known : "application/octet-stream");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Atelier CAO");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            try {
                uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                out = uri == null ? null : getContentResolver().openOutputStream(uri);
            } catch (IOException | RuntimeException e) {
                Log.e(TAG, "Création impossible", e);
                abort();
            }
            return out != null;
        }

        @JavascriptInterface
        public synchronized boolean chunk(String b64) {
            if (out == null) return false;
            try {
                out.write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (IOException | RuntimeException e) {
                Log.e(TAG, "Écriture impossible", e);
                abort();
                return false;
            }
        }

        /** Termine l'écriture. Renvoie l'emplacement, ou un message d'erreur précédé de « ! ». */
        @JavascriptInterface
        public synchronized String end(boolean share) {
            if (out == null || uri == null) return "!Le fichier n’a pas pu être écrit.";
            final Uri u = uri;
            try {
                out.close();
                out = null;
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(u, v, null, null);
            } catch (IOException | RuntimeException e) {
                Log.e(TAG, "Fermeture impossible", e);
                abort();
                return "!Le fichier n’a pas pu être enregistré.";
            }
            uri = null;
            final String name = displayName(u);
            if (share) {
                final String type = mime;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Intent i = new Intent(Intent.ACTION_SEND);
                        i.setType(type);
                        i.putExtra(Intent.EXTRA_STREAM, u);
                        i.putExtra(Intent.EXTRA_TITLE, name);
                        i.setClipData(ClipData.newRawUri(name, u));
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(i, name));
                    }
                });
            }
            return "Téléchargements/Atelier CAO/" + name;
        }

        private void abort() {
            try {
                if (out != null) out.close();
            } catch (IOException e) {
                Log.w(TAG, "Fermeture", e);
            }
            out = null;
            if (uri != null) {
                try {
                    getContentResolver().delete(uri, null, null);
                } catch (RuntimeException e) {
                    Log.w(TAG, "Nettoyage", e);
                }
            }
            uri = null;
        }
    }

    // ---------------------------------------------------------------- cycle de vie

    /** Retour ferme d'abord le panneau ouvert ; à l'accueil, l'application passe en arrière-plan. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.__back ? window.__back() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String v) {
                if (!"true".equals(v)) moveTaskToBack(true);
            }
        });
    }

    @Override
    protected void onDestroy() {
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
