package com.sitishub.yougo;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Keeps the app alive while a video plays in background, with Play/Pause in the notification. */
public class PlaybackService extends Service {

    static final String CH = "yougo_play";
    static final int ID = 42;
    static final String ACT_SHOW = "show", ACT_TOGGLE = "toggle", ACT_STOP = "stop";
    static boolean running = false;
    private android.os.PowerManager.WakeLock cpuLock;
    private android.net.wifi.WifiManager.WifiLock wifiLock;

    /** Keeps the processor and the Wi-Fi awake while playing with the screen off. */
    @SuppressWarnings("deprecation")
    private void holdLocks() {
        try {
            if (cpuLock == null) {
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                cpuLock = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "YouGo:play");
                cpuLock.setReferenceCounted(false);
            }
            if (!cpuLock.isHeld()) cpuLock.acquire(6 * 60 * 60 * 1000L);
        } catch (Throwable ignored) {}
        try {
            if (wifiLock == null) {
                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                wifiLock = wm.createWifiLock(android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF, "YouGo:play");
                wifiLock.setReferenceCounted(false);
            }
            if (!wifiLock.isHeld()) wifiLock.acquire();
        } catch (Throwable ignored) {}
    }

    private void dropLocks() {
        try { if (cpuLock != null && cpuLock.isHeld()) cpuLock.release(); } catch (Throwable ignored) {}
        try { if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); } catch (Throwable ignored) {}
    }

    static void start(Context c, String title, boolean playing) {
        Intent i = new Intent(c, PlaybackService.class);
        i.setAction(ACT_SHOW);
        i.putExtra("title", title);
        i.putExtra("playing", playing);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Throwable ignored) {
            // background start not allowed on this Android version: audio may stop when screen is off
        }
    }

    static void update(Context c, String title, boolean playing) {
        if (!running) return;
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(ID, build(c, title == null ? "YouGo" : title, playing));
        } catch (Throwable ignored) {}
    }

    static void stop(Context c) {
        try { c.stopService(new Intent(c, PlaybackService.class)); } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACT_STOP.equals(action)) {
            MainActivity a = MainActivity.instance;
            if (a != null) a.control("pause");
            stopSelfSafe();
            return START_NOT_STICKY;
        }
        if (ACT_TOGGLE.equals(action)) {
            MainActivity a = MainActivity.instance;
            if (a != null) a.control("toggle");
            return START_NOT_STICKY;
        }
        String title = intent != null ? intent.getStringExtra("title") : null;
        boolean playing = intent == null || intent.getBooleanExtra("playing", true);
        try {
            Notification n = build(this, title == null ? "YouGo" : title, playing);
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(ID, n);
            running = true;
            holdLocks();
        } catch (Throwable t) {
            stopSelfSafe();
        }
        return START_NOT_STICKY;
    }

    private void stopSelfSafe() {
        running = false;
        dropLocks();
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
            else stopForeground(true);
        } catch (Throwable ignored) {}
        stopSelf();
    }

    @SuppressWarnings("deprecation")
    static Notification build(Context c, String title, boolean playing) {
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CH) == null) {
            NotificationChannel ch = new NotificationChannel(CH, "Redare YouGo", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pOpen = PendingIntent.getActivity(c, 1, open, fl);
        PendingIntent pToggle = PendingIntent.getService(c, 2, new Intent(c, PlaybackService.class).setAction(ACT_TOGGLE), fl);
        PendingIntent pStop = PendingIntent.getService(c, 3, new Intent(c, PlaybackService.class).setAction(ACT_STOP), fl);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_notif)
                .setContentTitle(title)
                .setContentText(playing ? "Se redă în YouGo" : "Pe pauză")
                .setContentIntent(pOpen)
                .setOngoing(playing)
                .setShowWhen(false)
                .addAction(new Notification.Action(0, playing ? "Pauză" : "Redă", pToggle))
                .addAction(new Notification.Action(0, "Închide", pStop));
        if (Build.VERSION.SDK_INT >= 21) b.setVisibility(Notification.VISIBILITY_PUBLIC);
        b.setStyle(new Notification.MediaStyle().setShowActionsInCompactView(0, 1));
        return b.build();
    }

    @Override
    public void onDestroy() {
        running = false;
        dropLocks();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
