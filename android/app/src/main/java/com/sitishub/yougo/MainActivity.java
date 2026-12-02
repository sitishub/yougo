package com.sitishub.yougo;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {

    static final String HOME = "https://m.youtube.com/";
    static final String FILTER_URL = "https://raw.githubusercontent.com/sitishub/yougo/main/filter/yougo.js";
    static final String FILTER_MARKER = "__YOUGO_FILTER__";

    static MainActivity instance;

    /**
     * A WebView that always tells the page engine it is on screen. Without this, Android's WebView
     * pauses the video as soon as the screen turns off or another app comes to the front.
     */
    static class BgWebView extends WebView {
        BgWebView(android.content.Context c) { super(c); }

        @Override
        protected void onWindowVisibilityChanged(int visibility) {
            super.onWindowVisibilityChanged(View.VISIBLE);
        }
    }

    private WebView web;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;
    private volatile boolean playing = false;
    private volatile boolean resumed = false;
    private volatile String title = "YouGo";
    private String filterJs = "";
    private boolean docStartScript = false;
    private final Handler ui = new Handler(Looper.getMainLooper());

    // Ad / tracking hosts blocked at network level
    private static final String[] BLOCK_HOSTS = {
            "doubleclick.net", "googleadservices.com", "googlesyndication.com",
            "google-analytics.com", "googletagmanager.com", "googletagservices.com",
            "imasdk.googleapis.com", "adservice.google.com", "pagead2.googlesyndication.com",
            "ads.youtube.com", "adsense.google.com", "admob.com", "app-measurement.com",
            "partnerad.l.google.com", "pubads.g.doubleclick.net", "securepubads.g.doubleclick.net",
            "static.doubleclick.net", "stats.g.doubleclick.net", "ad.doubleclick.net",
            "jnn-pa.googleapis.com"
    };
    // Ad paths on youtube.com itself
    private static final String[] BLOCK_PATHS = {
            "/pagead/", "/api/stats/ads", "/ptracking", "/get_midroll_info", "/api/stats/atr",
            "/youtubei/v1/player/ad_break", "/pcs/activeview", "/ad_data_", "/generate_204?ad",
            "/csi_204", "/api/stats/qoe?adformat"
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;
        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        } catch (Throwable ignored) {}

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);

        filterJs = loadFilter();

        try {
            web = new BgWebView(this);
        } catch (Throwable t) {
            // WebView missing or being updated: show a plain message instead of crashing
            showFatal("Android System WebView lipsește sau se actualizează. Actualizează-l din Magazin Play și deschide din nou YouGo.");
            return;
        }
        web.setBackgroundColor(Color.BLACK);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setupWebView();

        askNotificationPermission();
        updateFilterInBackground();

        String start = urlFromIntent(getIntent());
        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(start != null ? start : HOME);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void setupWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        // Look like regular Chrome so Google sign-in is allowed
        String ua = s.getUserAgentString();
        ua = ua.replace("; wv", "").replaceAll("Version/\\d+(\\.\\d+)*\\s", "");
        s.setUserAgentString(ua);
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
                WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, Collections.<String>emptySet());
            }
        } catch (Throwable ignored) {}

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "YouGoNative");

        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) && !filterJs.isEmpty()) {
                Set<String> origins = new HashSet<>();
                origins.add("https://m.youtube.com");
                origins.add("https://www.youtube.com");
                origins.add("https://youtube.com");
                WebViewCompat.addDocumentStartJavaScript(web, filterJs, origins);
                docStartScript = true;
            }
        } catch (Throwable ignored) {
            docStartScript = false;
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                try {
                    Uri u = req.getUrl();
                    if (isBlocked(u)) return emptyResponse();
                } catch (Throwable ignored) {}
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
                String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
                if (scheme.equals("intent") || scheme.equals("vnd.youtube")) {
                    return true; // never hand off to the official app
                }
                if (!scheme.startsWith("http")) {
                    openExternal(u);
                    return true;
                }
                if (host.endsWith("youtube.com") || host.equals("youtu.be") || host.endsWith("google.com")
                        || host.endsWith("google.ro") || host.endsWith("gstatic.com") || host.endsWith("googleusercontent.com")
                        || host.endsWith("accounts.youtube.com") || host.endsWith("consent.youtube.com")) {
                    if (host.equals("youtu.be")) {
                        view.loadUrl("https://m.youtube.com/watch?v=" + u.getLastPathSegment());
                        return true;
                    }
                    return false;
                }
                // youtube redirect links (/redirect?q=...) and other sites open in the normal browser
                openExternal(u);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (!docStartScript && !filterJs.isEmpty() && url != null && url.contains("youtube.com")) {
                    try { view.evaluateJavascript(filterJs, null); } catch (Throwable ignored) {}
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!docStartScript && !filterJs.isEmpty() && url != null && url.contains("youtube.com")) {
                    try { view.evaluateJavascript(filterJs, null); } catch (Throwable ignored) {}
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) {
                    String html = "<html><body style='background:#0f0f0f;color:#eee;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center'>"
                            + "<div style='font-size:22px;margin-bottom:10px'>Nu e conexiune la internet</div>"
                            + "<div style='opacity:.6;margin-bottom:24px'>Verifică Wi-Fi-ul sau datele mobile</div>"
                            + "<a href='" + HOME + "' style='background:#ff0033;color:#fff;padding:12px 28px;border-radius:24px;text-decoration:none'>Încearcă din nou</a>"
                            + "</body></html>";
                    view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                // The page engine crashed or was killed: rebuild instead of taking the app down
                try {
                    root.removeView(web);
                    web.destroy();
                } catch (Throwable ignored) {}
                try {
                    web = new BgWebView(MainActivity.this);
                    web.setBackgroundColor(Color.BLACK);
                    root.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                    setupWebView();
                    web.loadUrl(HOME);
                } catch (Throwable t) {
                    finish();
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) { callback.onCustomViewHidden(); return; }
                customView = view;
                customCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                setFullscreenUi(true);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                watchTurnUpright();
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }

            @Override
            public android.graphics.Bitmap getDefaultVideoPoster() {
                // Avoids a crash on some devices when the poster is null
                return android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888);
            }
        });
    }

    /* Full screen is left when the phone, once held sideways, is turned upright again (as in the YouTube app).
       Holding it upright from the start does not count: the person has not turned it yet. */
    private android.view.OrientationEventListener turnWatch;
    private boolean sawSideways = false;

    private void watchTurnUpright() {
        sawSideways = false;
        try {
            if (turnWatch == null) {
                turnWatch = new android.view.OrientationEventListener(this) {
                    @Override
                    public void onOrientationChanged(int deg) {
                        if (deg < 0 || customView == null) return;
                        if ((deg > 60 && deg < 120) || (deg > 240 && deg < 300)) sawSideways = true;
                        else if (sawSideways && (deg < 25 || deg > 335) && !isInPip()) ui.post(() -> exitFullscreen());
                    }
                };
            }
            if (turnWatch.canDetectOrientation()) turnWatch.enable();
        } catch (Throwable ignored) {}
    }

    private boolean isInPip() {
        try { return Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode(); } catch (Throwable t) { return false; }
    }

    // The full-screen video view takes the Back key for itself, which left the app stuck in full screen
    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent e) {
        if (customView != null && e.getKeyCode() == android.view.KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == android.view.KeyEvent.ACTION_UP) exitFullscreen();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void exitFullscreen() {
        if (customView == null) return;
        try { if (turnWatch != null) turnWatch.disable(); } catch (Throwable ignored) {}
        try { root.removeView(customView); } catch (Throwable ignored) {}
        customView = null;
        try { if (customCallback != null) customCallback.onCustomViewHidden(); } catch (Throwable ignored) {}
        customCallback = null;
        web.setVisibility(View.VISIBLE);
        setFullscreenUi(false);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
    }

    @SuppressWarnings("deprecation")
    private void setFullscreenUi(boolean on) {
        View d = getWindow().getDecorView();
        if (on) {
            d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    static boolean isBlocked(Uri u) {
        String host = u.getHost();
        if (host == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        for (String h : BLOCK_HOSTS) {
            if (host.equals(h) || host.endsWith("." + h)) return true;
        }
        if (host.endsWith("youtube.com") || host.endsWith("google.com")) {
            String p = u.getPath() == null ? "" : u.getPath();
            String full = p + (u.getQuery() == null ? "" : "?" + u.getQuery());
            for (String b : BLOCK_PATHS) {
                if (full.contains(b)) return true;
            }
        }
        return false;
    }

    private static WebResourceResponse emptyResponse() {
        WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
        try {
            r.setStatusCodeAndReasonPhrase(204, "No Content");
            java.util.Map<String, String> h = new java.util.HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            r.setResponseHeaders(h);
        } catch (Throwable ignored) {}
        return r;
    }

    private void openExternal(Uri u) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException ignored) {
        } catch (Throwable ignored) {}
    }

    private String urlFromIntent(Intent intent) {
        if (intent == null) return null;
        try {
            if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
                Uri d = intent.getData();
                String host = d.getHost() == null ? "" : d.getHost();
                if (host.equals("youtu.be")) return "https://m.youtube.com/watch?v=" + d.getLastPathSegment();
                return d.toString().replace("://www.youtube.com", "://m.youtube.com").replace("://youtube.com", "://m.youtube.com");
            }
            if (Intent.ACTION_SEND.equals(intent.getAction())) {
                String t = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (t != null) {
                    Matcher m = Pattern.compile("(?:v=|youtu\\.be/|shorts/)([\\w-]{11})").matcher(t);
                    if (m.find()) return "https://m.youtube.com/watch?v=" + m.group(1);
                }
            }
        } catch (Throwable ignored) {}
        return null;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String u = urlFromIntent(intent);
        if (u != null && web != null) web.loadUrl(u);
    }

    /* ---------- filter: bundled copy + automatic update from GitHub ---------- */

    private String loadFilter() {
        String bundled = "";
        try { bundled = readAll(getAssets().open("yougo.js")); } catch (Throwable ignored) {}
        try {
            File f = new File(getFilesDir(), "yougo.js");
            if (f.exists() && f.length() > 1000) {
                String s = readAll(new java.io.FileInputStream(f));
                // the downloaded filter wins unless the app itself came with a newer one
                if (s.contains(FILTER_MARKER) && filterVersion(s) >= filterVersion(bundled)) return s;
            }
        } catch (Throwable ignored) {}
        return bundled;
    }

    private static long filterVersion(String js) {
        Matcher m = Pattern.compile("version:\\s*'(\\d+)\\.(\\d+)\\.(\\d+)'").matcher(js == null ? "" : js);
        if (!m.find()) return 0;
        return Long.parseLong(m.group(1)) * 1000000L + Long.parseLong(m.group(2)) * 1000L + Long.parseLong(m.group(3));
    }

    private void updateFilterInBackground() {
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(FILTER_URL + "?t=" + (System.currentTimeMillis() / 3600000L)).openConnection();
                c.setConnectTimeout(6000);
                c.setReadTimeout(8000);
                c.setUseCaches(false);
                if (c.getResponseCode() == 200) {
                    String s = readAll(c.getInputStream());
                    if (s.length() > 1000 && s.contains(FILTER_MARKER) && !s.equals(filterJs)) {
                        File tmp = new File(getFilesDir(), "yougo.js.tmp");
                        try (FileOutputStream o = new FileOutputStream(tmp)) {
                            o.write(s.getBytes(StandardCharsets.UTF_8));
                        }
                        File dst = new File(getFilesDir(), "yougo.js");
                        //noinspection ResultOfMethodCallIgnored
                        tmp.renameTo(dst);
                        // new version is used from the next launch
                    }
                }
            } catch (Throwable ignored) {
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    private static String readAll(InputStream in) throws java.io.IOException {
        try (InputStream is = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] b = new byte[16384];
            int n;
            while ((n = is.read(b)) > 0) out.write(b, 0, n);
            return out.toString("UTF-8");
        }
    }

    /* ---------- background playback / PiP ---------- */

    class Bridge {
        @JavascriptInterface
        public void setPip(boolean on) {
            try { getSharedPreferences("yougo", MODE_PRIVATE).edit().putBoolean("pip", on).apply(); } catch (Throwable ignored) {}
            refreshPip();
        }

        @JavascriptInterface
        public boolean getPip() { return pipAllowed(); }

        @JavascriptInterface
        public void onPlayState(boolean isPlaying, String t) {
            playing = isPlaying;
            if (t != null && !t.isEmpty()) title = t;
            refreshPip();
            ui.post(() -> {
                try {
                    if (PlaybackService.running) {
                        // already in foreground mode: only refresh the notification
                        PlaybackService.update(MainActivity.this, title, isPlaying);
                    } else if (isPlaying && resumed) {
                        // start only while the app is on screen; Android forbids it from background
                        PlaybackService.start(MainActivity.this, title, true);
                    }
                } catch (Throwable ignored) {}
            });
        }
    }

    void control(String cmd) {
        ui.post(() -> {
            try {
                if (web != null) web.evaluateJavascript("window.__yougoControl&&window.__yougoControl('" + cmd + "')", null);
            } catch (Throwable ignored) {}
        });
    }

    /* Small window (picture in picture). The page is told only once the small window is really there,
       otherwise a failed start would leave the clip stretched over the whole app with no controls. */
    boolean pipAllowed() {
        try { return getSharedPreferences("yougo", MODE_PRIVATE).getBoolean("pip", true); } catch (Throwable t) { return true; }
    }

    PictureInPictureParams pipParams() {
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9));
        // Android 12+: the phone itself moves the playing clip to the small window when you go home
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(playing && pipAllowed()).setSeamlessResizeEnabled(false);
        return b.build();
    }

    void refreshPip() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        ui.post(() -> { try { setPictureInPictureParams(pipParams()); } catch (Throwable ignored) {} });
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Android 8-11 only; from 12 on the small window starts by itself (setAutoEnterEnabled)
        if (playing && pipAllowed() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Build.VERSION.SDK_INT < 31) {
            try { enterPictureInPictureMode(pipParams()); } catch (Throwable ignored) {}
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration cfg) {
        super.onPictureInPictureModeChanged(inPip, cfg);
        control(inPip ? "pip-on" : "pip-off");
        control(inPip ? "bg-on" : "bg-off");
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
        // Deliberately NOT pausing the WebView so audio keeps playing in background
        try { CookieManager.getInstance().flush(); } catch (Throwable ignored) {}
    }

    @Override
    protected void onStop() {
        super.onStop();
        // screen off or another app in front: the page keeps the video going on its own
        control("bg-on");
    }

    @Override
    protected void onStart() {
        super.onStart();
        control("bg-off");
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        try { if (web != null) web.onResume(); } catch (Throwable ignored) {}
        try { if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || !isInPictureInPictureMode()) control("pip-off"); } catch (Throwable ignored) {}
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        try { if (web != null) web.saveState(out); } catch (Throwable ignored) {}
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (customView != null) { exitFullscreen(); return; }
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        if (playing) { moveTaskToBack(true); return; }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        try { PlaybackService.stop(this); } catch (Throwable ignored) {}
        if (instance == this) instance = null;
        try {
            if (web != null) {
                root.removeView(web);
                web.destroy();
            }
        } catch (Throwable ignored) {}
        super.onDestroy();
    }

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7);
                }
            } catch (Throwable ignored) {}
        }
    }

    private void showFatal(String msg) {
        android.widget.TextView tv = new android.widget.TextView(this);
        tv.setText(msg);
        tv.setTextColor(Color.WHITE);
        tv.setTextSize(18);
        tv.setPadding(60, 60, 60, 60);
        root.addView(tv);
    }
}
