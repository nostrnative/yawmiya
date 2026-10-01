package com.hath.yawmiya

import android.content.Intent
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import android.util.Log
import com.hath.yawmiya.service.BootBroadcastReceiver

class MainActivity : TauriActivity() {
    companion object {
        private const val TAG = "MainActivity"
        private var isServiceStarted = false
        
        fun stopBackgroundServiceStatic() {
            Log.d(TAG, "stopBackgroundServiceStatic called")
            isServiceStarted = false
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        
        Log.d(TAG, "MainActivity onCreate")
        
        startBackgroundService()
    }
    
    override fun onDestroy() {
        super.onDestroy()
        Log.d(TAG, "MainActivity onDestroy - keeping service running")
    }
    
    private fun startBackgroundService() {
        if (!isServiceStarted) {
            BootBroadcastReceiver.startServiceSafely(this)
            isServiceStarted = true
            Log.d(TAG, "Background service start requested")
        }
    }
}