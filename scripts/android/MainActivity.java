package eu.route.alps;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/index.html";
    static final String TILE_UA = "Eurotour/1.0 (Android; personal trip map)";
    static final String OTA_UA = "Eurotour/1.0 (Android; OTA)";
    static final String OTA_PREFS = "eurotour_ota";
    static final long OTA_CHECK_INTERVAL_MS = 15L * 60L * 1000L;
    static final int OTA_MAX_FILES = 500;
    static final long OTA_MAX_FILE_BYTES = 20L * 1024L * 1024L;
    static final long OTA_MAX_MANIFEST_BYTES = 2L * 1024L * 1024L;
    static final Pattern TILE_PNG = Pattern.compile("/(\\d+)/(\\d+)/(\\d+)(?:@2x)?\\.png$");
    static final Pattern TILE_ESRI = Pattern.compile("/tile/(\\d+)/(\\d+)/(\\d+)$");
    static final Pattern SAFE_REL_PATH = Pattern.compile("^[A-Za-z0-9._/-]+$");
    static final Pattern HEX_SHA256 = Pattern.compile("^[0-9a-fA-F]{64}$");
    static final String SW_KILLER =
        "self.addEventListener('install',function(){self.skipWaiting();});\n"
        + "self.addEventListener('activate',function(e){e.waitUntil((async function(){"
        + "try{var ks=await caches.keys();await Promise.all(ks.filter(function(k){"
        + "return k.indexOf('eurotour-shell')===0||k.indexOf('alps-')===0;"
        + "}).map(function(k){return caches.delete(k);}));}catch(x){}"
        + "try{await self.registration.unregister();}catch(x){}"
        + "try{await self.clients.claim();}catch(x){}"
        + "})());});\n";

    WebView wv;
    File tileDir;
    File otaRootDir;
    volatile File servingOtaDir;
    volatile String servingOtaHash = "";
    volatile int servingBuildNumber = OtaConfig.BUILD_NUMBER;
    volatile String servingShellVersion = "";
    volatile String bundledHash = "";
    volatile int bundledBuildNumber = OtaConfig.BUILD_NUMBER;
    volatile String bundledShellVersion = "";
    volatile String pendingOtaHash = "";
    volatile int pendingOtaBuild = 0;
    volatile String pendingOtaShell = "";
    volatile int pendingApkNativeVersion = 0;
    volatile long lastOtaCheckMs = 0L;
    volatile boolean initialOtaDone = false;
    final AtomicBoolean otaChecking = new AtomicBoolean(false);
    final Runnable initialOtaTask = () -> {
        initialOtaDone = true;
        scheduleOtaCheck(false);
    };
    GeolocationPermissions.Callback geoCb;
    String geoOrigin;
    volatile int satDp = 24;
    volatile boolean pageLoaded = false;
    volatile String pendingUnlockKey = "";

    void bars(boolean dark) {
        int f = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
        if (!dark) f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        getWindow().getDecorView().setSystemUiVisibility(f);
        getWindow().setStatusBarColor(0x00000000);
        getWindow().setNavigationBarColor(dark ? 0xFF1C1917 : 0xFFEFEBE8);
    }

    public class Bridge {
        @JavascriptInterface public int insetTop() { return satDp; }
        @JavascriptInterface public void setDark(final boolean d) { runOnUiThread(() -> bars(d)); }
        @JavascriptInterface public void haptic() {
            runOnUiThread(() -> wv.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP));
        }
        @JavascriptInterface public void savePref(String k, String v) {
            if (k == null || v == null) return;
            getSharedPreferences("eurotour_state", MODE_PRIVATE).edit().putString(k, v).apply();
        }
        @JavascriptInterface public String loadPref(String k) {
            if (k == null) return "";
            return getSharedPreferences("eurotour_state", MODE_PRIVATE).getString(k, "");
        }
        @JavascriptInterface public String readClipboard() {
            if (isFinishing() || isDestroyed()) return "";
            final String[] result = { "" };
            final CountDownLatch latch = new CountDownLatch(1);
            try {
                runOnUiThread(() -> {
                    try {
                        ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                        if (cm != null && cm.hasPrimaryClip()) {
                            ClipData clip = cm.getPrimaryClip();
                            if (clip != null && clip.getItemCount() > 0) {
                                CharSequence txt = clip.getItemAt(0).coerceToText(MainActivity.this);
                                if (txt != null) result[0] = txt.toString();
                            }
                        }
                    } catch (Throwable ignored) {
                    } finally {
                        latch.countDown();
                    }
                });
                latch.await(400L, TimeUnit.MILLISECONDS);
            } catch (Throwable ignored) {
                return "";
            }
            return result[0] != null ? result[0] : "";
        }
        @JavascriptInterface public String getPendingUpdate() {
            return buildPendingUpdateJson();
        }
        @JavascriptInterface public void applyUpdate() {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || wv == null) return;
                SharedPreferences sp = getSharedPreferences(OTA_PREFS, MODE_PRIVATE);
                String hash = !pendingOtaHash.isEmpty() ? pendingOtaHash : sp.getString("active_hash", "");
                int build = pendingOtaBuild > 0 ? pendingOtaBuild : sp.getInt("active_build", servingBuildNumber);
                String shell = !pendingOtaShell.isEmpty() ? pendingOtaShell : sp.getString("active_shell", servingShellVersion);
                if (!hash.isEmpty() && HEX_SHA256.matcher(hash).matches()) {
                    File dir = new File(new File(otaRootDir, "releases"), hash);
                    if (new File(dir, "index.html").isFile() && new File(dir, "ota-manifest.json").isFile()) {
                        servingOtaDir = dir;
                        servingOtaHash = hash;
                        servingBuildNumber = build;
                        servingShellVersion = shell;
                        pendingOtaHash = "";
                        pendingOtaBuild = 0;
                        pendingOtaShell = "";
                        final String keep = hash;
                        if (!otaChecking.get()) {
                            new Thread(() -> cleanupOtaDirs(keep, "", false), "eurotour-ota-clean").start();
                        }
                    }
                }
                pageLoaded = false;
                wv.clearCache(true);
                wv.loadUrl(START);
            });
        }
        @JavascriptInterface public void checkUpdate() {
            scheduleOtaCheck(true);
        }
        @JavascriptInterface public String getAppVersion() {
            try {
                JSONObject o = new JSONObject();
                o.put("build", servingBuildNumber);
                o.put("shell", servingShellVersion);
                o.put("nativeVersion", OtaConfig.NATIVE_VERSION);
                o.put("ota", servingOtaDir != null);
                o.put("hash", servingOtaHash.length() >= 12 ? servingOtaHash.substring(0, 12) : servingOtaHash);
                return o.toString();
            } catch (Exception ignored) {
                return "{}";
            }
        }
        @JavascriptInterface public void openExternalUrl(String url) {
            if (url == null || !url.startsWith("https://")) return;
            runOnUiThread(() -> openOutside(Uri.parse(url)));
        }
    }

    static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    static byte[] readAllLimited(InputStream in, long maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        long total = 0L;
        int n;
        while ((n = in.read(buf)) >= 0) {
            if (n == 0) continue;
            total += n;
            if (total > maxBytes) throw new IOException("Response exceeds size limit");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    static boolean isSafeRelPath(String p) {
        if (p == null || p.isEmpty() || p.length() > 260) return false;
        if (p.startsWith("/") || p.endsWith("/") || p.contains("..") || p.contains("//") || p.contains("\\")) {
            return false;
        }
        return SAFE_REL_PATH.matcher(p).matches();
    }

    static String toHex(byte[] digest) {
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    static final class CopyResult {
        final long size;
        final String sha256;
        CopyResult(long size, String sha256) {
            this.size = size;
            this.sha256 = sha256;
        }
    }

    static CopyResult copyAndHash(InputStream in, File outFile, long maxBytes) throws Exception {
        File parent = outFile.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs() && !parent.isDirectory()) {
            throw new IOException("mkdirs failed: " + parent);
        }
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        long total = 0L;
        byte[] buf = new byte[16384];
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            int n;
            while ((n = in.read(buf)) >= 0) {
                if (n == 0) continue;
                total += n;
                if (total > maxBytes) throw new IOException("File exceeds size limit");
                md.update(buf, 0, n);
                fos.write(buf, 0, n);
            }
            fos.flush();
        }
        return new CopyResult(total, toHex(md.digest()));
    }

    static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        f.delete();
    }

    @SuppressWarnings("deprecation")
    long getApkVersionCode() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= 28) return pi.getLongVersionCode();
            return pi.versionCode;
        } catch (Exception e) {
            return OtaConfig.BUILD_NUMBER;
        }
    }

    JSONObject readBundledManifest() {
        try (InputStream in = getAssets().open("www/ota-manifest.json")) {
            byte[] raw = readAllLimited(in, OTA_MAX_MANIFEST_BYTES);
            return new JSONObject(new String(raw, StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return null;
        }
    }

    static JSONObject readFileManifest(File f) {
        if (f == null || !f.isFile()) return null;
        try (FileInputStream fis = new FileInputStream(f)) {
            byte[] raw = readAllLimited(fis, OTA_MAX_MANIFEST_BYTES);
            return new JSONObject(new String(raw, StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            return null;
        }
    }

    static Map<String, String> extractFileHashes(JSONObject manifest) {
        Map<String, String> map = new HashMap<>();
        if (manifest == null) return map;
        JSONObject files = manifest.optJSONObject("files");
        if (files == null) return map;
        Iterator<String> it = files.keys();
        while (it.hasNext()) {
            String rel = it.next();
            JSONObject entry = files.optJSONObject(rel);
            if (entry != null) {
                String sha = entry.optString("sha256", "");
                if (HEX_SHA256.matcher(sha).matches()) {
                    map.put(rel, sha.toLowerCase(Locale.ROOT));
                }
            }
        }
        return map;
    }

    void cleanupOtaDirs(String keepA, String keepB, boolean cleanStaging) {
        try {
            if (otaRootDir == null || !otaRootDir.isDirectory()) return;
            if (cleanStaging) {
                File[] top = otaRootDir.listFiles();
                if (top != null) {
                    for (File f : top) {
                        if (f.getName().startsWith("staging_")) deleteRecursive(f);
                    }
                }
            }
            File rels = new File(otaRootDir, "releases");
            File[] dirs = rels.listFiles();
            if (dirs != null) {
                for (File d : dirs) {
                    String n = d.getName();
                    if (n.equals(keepA) || n.equals(keepB)) continue;
                    deleteRecursive(d);
                }
            }
        } catch (Exception ignored) {}
    }

    void initOtaOnStart() {
        otaRootDir = new File(getFilesDir(), "www_ota");
        otaRootDir.mkdirs();

        JSONObject bm = readBundledManifest();
        if (bm != null) {
            bundledHash = bm.optString("bundleHash", "").toLowerCase(Locale.ROOT);
            bundledBuildNumber = bm.optInt("buildNumber", OtaConfig.BUILD_NUMBER);
            bundledShellVersion = bm.optString("shellVersion", "");
        } else {
            bundledHash = "";
            bundledBuildNumber = OtaConfig.BUILD_NUMBER;
            bundledShellVersion = "";
        }

        servingOtaDir = null;
        servingOtaHash = bundledHash;
        servingBuildNumber = bundledBuildNumber;
        servingShellVersion = bundledShellVersion;

        long currentApkVc = getApkVersionCode();
        SharedPreferences sp = getSharedPreferences(OTA_PREFS, MODE_PRIVATE);
        String savedHash = sp.getString("active_hash", "").toLowerCase(Locale.ROOT);
        int savedBuild = sp.getInt("active_build", 0);
        String savedShell = sp.getString("active_shell", "");
        long savedApkVc = sp.getLong("apk_vc", 0L);

        if (!savedHash.isEmpty()) {
            boolean apkUpgraded = (savedApkVc > 0L && currentApkVc > savedApkVc)
                || (bundledBuildNumber >= savedBuild);
            File relDir = new File(new File(otaRootDir, "releases"), savedHash);
            boolean validDir = !apkUpgraded
                && HEX_SHA256.matcher(savedHash).matches()
                && new File(relDir, "index.html").isFile()
                && new File(relDir, "ota-manifest.json").isFile();
            if (validDir) {
                servingOtaDir = relDir;
                servingOtaHash = savedHash;
                servingBuildNumber = savedBuild;
                servingShellVersion = savedShell;
            } else {
                sp.edit().clear().apply();
            }
        }

        final String keepHash = (servingOtaDir != null) ? servingOtaHash : "";
        new Thread(() -> cleanupOtaDirs(keepHash, "", true), "eurotour-ota-clean").start();
    }

    boolean isNetworkAvailable() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network net = cm.getActiveNetwork();
            if (net == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) {
            return true;
        }
    }

    String buildPendingUpdateJson() {
        try {
            if (!pendingOtaHash.isEmpty()) {
                JSONObject o = new JSONObject();
                o.put("type", "ota");
                o.put("build", pendingOtaBuild);
                o.put("shell", pendingOtaShell);
                return o.toString();
            }
            if (pendingApkNativeVersion > OtaConfig.NATIVE_VERSION) {
                JSONObject o = new JSONObject();
                o.put("type", "apk");
                o.put("url", OtaConfig.APK_RELEASES_URL);
                o.put("nativeVersion", pendingApkNativeVersion);
                return o.toString();
            }
        } catch (Exception ignored) {}
        return "";
    }

    void notifyUpdateReady() {
        final String payload = buildPendingUpdateJson();
        if (payload.isEmpty()) return;
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || wv == null) return;
            wv.evaluateJavascript(
                "try{window.dispatchEvent(new CustomEvent('eurotour:update-ready',{detail:JSON.parse("
                    + JSONObject.quote(payload)
                    + ")}))}catch(e){}",
                null
            );
        });
    }

    void scheduleOtaCheck(boolean force) {
        if (!isNetworkAvailable()) return;
        long now = System.currentTimeMillis();
        if (!force && lastOtaCheckMs > 0L && (now - lastOtaCheckMs) < OTA_CHECK_INTERVAL_MS) return;
        if (!otaChecking.compareAndSet(false, true)) return;
        lastOtaCheckMs = now;
        new Thread(() -> {
            try {
                runOtaCheck();
            } catch (Exception ignored) {
            } finally {
                otaChecking.set(false);
            }
        }, "eurotour-ota-check").start();
    }

    void runOtaCheck() throws Exception {
        if (OtaConfig.BASE_URL == null || !OtaConfig.BASE_URL.startsWith("https://")) return;
        String base = OtaConfig.BASE_URL.endsWith("/") ? OtaConfig.BASE_URL : (OtaConfig.BASE_URL + "/");

        byte[] manifestBytes;
        HttpURLConnection mc = (HttpURLConnection) new URL(base + "ota-manifest.json?t=" + System.currentTimeMillis()).openConnection();
        try {
            mc.setConnectTimeout(8000);
            mc.setReadTimeout(12000);
            mc.setUseCaches(false);
            mc.setInstanceFollowRedirects(true);
            mc.setRequestProperty("User-Agent", OTA_UA);
            mc.setRequestProperty("Cache-Control", "no-cache");
            if (mc.getResponseCode() != 200) return;
            try (InputStream is = mc.getInputStream()) {
                manifestBytes = readAllLimited(is, OTA_MAX_MANIFEST_BYTES);
            }
        } finally {
            mc.disconnect();
        }

        JSONObject remote = new JSONObject(new String(manifestBytes, StandardCharsets.UTF_8));
        if (remote.optInt("schema", 0) != 1) return;

        String remoteHash = remote.optString("bundleHash", "").toLowerCase(Locale.ROOT);
        if (!HEX_SHA256.matcher(remoteHash).matches()) return;

        int remoteBuild = remote.optInt("buildNumber", 0);
        int remoteNative = remote.optInt("nativeVersion", 1);
        String remoteShell = remote.optString("shellVersion", "");

        if (remoteNative > OtaConfig.NATIVE_VERSION) {
            pendingApkNativeVersion = remoteNative;
            notifyUpdateReady();
            return;
        }

        SharedPreferences sp = getSharedPreferences(OTA_PREFS, MODE_PRIVATE);
        String latestHash = sp.getString("active_hash", "").toLowerCase(Locale.ROOT);
        int latestBuild = sp.getInt("active_build", 0);
        if (latestHash.isEmpty() || latestBuild <= bundledBuildNumber) {
            latestHash = bundledHash;
            latestBuild = bundledBuildNumber;
        }
        if (remoteBuild <= latestBuild || remoteHash.equalsIgnoreCase(latestHash)) return;

        JSONObject remoteFiles = remote.optJSONObject("files");
        if (remoteFiles == null || remoteFiles.length() == 0 || remoteFiles.length() > OTA_MAX_FILES) return;
        if (!remoteFiles.has("index.html")) return;

        List<String> paths = new ArrayList<>(remoteFiles.length());
        Iterator<String> it = remoteFiles.keys();
        while (it.hasNext()) {
            String rel = it.next();
            if (!isSafeRelPath(rel)) return;
            paths.add(rel);
        }
        Collections.sort(paths);

        MessageDigest bundleMd = MessageDigest.getInstance("SHA-256");
        for (String rel : paths) {
            JSONObject entry = remoteFiles.optJSONObject(rel);
            if (entry == null) return;
            String sha = entry.optString("sha256", "").toLowerCase(Locale.ROOT);
            long size = entry.optLong("size", -1L);
            if (!HEX_SHA256.matcher(sha).matches() || size < 0L || size > OTA_MAX_FILE_BYTES) return;
            bundleMd.update((rel + ":" + sha + "\n").getBytes(StandardCharsets.UTF_8));
        }
        if (!remoteHash.equalsIgnoreCase(toHex(bundleMd.digest()))) return;

        File reuseDir = null;
        JSONObject reuseManifest = null;
        if (!latestHash.isEmpty() && latestBuild > bundledBuildNumber) {
            File cand = new File(new File(otaRootDir, "releases"), latestHash);
            JSONObject cm = readFileManifest(new File(cand, "ota-manifest.json"));
            if (cm != null) {
                reuseDir = cand;
                reuseManifest = cm;
            }
        }
        if (reuseManifest == null && servingOtaDir != null) {
            JSONObject sm = readFileManifest(new File(servingOtaDir, "ota-manifest.json"));
            if (sm != null) {
                reuseDir = servingOtaDir;
                reuseManifest = sm;
            }
        }
        if (reuseManifest == null) {
            reuseDir = null;
            reuseManifest = readBundledManifest();
        }
        Map<String, String> localShas = extractFileHashes(reuseManifest);

        String shortHash = remoteHash.substring(0, 12);
        File stagingDir = new File(otaRootDir, "staging_" + shortHash);
        deleteRecursive(stagingDir);
        if (!stagingDir.mkdirs() && !stagingDir.isDirectory()) return;

        boolean promoted = false;
        try {
            String stagingCanon = stagingDir.getCanonicalPath() + File.separator;
            for (String rel : paths) {
                JSONObject entry = remoteFiles.getJSONObject(rel);
                String expectedSha = entry.getString("sha256").toLowerCase(Locale.ROOT);
                long expectedSize = entry.getLong("size");
                File outFile = new File(stagingDir, rel);
                if (!outFile.getCanonicalPath().startsWith(stagingCanon)) {
                    throw new IOException("Path escape blocked: " + rel);
                }

                boolean ready = false;
                if (expectedSha.equalsIgnoreCase(localShas.get(rel))) {
                    try (InputStream localIn = (reuseDir != null)
                            ? new FileInputStream(new File(reuseDir, rel))
                            : getAssets().open("www/" + rel)) {
                        CopyResult cr = copyAndHash(localIn, outFile, OTA_MAX_FILE_BYTES);
                        if (cr.size == expectedSize && expectedSha.equalsIgnoreCase(cr.sha256)) {
                            ready = true;
                        }
                    } catch (Exception ignored) {
                        outFile.delete();
                    }
                }

                if (!ready) {
                    HttpURLConnection fc = (HttpURLConnection) new URL(base + rel + "?v=" + shortHash).openConnection();
                    try {
                        fc.setConnectTimeout(8000);
                        fc.setReadTimeout(12000);
                        fc.setUseCaches(false);
                        fc.setInstanceFollowRedirects(true);
                        fc.setRequestProperty("User-Agent", OTA_UA);
                        fc.setRequestProperty("Cache-Control", "no-cache");
                        if (fc.getResponseCode() != 200) {
                            throw new IOException("HTTP " + fc.getResponseCode() + " for " + rel);
                        }
                        try (InputStream netIn = fc.getInputStream()) {
                            CopyResult cr = copyAndHash(netIn, outFile, OTA_MAX_FILE_BYTES);
                            if (cr.size != expectedSize || !expectedSha.equalsIgnoreCase(cr.sha256)) {
                                throw new IOException("SHA-256 mismatch for " + rel);
                            }
                        }
                    } finally {
                        fc.disconnect();
                    }
                }
            }

            try (FileOutputStream mfos = new FileOutputStream(new File(stagingDir, "ota-manifest.json"))) {
                mfos.write(manifestBytes);
                mfos.flush();
            }

            File releasesDir = new File(otaRootDir, "releases");
            releasesDir.mkdirs();
            File targetDir = new File(releasesDir, remoteHash);
            deleteRecursive(targetDir);
            if (!stagingDir.renameTo(targetDir)) {
                throw new IOException("Atomic rename failed");
            }
            promoted = true;

            sp.edit()
                .putString("active_hash", remoteHash)
                .putInt("active_build", remoteBuild)
                .putString("active_shell", remoteShell)
                .putLong("apk_vc", getApkVersionCode())
                .commit();

            pendingOtaHash = remoteHash;
            pendingOtaBuild = remoteBuild;
            pendingOtaShell = remoteShell;
            cleanupOtaDirs(servingOtaHash, remoteHash, true);
            notifyUpdateReady();
        } finally {
            if (!promoted) deleteRecursive(stagingDir);
        }
    }

    static boolean isTileHost(String host) {
        if (host == null) return false;
        return host.endsWith("tile.openstreetmap.org")
            || host.endsWith("tile.openstreetmap.fr")
            || host.endsWith("tile.opentopomap.org")
            || host.endsWith("arcgisonline.com");
    }

    static final int MAX_TILES = 7500;
    static final String[] TILE_PROVIDERS = { "osm", "osmfr", "etopo", "topo", "sat", "esri" };
    static final AtomicInteger tileWrites = new AtomicInteger(0);

    static String tileMime(String provider, byte[] data) {
        if (data != null && data.length >= 2 && (data[0] & 0xFF) == 0xFF && (data[1] & 0xFF) == 0xD8) {
            return "image/jpeg";
        }
        if ("sat".equals(provider) || "etopo".equals(provider) || "esri".equals(provider)) {
            return "image/jpeg";
        }
        return "image/png";
    }

    WebResourceResponse cachedTileFallback(String requestedSt, String z, String x, String y, Map<String, String> cors) {
        for (String alt : TILE_PROVIDERS) {
            if (alt.equals(requestedSt)) continue;
            File af = new File(tileDir, alt + "/" + z + "/" + x + "/" + y + ".tile");
            if (af.exists() && af.length() > 100) {
                try (FileInputStream fis = new FileInputStream(af)) {
                    byte[] bytes = readAll(fis);
                    return new WebResourceResponse(tileMime(alt, bytes), null, 200, "OK", cors, new ByteArrayInputStream(bytes));
                } catch (IOException ignored) {}
            }
        }
        return null;
    }

    void trimTilesAsync() {
        new Thread(() -> {
            try {
                ArrayList<File> all = new ArrayList<>();
                collectFiles(tileDir, all);
                if (all.size() <= MAX_TILES) return;
                Collections.sort(all, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
                int del = all.size() - MAX_TILES;
                for (int i = 0; i < del; i++) all.get(i).delete();
            } catch (Exception ignored) {}
        }).start();
    }

    static void collectFiles(File dir, List<File> out) {
        File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) collectFiles(f, out);
            else out.add(f);
        }
    }

    WebResourceResponse handleTile(Uri u) {
        String host = u.getHost();
        String path = u.getPath();
        if (host == null || path == null) return null;
        String st = null, z = null, x = null, y = null, contentType = "image/png";
        if (host.endsWith("arcgisonline.com")) {
            Matcher m = TILE_ESRI.matcher(path);
            if (!m.find()) return null;
            st = path.contains("Imagery") ? "sat" : (path.contains("Topo") ? "etopo" : "esri");
            z = m.group(1); y = m.group(2); x = m.group(3);
            contentType = "image/jpeg";
        } else {
            Matcher m = TILE_PNG.matcher(path);
            if (!m.find()) return null;
            if (host.endsWith("tile.opentopomap.org")) st = "topo";
            else if (host.endsWith("tile.openstreetmap.fr")) st = "osmfr";
            else st = "osm";
            z = m.group(1); x = m.group(2); y = m.group(3);
        }
        Map<String, String> cors = new HashMap<>();
        cors.put("Access-Control-Allow-Origin", "*");
        cors.put("Cache-Control", "public, max-age=2592000");

        File f = new File(tileDir, st + "/" + z + "/" + x + "/" + y + ".tile");
        if (f.exists() && f.length() > 100) {
            try (FileInputStream fis = new FileInputStream(f)) {
                byte[] bytes = readAll(fis);
                return new WebResourceResponse(tileMime(st, bytes), null, 200, "OK", cors, new ByteArrayInputStream(bytes));
            } catch (IOException ignored) {}
        }
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(u.toString()).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(12000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", TILE_UA);
            c.setRequestProperty("Accept", "image/png,image/jpeg,image/*;q=0.8");
            int code = c.getResponseCode();
            if (code == 200) {
                String ct = c.getContentType();
                if (ct != null && ct.contains(";")) ct = ct.substring(0, ct.indexOf(';')).trim();
                if (ct == null || ct.isEmpty()) ct = contentType;
                byte[] bytes;
                try (InputStream is = c.getInputStream()) { bytes = readAll(is); }
                if (bytes.length > 100) {
                    File parent = f.getParentFile();
                    if (parent != null) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(f)) { fos.write(bytes); } catch (IOException ignored) {}
                    if (tileWrites.incrementAndGet() % 100 == 0) trimTilesAsync();
                }
                return new WebResourceResponse(ct, null, 200, "OK", cors, new ByteArrayInputStream(bytes));
            }
            WebResourceResponse fb = cachedTileFallback(st, z, x, y, cors);
            if (fb != null) return fb;
            return new WebResourceResponse("image/png", null, code, "ERR", cors, new ByteArrayInputStream(new byte[0]));
        } catch (Exception e) {
            WebResourceResponse fb = cachedTileFallback(st, z, x, y, cors);
            if (fb != null) return fb;
            return new WebResourceResponse("image/png", null, 504, "Offline", cors, new ByteArrayInputStream(new byte[0]));
        } finally {
            if (c != null) c.disconnect();
        }
    }

    WebResourceResponse intercept(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (u == null) return null;
        String host = u.getHost();
        if (HOST.equals(host)) return asset(u);
        if ("GET".equals(r.getMethod()) && isTileHost(host)) return handleTile(u);
        return null;
    }

    WebResourceResponse asset(Uri u) {
        String p = u.getPath();
        if (p == null || p.length() <= 1 || "/".equals(p)) p = "/index.html";
        p = p.substring(1);
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        h.put("Access-Control-Allow-Origin", "*");
        if ("sw.js".equals(p)) {
            return new WebResourceResponse(
                "application/javascript",
                "utf-8",
                200,
                "OK",
                h,
                new ByteArrayInputStream(SW_KILLER.getBytes(StandardCharsets.UTF_8))
            );
        }
        if (!isSafeRelPath(p)) {
            return new WebResourceResponse("text/plain", "utf-8", 400, "Bad Request", h, new ByteArrayInputStream(new byte[0]));
        }
        String m = mime(p);
        String enc = (m.startsWith("text/") || m.contains("javascript") || m.contains("json")) ? "utf-8" : null;
        File activeDir = servingOtaDir;
        if (activeDir != null) {
            try {
                File f = new File(activeDir, p);
                String baseCanon = activeDir.getCanonicalPath() + File.separator;
                if (f.getCanonicalPath().startsWith(baseCanon) && f.isFile()) {
                    return new WebResourceResponse(m, enc, 200, "OK", h, new FileInputStream(f));
                }
            } catch (IOException ignored) {}
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new ByteArrayInputStream(new byte[0]));
        }
        try {
            InputStream in = getAssets().open("www/" + p);
            return new WebResourceResponse(m, enc, 200, "OK", h, in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new ByteArrayInputStream(new byte[0]));
        }
    }

    static String extractUnlockKey(Intent intent) {
        if (intent == null) return "";
        Uri u = intent.getData();
        if (u == null) return "";
        if (!"eurotour".equalsIgnoreCase(u.getScheme()) || !"unlock".equalsIgnoreCase(u.getHost())) {
            return "";
        }
        String key = u.getFragment();
        if (key == null || key.trim().isEmpty()) {
            key = u.getQueryParameter("key");
        }
        if (key == null) return "";
        key = key.trim();
        if (key.startsWith("unlock=")) {
            key = key.substring("unlock=".length()).trim();
        }
        if (key.isEmpty() || key.length() > 512) return "";
        return key;
    }

    void dispatchUnlockKey(final String key) {
        if (key == null || key.isEmpty()) return;
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || wv == null) return;
            wv.evaluateJavascript(
                "try{window.dispatchEvent(new CustomEvent('eurotour:unlock',{detail:"
                    + JSONObject.quote(key)
                    + "}))}catch(e){}",
                null
            );
        });
    }

    void handleDeepLink(Intent intent) {
        String key = extractUnlockKey(intent);
        if (key.isEmpty()) return;
        getSharedPreferences("eurotour_state", MODE_PRIVATE)
            .edit()
            .putString("vault_key", key)
            .apply();
        pendingUnlockKey = key;
        if (pageLoaded && wv != null) {
            pendingUnlockKey = "";
            dispatchUnlockKey(key);
        }
    }

    void openOutside(Uri u) {
        try {
            Intent i;
            if ("intent".equals(u.getScheme())) i = Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME);
            else i = new Intent(Intent.ACTION_VIEW, u);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception ignored) {}
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        tileDir = new File(getFilesDir(), "tiles");
        tileDir.mkdirs();
        initOtaOnStart();
        wv = new WebView(this);
        setContentView(wv);
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        bars(night);
        wv.setOnApplyWindowInsetsListener((v, ins) -> {
            int dp = Math.round(ins.getSystemWindowInsetTop() / getResources().getDisplayMetrics().density);
            if (dp != satDp) {
                satDp = dp;
                wv.evaluateJavascript("try{document.documentElement.style.setProperty('--sat','" + dp + "px');dispatchEvent(new Event('resize'))}catch(e){}", null);
            }
            return v.onApplyWindowInsets(ins);
        });
        wv.addJavascriptInterface(new Bridge(), "EurotourApp");
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setGeolocationEnabled(true);
        s.setSupportMultipleWindows(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " EurotourApp");

        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {
                return intercept(r);
            }
        });

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return intercept(r);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                openOutside(u);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && url.startsWith("https://" + HOST + "/")) {
                    pageLoaded = true;
                    String key = pendingUnlockKey;
                    if (key != null && !key.isEmpty()) {
                        pendingUnlockKey = "";
                        dispatchUnlockKey(key);
                    }
                }
            }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    cb.invoke(origin, true, false);
                } else {
                    geoCb = cb;
                    geoOrigin = origin;
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1);
                }
            }
        });

        handleDeepLink(getIntent());
        if (state != null) wv.restoreState(state);
        if (wv.getUrl() == null) wv.loadUrl(START);
        wv.postDelayed(initialOtaTask, 2500L);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleDeepLink(intent);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        boolean ok = false;
        for (int r : res) if (r == PackageManager.PERMISSION_GRANTED) ok = true;
        if (geoCb != null) geoCb.invoke(geoOrigin, ok, false);
        geoCb = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        wv.saveState(out);
    }

    @Override
    public void onBackPressed() {
        wv.evaluateJavascript(
            "(function(){try{return window.EurotourBack ? window.EurotourBack() : 0}catch(e){return 0}})()",
            v -> { if (!"1".equals(v) && !"true".equals(v)) finish(); });
    }

    @Override
    protected void onPause() { super.onPause(); wv.onPause(); }

    @Override
    protected void onResume() {
        super.onResume();
        wv.onResume();
        if (initialOtaDone) scheduleOtaCheck(false);
    }

    @Override
    protected void onDestroy() {
        if (wv != null) wv.removeCallbacks(initialOtaTask);
        super.onDestroy();
    }
}
