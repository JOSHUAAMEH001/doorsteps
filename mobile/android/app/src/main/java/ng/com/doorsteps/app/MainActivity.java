package ng.com.doorsteps.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** Must match the channel_id the server puts on every order push. */
    public static final String ORDERS_CHANNEL_ID = "doors_orders";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        createOrdersChannel();
        askForNotificationPermission();
    }

    /**
     * The "New orders" channel: maximum importance, the DOORS alarm sound played as an alarm,
     * a long vibration, visible on the lock screen. Created here (not from the website) so it
     * exists even when the app has never been opened to a signed-in screen.
     */
    private void createOrdersChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;

        Uri sound = Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.doors_alarm);
        AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

        NotificationChannel channel = new NotificationChannel(
                ORDERS_CHANNEL_ID, "New orders and deliveries", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Rings loudly when a new order or delivery request arrives.");
        channel.setSound(sound, attributes);
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 500, 200, 500, 200, 500, 200, 500});
        channel.enableLights(true);
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        // Only takes effect if the person allows DOORS to override Do Not Disturb in system settings.
        channel.setBypassDnd(true);
        manager.createNotificationChannel(channel);
    }

    /** Android 13+ needs the person's OK before any notification can show. */
    private void askForNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4101);
    }
}
