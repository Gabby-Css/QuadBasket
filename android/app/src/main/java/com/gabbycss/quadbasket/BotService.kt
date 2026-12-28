package com.gabbycss.quadbasket

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the process alive while the practice bot is on, and the CPU awake only while there is something to watch.
 * Between market windows the phone may sleep; an alarm wakes the page shortly before the next one.
 * All state is touched on the main thread only.
 */
class BotService : Service() {
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            ServiceCompat.startForeground(
                this,
                Notices.BOT_ID,
                Notices.bot(this, text),
                if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0,
            )
        } catch (e: Exception) {
            // The system would not let it start from here; it is tried again when the app is opened.
            finish()
            return START_NOT_STICKY
        }
        instance = this
        // startForeground must be called even if the bot was already switched off.
        if (!wanted) finish() else {
            // Woken by the alarm: stay awake until the page says it may sleep again.
            if (intent?.action == WAKE) awake = true
            applyPower()
        }
        return START_NOT_STICKY
    }

    private fun applyPower() {
        if (awake) holdCpu() else release()
        val alarms = getSystemService(AlarmManager::class.java) ?: return
        val wake = wakeIntent(this)
        if (wanted && !awake && wakeAt > 0L) {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wakeAt * 1000L, wake)
        } else {
            alarms.cancel(wake)
        }
    }

    @SuppressLint("WakelockTimeout")
    private fun holdCpu() {
        if (wakeLock != null) return
        wakeLock = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "quadbasket:bot")
            .apply {
                setReferenceCounted(false)
                acquire()
            }
    }

    private fun release() {
        wakeLock?.takeIf { it.isHeld }?.release()
        wakeLock = null
    }

    private fun finish() {
        release()
        getSystemService(AlarmManager::class.java)?.cancel(wakeIntent(this))
        if (instance === this) instance = null
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    /** Swiped away from recent apps: the page is gone, so the bot is too. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        wanted = false
        finish()
    }

    override fun onDestroy() {
        release()
        if (instance === this) instance = null
        super.onDestroy()
    }

    companion object {
        private const val WAKE = "com.gabbycss.quadbasket.WAKE"
        private var wanted = false
        private var awake = true
        private var wakeAt = 0L
        private var text = ""
        private var instance: BotService? = null

        private fun wakeIntent(context: Context): PendingIntent {
            val intent = Intent(context, BotService::class.java).setAction(WAKE)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            return if (Build.VERSION.SDK_INT >= 26) {
                PendingIntent.getForegroundService(context, 1, intent, flags)
            } else {
                PendingIntent.getService(context, 1, intent, flags)
            }
        }

        fun set(context: Context, on: Boolean, text: String, awake: Boolean, wakeAt: Long) {
            wanted = on
            this.text = text
            this.awake = awake
            this.wakeAt = wakeAt
            val running = instance
            when {
                !on -> running?.finish()
                running != null -> {
                    Notices.show(context, Notices.BOT_ID, Notices.bot(context, text))
                    running.applyPower()
                }
                else -> start(context)
            }
        }

        fun retry(context: Context) {
            if (wanted && instance == null) start(context)
        }

        private fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, BotService::class.java))
            } catch (e: IllegalStateException) {
                // ForegroundServiceStartNotAllowedException: the app just left the screen
            }
        }
    }
}
