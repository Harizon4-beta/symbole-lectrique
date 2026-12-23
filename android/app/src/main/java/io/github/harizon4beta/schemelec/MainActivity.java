package io.github.harizon4beta.schemelec;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** Affiche l'application web embarquée et la relie à la tablette : barres système, touche Retour, fichiers. */
public final class MainActivity extends Activity {
    /** Nom réservé par Android aux contenus embarqués : aucune requête ne quitte la tablette. */
    private static final String HOST = "appassets.androidplatform.net";
    /** En dessous de cette version, la vue web du système ne sait pas lire l'application. */
    private static final int WEBVIEW_MIN = 91;
    private static final int OPEN = 1;
    private static final String CRASHED = "affichage plante";

    private LinearLayout root;
    private View top;
    private View bottom;
    private WebView web;
    private Bridge bridge;
    private ValueCallback<Uri[]> picking;

    @Override
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        top = new View(this);
        top.setBackgroundResource(R.drawable.bandeau);
        bottom = new View(this);
        web = new WebView(this);
        root.addView(top, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0));
        root.addView(web, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        root.addView(bottom, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0));
        setContentView(root);
        systemBars();
        colors();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Files());
        bridge = new Bridge(this);
        web.addJavascriptInterface(bridge, "SchemelecAndroid");
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        web.loadUrl("https://" + HOST + (getIntent().getBooleanExtra(CRASHED, false) ? "/#accueil" : "/"));
        if (webViewVersion() < WEBVIEW_MIN) askForUpdate();
    }

    @Override
    protected void onDestroy() {
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /* ── Barres système et thème ── */

    /** Depuis Android 11, l'application s'étend derrière les barres système : deux bandes en reprennent les couleurs. */
    private void systemBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT < 30) {
            w.setStatusBarColor(getColor(R.color.bandeau_milieu));
            return;
        }
        w.setDecorFitsSystemWindows(false);
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        w.setNavigationBarContrastEnforced(false);
        root.setOnApplyWindowInsetsListener((v, all) -> {
            Insets i = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            height(top, i.top);
            height(bottom, i.bottom);
            root.setPadding(i.left, 0, i.right, 0);
            return WindowInsets.CONSUMED;
        });
    }

    private static void height(View v, int h) {
        if (v.getLayoutParams().height == h) return;
        v.getLayoutParams().height = h;
        v.requestLayout();
    }

    void veil(boolean on) {
        for (View v : new View[] {top, bottom}) v.setForeground(on ? new ColorDrawable(getColor(R.color.voile)) : null);
    }

    private boolean dark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    private void colors() {
        int panel = getColor(R.color.panneau);
        root.setBackgroundColor(panel);
        web.setBackgroundColor(getColor(R.color.fond));
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            w.getInsetsController().setSystemBarsAppearance(dark() ? 0 : light, light | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        } else if (Build.VERSION.SDK_INT >= 26) {
            w.setNavigationBarColor(panel);
            w.getDecorView().setSystemUiVisibility(dark() ? 0 : View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    /** L'application suit le thème clair ou sombre de la tablette, même s'il change en cours de route. */
    private void theme() {
        web.evaluateJavascript("if(document.documentElement)document.documentElement.dataset.theme='" + (dark() ? "dark" : "light") + "'", null);
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        colors();
        theme();
    }

    /* ── Touche et geste Retour ── */

    /** L'application ferme d'abord ce qu'elle a d'ouvert ; depuis l'accueil, Retour rend la main à la tablette. */
    private void back() {
        web.evaluateJavascript("dispatchEvent(new CustomEvent('schemelec-retour',{cancelable:true}))", unhandled -> {
            if (!"false".equals(unhandled)) moveTaskToBack(true);
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        back(); // Android 12 et moins ; les suivants passent par registerOnBackInvokedCallback.
    }

    /* ── Fichiers ── */

    /** Prévient l'application web qu'une action demandée par elle est terminée. */
    void tell(JSONObject answer) {
        runOnUiThread(() -> web.evaluateJavascript("dispatchEvent(new CustomEvent('schemelec-fichier',{detail:" + answer + "}))", null));
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN) picked(WebChromeClient.FileChooserParams.parseResult(result, data));
        else if (request == Bridge.CREATE) bridge.created(result == RESULT_OK && data != null ? data.getData() : null);
    }

    private void picked(Uri[] files) {
        if (picking != null) picking.onReceiveValue(files);
        picking = null;
    }

    private final class Files extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams params) {
            picked(null);
            picking = done;
            // Beaucoup de gestionnaires de fichiers ignorent le type JSON : tout est proposé, l'application vérifie le contenu.
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try {
                startActivityForResult(i, OPEN);
            } catch (ActivityNotFoundException e) {
                picked(null);
                Toast.makeText(MainActivity.this, R.string.sans_fichiers, Toast.LENGTH_LONG).show();
            }
            return true;
        }
    }

    /* ── Contenu embarqué ── */

    private final class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            return HOST.equals(r.getUrl().getHost()) ? asset(r.getUrl().getPath()) : null;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return !HOST.equals(r.getUrl().getHost());
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            theme();
        }

        /** Mémoire reprise par Android : le projet rouvre. Plantage : l'accueil s'ouvre, au cas où le projet serait en cause. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
            getIntent().putExtra(CRASHED, detail.didCrash());
            recreate();
            return true;
        }
    }

    private WebResourceResponse asset(String path) {
        String p = path == null || path.equals("/") ? "/index.html" : path;
        try {
            return response(200, "OK", type(p), getAssets().open("web" + p));
        } catch (IOException e) {
            return response(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
        }
    }

    private static WebResourceResponse response(int code, String reason, String type, InputStream body) {
        return new WebResourceResponse(type, type.startsWith("font/") ? null : "utf-8", code, reason, Collections.singletonMap("Cache-Control", "no-store"), body);
    }

    private static String type(String path) {
        switch (path.substring(path.lastIndexOf('.') + 1)) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "woff2": return "font/woff2";
            case "ttf": return "font/ttf";
            default: return "application/octet-stream";
        }
    }

    /* ── Version de la vue web ── */

    private int webViewVersion() {
        Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(web.getSettings().getUserAgentString());
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    private void askForUpdate() {
        PackageInfo info = Build.VERSION.SDK_INT >= 26 ? WebView.getCurrentWebViewPackage() : null;
        Uri store = Uri.parse("market://details?id=" + (info == null ? "com.android.chrome" : info.packageName));
        new AlertDialog.Builder(this)
            .setTitle(R.string.vue_titre)
            .setMessage(R.string.vue_texte)
            .setPositiveButton(R.string.vue_maj, (d, b) -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, store));
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(this, R.string.sans_magasin, Toast.LENGTH_LONG).show();
                }
            })
            .setNegativeButton(R.string.vue_essayer, null)
            .setCancelable(false)
            .show();
    }
}
