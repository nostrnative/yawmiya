package com.hath.yawmiya.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import com.hath.yawmiya.MainActivity
import com.hath.yawmiya.R
import java.util.concurrent.TimeUnit

class YawmiyaService : Service() {
    private val CHANNEL_ID = "YawmiyaServiceChannel"
    private val TAG = "YawmiyaService"
    
    private var handler: Handler? = null
    private var reminderRunnable: Runnable? = null
    private var syncRunnable: Runnable? = null
    
    companion object {
        private const val REMINDER_INTERVAL_MS = 60_000L // 1 minute
        private const val SYNC_INTERVAL_MS = 300_000L // 5 minutes
        
        const val ACTION_START_REMINDER_CHECK = "com.hath.yawmiya.START_REMINDER_CHECK"
        const val ACTION_START_SYNC = "com.hath.yawmiya.START_SYNC"
        const val ACTION_STOP = "com.hath.yawmiya.STOP"
        
        const val EXTRA_PUBKEY = "pubkey"
        const val EXTRA_RELAYS = "relays"
        const val EXTRA_LOCAL_RELAY = "local_relay"
        const val EXTRA_REMOTE_RELAYS = "remote_relays"
        const val EXTRA_NSEC = "nsec"
        const val EXTRA_INTERVAL_MINUTES = "interval_minutes"
        const val EXTRA_ONLY_CONTACTS = "only_contacts"
        const val EXTRA_INTERESTED_PUBKEYS = "interested_pubkeys"
    }

    override fun onCreate() {
        super.onCreate()
        Log.d(TAG, "Service onCreate")

        createNotificationChannel()
        if (!startForeground()) return

        handler = Handler(Looper.getMainLooper())

        // Start periodic tasks
        startPeriodicTasks()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand: ${intent?.action}")
        
        when (intent?.action) {
            ACTION_START_REMINDER_CHECK -> {
                startReminderCheck(
                    intent.getStringExtra(EXTRA_PUBKEY) ?: "",
                    intent.getStringArrayListExtra(EXTRA_RELAYS) ?: arrayListOf(),
                    intent.getIntExtra(EXTRA_INTERVAL_MINUTES, 1),
                    intent.getBooleanExtra(EXTRA_ONLY_CONTACTS, true)
                )
            }
            ACTION_START_SYNC -> {
                startSync(
                    intent.getStringExtra(EXTRA_LOCAL_RELAY) ?: "",
                    intent.getStringArrayListExtra(EXTRA_REMOTE_RELAYS) ?: arrayListOf(),
                    intent.getStringExtra(EXTRA_PUBKEY) ?: "",
                    intent.getStringExtra(EXTRA_NSEC) ?: "",
                    intent.getIntExtra(EXTRA_INTERVAL_MINUTES, 5),
                    intent.getBooleanExtra(EXTRA_ONLY_CONTACTS, true),
                    intent.getStringArrayListExtra(EXTRA_INTERESTED_PUBKEYS) ?: arrayListOf()
                )
            }
            ACTION_STOP -> {
                stopPeriodicTasks()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
        }
        
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? {
        return null
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        Log.d(TAG, "onTaskRemoved")
        // If the task is removed, we want to keep the service running
        // On some Android versions, we might need to schedule a restart
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        super.onDestroy()
        Log.d(TAG, "Service onDestroy")
        stopPeriodicTasks()
    }
    
    private fun startPeriodicTasks() {
        // Start reminder check loop
        reminderRunnable = object : Runnable {
            override fun run() {
                try {
                    Log.d(TAG, "Running reminder check")
                    // TODO: Implement reminder check logic
                } catch (e: Exception) {
                    Log.e(TAG, "Error in reminder check", e)
                }
                handler?.postDelayed(this, REMINDER_INTERVAL_MS)
            }
        }
        handler?.postDelayed(reminderRunnable!!, REMINDER_INTERVAL_MS)

        // Start sync loop
        syncRunnable = object : Runnable {
            override fun run() {
                try {
                    Log.d(TAG, "Running sync")
                    // TODO: Implement sync logic
                } catch (e: Exception) {
                    Log.e(TAG, "Error in sync", e)
                }
                handler?.postDelayed(this, SYNC_INTERVAL_MS)
            }
        }
        handler?.postDelayed(syncRunnable!!, SYNC_INTERVAL_MS)

        Log.d(TAG, "Periodic tasks started")
    }
    
    private fun stopPeriodicTasks() {
        reminderRunnable?.let { handler?.removeCallbacks(it) }
        syncRunnable?.let { handler?.removeCallbacks(it) }
        reminderRunnable = null
        syncRunnable = null
        Log.d(TAG, "Periodic tasks stopped")
    }
    
    private fun startReminderCheck(pubkey: String, _relays: ArrayList<String>, intervalMinutes: Int, _onlyContacts: Boolean) {
        // Store settings for periodic checks
        // In a real app, you'd persist these to SharedPreferences
        Log.d(TAG, "Reminder check configured: pubkey=$pubkey, interval=$intervalMinutes")
    }
    
    private fun startSync(
        localRelay: String,
        _remoteRelays: ArrayList<String>,
        pubkey: String,
        _nsec: String,
        intervalMinutes: Int,
        _onlyContacts: Boolean,
        _interestedPubkeys: ArrayList<String>
    ) {
        // Store settings for periodic syncs
        Log.d(TAG, "Sync configured: pubkey=$pubkey, local=$localRelay, interval=$intervalMinutes")
    }
    

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val serviceChannel = NotificationChannel(
                CHANNEL_ID,
                "Yawmiya Background Service",
                NotificationManager.IMPORTANCE_LOW
            )
            serviceChannel.description = "Keeps your calendar synced and shows reminders"
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(serviceChannel)
        }
    }
    
    /** Returns false when the system refused foreground promotion. */
    private fun startForeground(): Boolean {
        val notification = createNotification()
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    1,
                    notification,
                    android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
                )
            } else {
                startForeground(1, notification)
            }
            true
        } catch (e: Exception) {
            // Promotion refused (background start restrictions, missing
            // notification permission, ...). Stop instead of letting the
            // system kill the process for not calling startForeground in time.
            Log.w(TAG, "Could not enter foreground, stopping service: ${e.message}")
            stopSelf()
            false
        }
    }

    private fun createNotification(): Notification {
        val notificationIntent = Intent(this, MainActivity::class.java)
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            notificationIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Yawmiya Running")
            .setContentText("Syncing calendar and checking reminders...")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()
    }
}