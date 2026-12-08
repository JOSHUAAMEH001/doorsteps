package ng.com.doorsteps.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * In-app update: downloads the new DOORS app inside the app (no browser, no Downloads folder)
 * and opens Android's installer. Android always asks the person to confirm the install, and the
 * first time it asks them to allow DOORS to install apps. Only DOORS's own website is accepted.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final String ALLOWED_PREFIX = "https://www.doorsteps.com.ng/";
    private volatile boolean busy = false;

    @PluginMethod
    public void install(PluginCall call) {
        final String url = call.getString("url", "");
        if (url == null || !url.startsWith(ALLOWED_PREFIX)) {
            call.reject("bad-url");
            return;
        }
        if (busy) {
            call.reject("busy");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            // First time: send the person to the switch "Allow from this source", then they tap Update again.
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settings);
            JSObject out = new JSObject();
            out.put("status", "needs-permission");
            call.resolve(out);
            return;
        }
        busy = true;
        new Thread(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("no-dir");
                File apk = new File(dir, "doors-update.apk");
                File part = new File(dir, "doors-update.part");
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                if (conn.getResponseCode() != 200) throw new IllegalStateException("http-" + conn.getResponseCode());
                long total = conn.getContentLengthLong();
                long done = 0;
                int lastPercent = -1;
                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int percent = (int) (done * 100 / total);
                            if (percent != lastPercent) {
                                lastPercent = percent;
                                JSObject p = new JSObject();
                                p.put("percent", percent);
                                notifyListeners("progress", p);
                            }
                        }
                    }
                }
                if (total > 0 && done != total) throw new IllegalStateException("incomplete");
                if (apk.exists() && !apk.delete()) throw new IllegalStateException("replace-failed");
                if (!part.renameTo(apk)) throw new IllegalStateException("rename-failed");

                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent open = new Intent(Intent.ACTION_VIEW);
                open.setDataAndType(uri, "application/vnd.android.package-archive");
                open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(open);
                JSObject ok = new JSObject();
                ok.put("status", "installing");
                call.resolve(ok);
            } catch (Exception e) {
                call.reject("download-failed");
            } finally {
                busy = false;
            }
        }).start();
    }
}
