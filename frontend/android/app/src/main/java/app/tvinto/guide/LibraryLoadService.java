package app.tvinto.guide;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Keeps the app running while a film, show or channel library loads (card 58).
 *
 * The load itself stays where it was -- downloaded by GuideDownloadPlugin, read
 * by a worker, filed by the web app -- because all of that is shared with the
 * desktop. What it lacked was a process Android lets run: out of sight the app
 * is cached and frozen within seconds, and with the screen off the CPU sleeps,
 * so a first load of 200,000 films stopped and began again from nothing
 * when the app came back. A foreground service is the only way Android keeps a
 * WebView's work going; WorkManager can only run Java. Its notification is
 * required and kept quiet (no sound, lowest importance).
 *
 * dataSync is the type for it. From Android 15 it may run six hours a day,
 * against a library load of minutes; `onTimeout` lets go if that is ever hit.
 *
 * A partial wake lock and a Wi-Fi lock hold while it runs, so a locked phone
 * goes on downloading; and the page is kept from being frozen as hidden
 * (LoadingWebView). Started and stopped by GuideDownloadPlugin.keepRunning
 * and letGo, which count the holders.
 */
public class LibraryLoadService extends Service {

    static final String EXTRA_TEXT = "text";

    private static final String CHANNEL_ID = "library-loads";
    private static final int NOTIFICATION_ID = 7311;

    /** The running service, for letting go without starting a service from the background. */
    @Nullable
    private static volatile LibraryLoadService running;

    /** Set when the last holder let go before the service had started. */
    private static volatile boolean stopWhenStarted;

    @Nullable
    private PowerManager.WakeLock wakeLock;

    @Nullable
    private WifiManager.WifiLock wifiLock;

    /**
     * Starts the service. False where Android will not let a foreground
     * service start now -- the app already out of sight, from Android 12.
     */
    static boolean start(Context context, String text) {
        stopWhenStarted = false;
        Intent intent = new Intent(context, LibraryLoadService.class).putExtra(EXTRA_TEXT, text);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
            return true;
        } catch (RuntimeException refused) {
            return false;
        }
    }

    /** Whether it is running and not told to stop. */
    static boolean isRunning() {
        return running != null && !stopWhenStarted;
    }

    /** Stops the service, now or as soon as it has started. On the main thread. */
    static void stop() {
        LibraryLoadService service = running;
        if (service == null) {
            stopWhenStarted = true;
            return;
        }
        service.finish();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        String text = intent == null ? null : intent.getStringExtra(EXTRA_TEXT);
        try {
            goForeground(text == null ? "" : text);
        } catch (RuntimeException refused) {
            // Out of sight by the time it got here: nothing to hold.
            stopSelf();
            return START_NOT_STICKY;
        }
        running = this;
        hold();
        LoadingWebView.setHeld(true);
        if (stopWhenStarted) {
            finish();
        }
        // Not restarted by the system: the load it served died with the app.
        return START_NOT_STICKY;
    }

    @Override
    public void onTimeout(int startId, int type) {
        finish();
    }

    @Override
    public void onDestroy() {
        release();
        if (running == this) {
            running = null;
        }
        super.onDestroy();
    }

    private void goForeground(String text) {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Library loading", NotificationManager.IMPORTANCE_MIN);
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent tap = open == null ? null : PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(text)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setSilent(true)
            .setOngoing(true)
            .setContentIntent(tap)
            .build();
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification,
            Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0);
    }

    @SuppressWarnings("deprecation") // HIGH_PERF: the one mode that holds with the screen off.
    private void hold() {
        if (wakeLock == null) {
            PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (power != null) {
                wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tvinto:library-load");
                // A bound, in case a holder never lets go: a library load is minutes.
                wakeLock.acquire(2 * 60 * 60 * 1000L);
            }
        }
        if (wifiLock == null) {
            WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi != null) {
                wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "tvinto:library-load");
                wifiLock.acquire();
            }
        }
    }

    private void release() {
        LoadingWebView.setHeld(false);
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        wakeLock = null;
        if (wifiLock != null && wifiLock.isHeld()) {
            wifiLock.release();
        }
        wifiLock = null;
    }

    private void finish() {
        release();
        running = null;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }
}
