package com.hath.yawmiya.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log

class BootBroadcastReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            intent.action == "android.intent.action.QUICKBOOT_POWERON"
        ) {
            startServiceSafely(context)
        }
    }

    companion object {
        private const val TAG = "BootBroadcastReceiver"

        /**
         * Android 12+ only lets apps start foreground services from the
         * background in narrow windows. If the system refuses, log and give
         * up: the service is started again the next time the app is opened.
         * Never let this crash the process.
         */
        fun startServiceSafely(context: Context) {
            val serviceIntent = Intent(context, YawmiyaService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(serviceIntent)
                } else {
                    context.startService(serviceIntent)
                }
            } catch (e: Exception) {
                // Includes ForegroundServiceStartNotAllowedException (API 31+)
                // and SecurityException. A receiver has no UI to recover in.
                Log.w(TAG, "Background service not started: ${e.message}")
            }
        }
    }
}
