package com.gabbycss.quadbasket

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

object Notices {
    const val BOT_ID = 1
    private const val RESULT_ID = 2
    private const val BOT_CHANNEL = "bot"
    private const val RESULT_CHANNEL = "rounds"

    fun channels(context: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(BOT_CHANNEL, "Bot running", NotificationManager.IMPORTANCE_LOW)
                .apply { setSound(null, null) }
        )
        manager.createNotificationChannel(
            NotificationChannel(RESULT_CHANNEL, "Round results", NotificationManager.IMPORTANCE_DEFAULT)
        )
    }

    private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE,
    )

    private fun builder(context: Context, channel: String) = NotificationCompat.Builder(context, channel)
        .setSmallIcon(R.drawable.ic_stat_qb)
        .setContentIntent(openApp(context))

    fun bot(context: Context, text: String): Notification = builder(context, BOT_CHANNEL)
        .setContentTitle("QuadBasket")
        .setContentText(text)
        .addAction(0, "Open", openApp(context))
        .setOngoing(true)
        .setSilent(true)
        .setOnlyAlertOnce(true)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .build()

    /** The same id replaces the earlier notification. */
    fun result(context: Context, id: String, title: String, body: String) {
        val notification = builder(context, RESULT_CHANNEL)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .build()
        show(context, RESULT_ID, notification, id)
    }

    fun show(context: Context, id: Int, notification: Notification, tag: String? = null) {
        try {
            NotificationManagerCompat.from(context).notify(tag, id, notification)
        } catch (e: SecurityException) {
            // notifications were not allowed
        }
    }
}
