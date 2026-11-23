package com.monotheistmw.edupulse;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int LOCATION_PERMISSION_REQUEST = 1002;
    private static final int STORAGE_PERMISSION_REQUEST = 1003;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;

    private String pendingSaveFilename;
    private String pendingSaveContent;
    private String pendingSaveMimeType;
    private boolean pendingSaveIsBase64;

    private long lastBackPressMs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().setStatusBarColor(Color.parseColor("#047857"));
        }

        webView = new WebView(this);
        webView.setFitsSystemWindows(true);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrlNavigation(request.getUrl().toString());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrlNavigation(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && request.isForMainFrame()) {
                    Toast.makeText(MainActivity.this, "Unable to load page. Check your connection.", Toast.LENGTH_SHORT).show();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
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
                                new String[]{
                                        Manifest.permission.ACCESS_FINE_LOCATION,
                                        Manifest.permission.ACCESS_COARSE_LOCATION
                                },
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
                    Toast.makeText(MainActivity.this, "No file picker available on this device.", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });

        cleanSharedCache();
        webView.loadUrl("file:///android_asset/index.html");
    }

    private boolean hasLocationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean handleUrlNavigation(String url) {
        if (url == null || url.isEmpty()) return false;
        // Only local app assets may render inside the WebView (keeps AndroidBridge isolated)
        if (url.startsWith("file:///android_asset/")) {
            return false;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "No app found to open this link.", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private void cleanSharedCache() {
        ioExecutor.execute(() -> {
            File sharedDir = new File(getCacheDir(), "shared");
            if (sharedDir.exists() && sharedDir.isDirectory()) {
                File[] files = sharedDir.listFiles();
                if (files != null) {
                    for (File f : files) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
        });
    }

    private String sanitizeFilename(String filename, String fallback) {
        if (filename == null || filename.trim().isEmpty()) return fallback;
        String clean = filename.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        return clean.isEmpty() ? fallback : clean;
    }

    private byte[] decodePayload(String content, boolean isBase64) {
        if (content == null) return new byte[0];
        if (!isBase64) return content.getBytes(StandardCharsets.UTF_8);
        String cleaned = content;
        int commaIdx = cleaned.indexOf(',');
        if (cleaned.startsWith("data:") && commaIdx != -1) {
            cleaned = cleaned.substring(commaIdx + 1);
        }
        return Base64.decode(cleaned, Base64.DEFAULT);
    }

    private void executeSaveFile(String rawFilename, String content, String mimeType, boolean isBase64, boolean allowPublicFallback) {
        final String safeName = sanitizeFilename(rawFilename, "edupulse_export");
        final String safeMime = (mimeType == null || mimeType.trim().isEmpty()) ? "application/octet-stream" : mimeType;

        ioExecutor.execute(() -> {
            try {
                byte[] bytes = decodePayload(content, isBase64);
                String savedLocation;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new IOException("Could not create file in Downloads.");
                    }
                    try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                        if (os == null) throw new IOException("Could not open output stream.");
                        os.write(bytes);
                    }
                    savedLocation = "Downloads/" + safeName;
                } else {
                    File dir = allowPublicFallback
                            ? Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                            : getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) dir = getCacheDir();
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new IOException("Could not create Downloads directory.");
                    }
                    File file = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(file)) {
                        fos.write(bytes);
                    }
                    savedLocation = allowPublicFallback ? ("Downloads/" + safeName) : file.getName();
                }

                final String finalMsg = "Saved: " + savedLocation;
                runOnUiThread(() -> Toast.makeText(MainActivity.this, finalMsg, Toast.LENGTH_LONG).show());
            } catch (Exception e) {
                final String errMsg = "Save failed: " + e.getMessage();
                runOnUiThread(() -> Toast.makeText(MainActivity.this, errMsg, Toast.LENGTH_LONG).show());
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == LOCATION_PERMISSION_REQUEST && pendingGeoCallback != null) {
            boolean granted = false;
            for (int r : grantResults) {
                if (r == PackageManager.PERMISSION_GRANTED) {
                    granted = true;
                    break;
                }
            }
            pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        } else if (requestCode == STORAGE_PERMISSION_REQUEST && pendingSaveFilename != null) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            String fn = pendingSaveFilename;
            String ct = pendingSaveContent;
            String mt = pendingSaveMimeType;
            boolean b64 = pendingSaveIsBase64;
            pendingSaveFilename = null;
            pendingSaveContent = null;
            pendingSaveMimeType = null;
            executeSaveFile(fn, ct, mt, b64, granted);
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
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ return (window.handleAndroidBack && window.handleAndroidBack()) ? '1' : '0'; })();",
                    value -> {
                        if ("\"1\"".equals(value) || "1".equals(value)) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPressMs < 2000L) {
                            finish();
                        } else {
                            lastBackPressMs = now;
                            Toast.makeText(MainActivity.this, "Press back again to exit EduPulse", Toast.LENGTH_SHORT).show();
                        }
                    }
            );
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (pendingGeoCallback != null) {
            pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
            pendingGeoCallback = null;
        }
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        ioExecutor.shutdown();
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidBridge");
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public class AndroidBridge {
        @JavascriptInterface
        public void saveFile(String filename, String content, String mimeType, boolean isBase64) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> {
                        pendingSaveFilename = filename;
                        pendingSaveContent = content;
                        pendingSaveMimeType = mimeType;
                        pendingSaveIsBase64 = isBase64;
                        requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, STORAGE_PERMISSION_REQUEST);
                    });
                    return;
                }
            }
            executeSaveFile(filename, content, mimeType, isBase64, true);
        }

        @JavascriptInterface
        public void shareImageToWhatsApp(String filename, String base64Data, String caption) {
            final String safeName = sanitizeFilename(filename, "EduPulse_Diary.png");
            ioExecutor.execute(() -> {
                try {
                    byte[] bytes = decodePayload(base64Data, true);
                    File sharedDir = new File(getCacheDir(), "shared");
                    if (!sharedDir.exists() && !sharedDir.mkdirs()) {
                        throw new IOException("Could not create share folder.");
                    }
                    File outFile = new File(sharedDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                    }
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", outFile);

                    runOnUiThread(() -> {
                        Intent intent = new Intent(Intent.ACTION_SEND);
                        intent.setType("image/png");
                        intent.putExtra(Intent.EXTRA_STREAM, uri);
                        intent.putExtra(Intent.EXTRA_TEXT, caption != null ? caption : "");
                        intent.setClipData(ClipData.newRawUri("EduPulse Diary", uri));
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                        // Try standard WhatsApp, then WhatsApp Business, then system share sheet
                        String[] packages = {"com.whatsapp", "com.whatsapp.w4b"};
                        for (String pkg : packages) {
                            intent.setPackage(pkg);
                            try {
                                startActivity(intent);
                                return;
                            } catch (Exception ignored) {
                            }
                        }
                        intent.setPackage(null);
                        startActivity(Intent.createChooser(intent, "Share Daily Diary PNG"));
                    });
                } catch (Exception e) {
                    final String errMsg = "Share failed: " + e.getMessage();
                    runOnUiThread(() -> Toast.makeText(MainActivity.this, errMsg, Toast.LENGTH_LONG).show());
                }
            });
        }

        @JavascriptInterface
        public void printPage() {
            printDocument("EduPulse_Document");
        }

        @JavascriptInterface
        public void printDocument(String title) {
            final String safeTitle = sanitizeFilename(title, "EduPulse_Document");
            runOnUiThread(() -> {
                try {
                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager != null && webView != null) {
                        PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(safeTitle);
                        printManager.print(safeTitle, adapter, new PrintAttributes.Builder().build());
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Print failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }
    }
}
