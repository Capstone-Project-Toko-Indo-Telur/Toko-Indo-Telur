package id.indotelur.kasir.lokal;

import android.content.Intent;
import android.content.ClipData;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import android.os.Build;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Updates only this app, from our release repository, after explicit user action. */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdater extends Plugin {
    private static final String RELEASES = "https://github.com/Capstone-Project-Toko-Indo-Telur/Toko-Indo-Telur/releases/";
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private volatile JSONObject candidate;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    @Override protected void handleOnDestroy() { worker.shutdownNow(); }

    private String channel() { return getContext().getPackageName().endsWith(".online") ? "online" : "lokal"; }
    private PackageInfo installed() throws Exception {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNATURES);
    }
    // Follow only HTTPS redirects to GitHub's release asset hosts; never forward cookies or credentials.
    private HttpURLConnection connect(String address) throws Exception {
        for (int i = 0; i < 6; i++) {
            URL url = new URL(address);
            String host = url.getHost();
            if (!url.getProtocol().equals("https") || url.getUserInfo() != null ||
                !(host.equals("github.com") || host.equals("release-assets.githubusercontent.com") || host.equals("objects.githubusercontent.com"))) {
                throw new IOException("Alamat pembaruan tidak diizinkan.");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("User-Agent", "IndoTelur-Updater");
            int code = connection.getResponseCode();
            if (code >= 300 && code < 400) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null) throw new IOException("Alamat unduhan tidak tersedia.");
                address = new URL(url, location).toString();
            } else if (code == 200) return connection;
            else { connection.disconnect(); throw new IOException(code == 404 ? "Belum ada rilis pembaruan yang diterbitkan." : "Server pembaruan belum tersedia."); }
        }
        throw new IOException("Terlalu banyak pengalihan unduhan.");
    }

    @PluginMethod
    public void check(PluginCall call) {
        worker.execute(() -> {
            HttpURLConnection connection = null;
            try {
                PackageInfo current = installed();
                connection = connect(RELEASES + "latest/download/update-" + channel() + ".json");
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[4096]; int length;
                    while ((length = input.read(buffer)) != -1) {
                        if (output.size() + length > 32768) throw new IOException("Informasi pembaruan terlalu besar.");
                        output.write(buffer, 0, length);
                    }
                }
                JSONObject release = new JSONObject(output.toString("UTF-8"));
                String url = release.getString("url");
                if (!release.getString("packageId").equals(current.packageName) ||
                    !release.getString("sha256").matches("[a-fA-F0-9]{64}") ||
                    !url.startsWith(RELEASES + "download/") || !url.endsWith(".apk") ||
                    release.getLong("size") <= 0 || release.getLong("size") > 150000000 ||
                    release.getInt("versionCode") <= 0 || release.getString("versionName").length() > 40) {
                    throw new IOException("Informasi pembaruan tidak valid.");
                }
                boolean available = release.getInt("versionCode") > PackageInfoCompat.getLongVersionCode(current);
                candidate = available ? release : null;
                JSObject result = new JSObject();
                result.put("available", available);
                result.put("currentVersion", current.versionName);
                result.put("versionName", release.getString("versionName"));
                result.put("size", release.getLong("size"));
                call.resolve(result);
            } catch (Exception error) { call.reject("Tidak bisa memeriksa pembaruan. " + error.getMessage()); }
            finally { if (connection != null) connection.disconnect(); }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        JSONObject release = candidate;
        if (release == null) { call.reject("Periksa versi terbaru terlebih dahulu."); return; }
        if (!downloading.compareAndSet(false, true)) { call.reject("Pembaruan sedang diproses."); return; }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())));
                    JSObject result = new JSObject(); result.put("permissionRequired", true); call.resolve(result);
                } catch (Exception error) { call.reject("Buka Pengaturan Android untuk mengizinkan instalasi dari aplikasi ini."); }
                finally { downloading.set(false); }
            });
            return;
        }
        worker.execute(() -> {
            HttpURLConnection connection = null;
            File apk = new File(getContext().getCacheDir(), "kasir-update.apk");
            try {
                connection = connect(release.getString("url"));
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long total = release.getLong("size"), count = 0; int lastPercent = -1;
                try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(apk)) {
                    byte[] buffer = new byte[32768]; int length;
                    while ((length = input.read(buffer)) != -1) {
                        count += length;
                        if (count > total) throw new IOException("Ukuran APK berbeda dari rilis.");
                        output.write(buffer, 0, length); digest.update(buffer, 0, length);
                        int percent = (int) (count * 100 / total);
                        if (percent != lastPercent) {
                            JSObject progress = new JSObject(); progress.put("percent", percent);
                            notifyListeners("progress", progress); lastPercent = percent;
                        }
                    }
                }
                StringBuilder hash = new StringBuilder();
                for (byte value : digest.digest()) hash.append(String.format("%02x", value & 255));
                if (count != total || !hash.toString().equalsIgnoreCase(release.getString("sha256"))) throw new IOException("APK tidak lengkap atau checksum tidak cocok. Coba unduh lagi.");
                PackageInfo current = installed();
                PackageInfo incoming = getContext().getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNATURES);
                if (incoming == null || !incoming.packageName.equals(current.packageName) ||
                    PackageInfoCompat.getLongVersionCode(incoming) != release.getInt("versionCode") || PackageInfoCompat.getLongVersionCode(incoming) <= PackageInfoCompat.getLongVersionCode(current) ||
                    incoming.signatures == null || current.signatures == null || !Arrays.equals(incoming.signatures, current.signatures)) {
                    throw new IOException("Identitas, versi, atau tanda tangan APK tidak cocok. Jangan hapus aplikasi lama.");
                }
                getActivity().runOnUiThread(() -> {
                    try {
                        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                        Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        intent.setClipData(ClipData.newRawUri("Pembaruan APK", uri));
                        getActivity().startActivity(intent);
                        JSObject result = new JSObject(); result.put("installerOpened", true); call.resolve(result);
                    } catch (Exception error) { call.reject("Pemasang Android tidak tersedia."); }
                    finally { downloading.set(false); }
                });
            } catch (Exception error) {
                apk.delete(); downloading.set(false);
                call.reject("Pembaruan gagal. " + error.getMessage());
            } finally { if (connection != null) connection.disconnect(); }
        });
    }
}
