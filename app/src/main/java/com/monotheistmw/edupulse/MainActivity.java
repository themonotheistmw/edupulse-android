package com.monotheistmw.edupulse;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.KeyStore;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int LOCATION_PERMISSION_REQUEST = 1002;
    private static final int MAX_SAVE_BYTES = 10 * 1024 * 1024; // 10 MB cap
    private static final String ASSET_ORIGIN = "https://appassets.androidplatform.net";
    private static final String SDK_BASE = "https://www.gstatic.com/firebasejs/10.12.2/";
    private static final Set<String> BUNDLED_SDK_FILES = new HashSet<>(Arrays.asList(
            "firebase-app-compat.js", "firebase-auth-compat.js", "firebase-database-compat.js"));
    private static String bundledUiAsset(String url) {
        switch (url) {
            case "https://cdn.tailwindcss.com/3.4.17": return "ui-vendor/tailwind-3.4.17.js";
            case "https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js": return "ui-vendor/lucide-0.460.0.js";
            case "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js": return "ui-vendor/xlsx-0.20.3.js";
            default: return null;
        }
    }
    private WebResourceResponse localScript(String path) {
        try {
            return new WebResourceResponse("application/javascript", "UTF-8", getAssets().open(path));
        } catch (IOException missing) {
            // Never silently fetch executable code from a CDN if the packaged asset is absent.
            return new WebResourceResponse("text/plain", "UTF-8", 503, "Bundled asset missing",
                    java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }
    private static final String START_URL = ASSET_ORIGIN + "/assets/index.html";

    private static final Set<String> ALLOWED_EXTERNAL_SCHEMES = new HashSet<>(Arrays.asList(
            "https", "tel", "mailto", "whatsapp"
    ));
    private static final Set<String> ALLOWED_SAVE_MIMES = new HashSet<>(Arrays.asList(
            "image/png",
            "application/pdf",
            "application/json",
            "text/csv",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ));

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private FrameLayout rootContainer;
    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private ValueCallback<Uri[]> filePathCallback;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;
    private long lastBackPressTime = 0L;
    private long lastRendererExit = -1L;
    private int consecutiveRendererExits = 0;
    private OnBackInvokedCallback backCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            Window window = getWindow();
            window.setStatusBarColor(Color.parseColor("#0B1F3A"));
        }

        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(Color.parseColor("#0B1F3A"));
        rootContainer.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(rootContainer);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
            rootContainer.setOnApplyWindowInsetsListener((view, insets) -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Insets sysBars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    view.setPadding(sysBars.left, sysBars.top, sysBars.right, sysBars.bottom);
                } else {
                    view.setPadding(
                            insets.getSystemWindowInsetLeft(),
                            insets.getSystemWindowInsetTop(),
                            insets.getSystemWindowInsetRight(),
                            insets.getSystemWindowInsetBottom()
                    );
                }
                return insets;
            });
        }

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        initWebView();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backCallback = this::handleAppBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
        cleanupOldSharedFiles();
    }

    private void initWebView() {
        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        rootContainer.addView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) return null;
                String url = request.getUrl().toString();
                if (url.startsWith(SDK_BASE)) {
                    String name = url.substring(SDK_BASE.length());
                    if (BUNDLED_SDK_FILES.contains(name)) {
                        return localScript("firebase-sdk/" + name);
                    }
                }
                String uiAsset = bundledUiAsset(url);
                if (uiAsset != null) return localScript(uiAsset);
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                return request == null || !request.isForMainFrame() || handleExternalUrl(uri);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view != null) {
                    rootContainer.removeView(view);
                    view.removeJavascriptInterface("AndroidBridge");
                    view.destroy();
                }
                webView = null;
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                if (pendingGeoCallback != null) {
                    pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
                    pendingGeoCallback = null;
                    pendingGeoOrigin = null;
                }
                long now = android.os.SystemClock.elapsedRealtime();
                consecutiveRendererExits = lastRendererExit >= 0 && now - lastRendererExit < 60000L
                        ? consecutiveRendererExits + 1 : 1;
                lastRendererExit = now;
                if (isFinishing() || isDestroyed()) return true;
                if (consecutiveRendererExits >= 3) {
                    android.widget.Button retry = new android.widget.Button(MainActivity.this);
                    retry.setText("Screen stopped repeatedly. Tap to reopen EduPulse.");
                    rootContainer.addView(retry, new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                            android.view.Gravity.CENTER));
                    retry.setOnClickListener(v -> {
                        rootContainer.removeView(retry);
                        consecutiveRendererExits = 0;
                        if (!isFinishing() && !isDestroyed()) initWebView();
                    });
                } else {
                    Toast.makeText(MainActivity.this, "Recovering screen...", Toast.LENGTH_SHORT).show();
                    rootContainer.postDelayed(() -> {
                        if (webView == null && !isFinishing() && !isDestroyed()) initWebView();
                    }, 500L);
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                // Only grant GPS to our trusted app asset origin
                if (!ASSET_ORIGIN.equals(origin) && !(ASSET_ORIGIN + "/").equals(origin)) {
                    callback.invoke(origin, false, false);
                    return;
                }
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                } else {
                    if (pendingGeoCallback != null) {
                        pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
                    }
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        requestPermissions(
                                new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                                LOCATION_PERMISSION_REQUEST
                        );
                    } else {
                        callback.invoke(origin, true, false);
                        pendingGeoCallback = null;
                        pendingGeoOrigin = null;
                    }
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCb, FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = filePathCb;
                Intent intent = params.createIntent();
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        webView.loadUrl(START_URL);
    }

    private boolean hasLocationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean handleExternalUrl(Uri uri) {
        if (uri == null) return true;
        if ("https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getEncodedAuthority())
                && ("/assets/index.html".equals(uri.getPath())
                    || ("com.monotheistmw.edupulse.founder".equals(getPackageName())
                        && "/assets/workspace/index.html".equals(uri.getPath())))) {
            return false;
        }
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
        if (!ALLOWED_EXTERNAL_SCHEMES.contains(scheme)) {
            Toast.makeText(this, "Blocked unsupported link scheme.", Toast.LENGTH_SHORT).show();
            return true;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception e) {
            Toast.makeText(this, "No app available to open this link.", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private void cleanupOldSharedFiles() {
        ioExecutor.execute(() -> {
            try {
                File sharedDir = new File(getCacheDir(), "shared");
                File[] files = sharedDir.listFiles();
                if (files == null) return;
                long cutoff = System.currentTimeMillis() - (24L * 60L * 60L * 1000L);
                for (File f : files) {
                    if (f.isFile() && f.lastModified() < cutoff) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            } catch (Exception ignored) {
            }
        });
    }

    private static String sanitizeFilename(String raw, String fallback) {
        if (raw == null || raw.trim().isEmpty()) {
            return fallback;
        }
        String clean = raw.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        while (clean.startsWith(".")) {
            clean = clean.substring(1);
        }
        return clean.isEmpty() ? fallback : clean;
    }

    private static String stripDataUriPrefix(String data) {
        if (data == null) return "";
        String trimmed = data.trim();
        if (trimmed.startsWith("data:")) {
            int comma = trimmed.indexOf(',');
            if (comma > 0) {
                return trimmed.substring(comma + 1);
            }
        }
        return trimmed;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == LOCATION_PERMISSION_REQUEST && pendingGeoCallback != null) {
            boolean granted = hasLocationPermission();
            pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleAppBack();
    }

    private void handleAppBack() {
        final WebView activeView = webView;
        if (activeView == null) {
            exitApp();
            return;
        }
        activeView.evaluateJavascript(
                "(function(){ return (typeof window.handleAndroidBack === 'function' && window.handleAndroidBack()) ? true : false; })()",
                value -> {
                    if (isFinishing() || isDestroyed() || activeView != webView) return;
                    if ("true".equals(value)) {
                        return;
                    }
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack();
                        return;
                    }
                    long now = System.currentTimeMillis();
                    if (now - lastBackPressTime < 2000L) {
                        exitApp();
                    } else {
                        lastBackPressTime = now;
                        Toast.makeText(MainActivity.this, "Press back again to exit EduPulse", Toast.LENGTH_SHORT).show();
                    }
                }
        );
    }

    private void exitApp() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (isTaskRoot()) moveTaskToBack(true);
            else finishAfterTransition();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
            backCallback = null;
        }
        if (pendingGeoCallback != null) {
            pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        ioExecutor.shutdown();
        if (webView != null) {
            if (rootContainer != null) rootContainer.removeView(webView);
            webView.stopLoading();
            webView.removeJavascriptInterface("AndroidBridge");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private static final String INSTALLATION_ALIAS = "edupulse-installation-v1";
    private synchronized KeyStore installationKeyStore() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(INSTALLATION_ALIAS)) {
            KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(INSTALLATION_ALIAS, KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256).build());
            generator.generateKeyPair();
            store.load(null);
        }
        return store;
    }
    public class AndroidBridge {
        @JavascriptInterface
        public String installationPublicKey() {
            try {
                return Base64.encodeToString(installationKeyStore().getCertificate(INSTALLATION_ALIAS).getPublicKey().getEncoded(), Base64.NO_WRAP);
            } catch (Exception failure) { return ""; }
        }
        @JavascriptInterface
        public String signInstallationChallenge(String challenge) {
            if (challenge == null || !challenge.matches("[a-f0-9]{64}")) return "";
            try {
                Signature signature = Signature.getInstance("SHA256withECDSA");
                signature.initSign((PrivateKey) installationKeyStore().getKey(INSTALLATION_ALIAS, null));
                signature.update(("EduPulse-install-v1:" + challenge).getBytes(StandardCharsets.UTF_8));
                return Base64.encodeToString(signature.sign(), Base64.NO_WRAP);
            } catch (Exception failure) { return ""; }
        }
        @JavascriptInterface
        public String installedVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        @JavascriptInterface
        public void saveFile(String filename, String content, String mimeType, boolean isBase64) {
            final String safeName = sanitizeFilename(filename, "edupulse_export");
            final String safeMime = (mimeType == null) ? "" : mimeType.trim().toLowerCase();
            if (!ALLOWED_SAVE_MIMES.contains(safeMime)) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Blocked unsupported file type.", Toast.LENGTH_SHORT).show());
                return;
            }
            if (content != null && content.length() > MAX_SAVE_BYTES * 2) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "File exceeds 10 MB limit.", Toast.LENGTH_SHORT).show());
                return;
            }

            ioExecutor.execute(() -> {
                try {
                    byte[] bytes = isBase64
                            ? Base64.decode(stripDataUriPrefix(content), Base64.DEFAULT)
                            : (content != null ? content : "").getBytes(StandardCharsets.UTF_8);

                    if (bytes.length > MAX_SAVE_BYTES) {
                        throw new IOException("File exceeds 10 MB limit");
                    }

                    String savedMessage;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                        values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        values.put(MediaStore.Downloads.IS_PENDING, 1);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (uri == null) throw new IOException("Could not create file in Downloads");
                        try {
                            try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                                if (os == null) throw new IOException("Could not open output stream");
                                os.write(bytes);
                            }
                            ContentValues ready = new ContentValues();
                            ready.put(MediaStore.Downloads.IS_PENDING, 0);
                            if (getContentResolver().update(uri, ready, null, null) != 1) throw new IOException("Could not finalize download");
                        } catch (Exception failure) {
                            getContentResolver().delete(uri, null, null);
                            throw failure;
                        }
                        savedMessage = "Saved to Downloads: " + safeName;
                    } else {
                        boolean hasLegacyWrite = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                                || checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
                        File dir = hasLegacyWrite
                                ? Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                                : getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (dir == null) dir = getFilesDir();
                        if (!dir.exists() && !dir.mkdirs()) throw new IOException("Could not create Downloads folder");
                        File file = new File(dir, safeName);
                        if (file.exists()) file = File.createTempFile("EduPulse_", "_" + safeName, dir);
                        try (FileOutputStream fos = new FileOutputStream(file)) {
                            fos.write(bytes);
                        } catch (IOException failure) {
                            file.delete();
                            throw failure;
                        }
                        savedMessage = hasLegacyWrite ? "Saved to Downloads: " + file.getName()
                                : "Storage permission unavailable. Saved in app-specific storage: " + file.getName();
                    }

                    final String msg = savedMessage;
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
                } catch (Exception e) {
                    final String err = e.getMessage() != null ? e.getMessage() : "Unknown error";
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "Save failed: " + err, Toast.LENGTH_LONG).show());
                }
            });
        }

        @JavascriptInterface
        public void shareImageToWhatsApp(String filename, String base64Data, String caption) {
            final String uniqueName = System.currentTimeMillis() + "_" + sanitizeFilename(filename, "edupulse_share.png");
            final String safeCaption = caption != null ? caption : "";
            if (base64Data != null && base64Data.length() > MAX_SAVE_BYTES * 2) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Image exceeds 10 MB limit.", Toast.LENGTH_SHORT).show());
                return;
            }

            ioExecutor.execute(() -> {
                try {
                    byte[] bytes = Base64.decode(stripDataUriPrefix(base64Data), Base64.DEFAULT);
                    if (bytes.length > MAX_SAVE_BYTES) throw new IOException("Image exceeds 10 MB limit");
                    File sharedDir = new File(getCacheDir(), "shared");
                    if (!sharedDir.exists() && !sharedDir.mkdirs()) throw new IOException("Could not create share cache folder");
                    File outFile = new File(sharedDir, uniqueName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                    }
                    final Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", outFile);

                    runOnUiThread(() -> {
                        Intent intent = new Intent(Intent.ACTION_SEND);
                        intent.setType("image/png");
                        intent.putExtra(Intent.EXTRA_STREAM, uri);
                        intent.putExtra(Intent.EXTRA_TEXT, safeCaption);
                        intent.setClipData(ClipData.newRawUri("EduPulse", uri));
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                        try {
                            intent.setPackage("com.whatsapp");
                            startActivity(intent);
                        } catch (Exception ex1) {
                            try {
                                intent.setPackage("com.whatsapp.w4b");
                                startActivity(intent);
                            } catch (Exception ex2) {
                                intent.setPackage(null);
                                try {
                                    startActivity(Intent.createChooser(intent, "Share image"));
                                } catch (Exception unavailable) {
                                    Toast.makeText(MainActivity.this, "No compatible image sharing app is available.", Toast.LENGTH_LONG).show();
                                }
                            }
                        }
                    });
                } catch (Exception e) {
                    final String err = e.getMessage() != null ? e.getMessage() : "Unknown error";
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, "Share failed: " + err, Toast.LENGTH_LONG).show());
                }
            });
        }

        @JavascriptInterface
        public void printPage() {
            printPage("EduPulse_Document");
        }

        @JavascriptInterface
        public void printPage(String docTitle) {
            final String safeTitle = sanitizeFilename(docTitle, "EduPulse_Document");
            runOnUiThread(() -> {
                try {
                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager != null && webView != null && !isFinishing() && !isDestroyed()) {
                        PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(safeTitle);
                        printManager.print(safeTitle, adapter, new PrintAttributes.Builder().build());
                    } else {
                        Toast.makeText(MainActivity.this, "Printing is unavailable. Reopen the document and try again.", Toast.LENGTH_LONG).show();
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Print failed: " + e.getMessage(), Toast.LENGTH_SHORT).show();
                }
            });
        }
    }
}
