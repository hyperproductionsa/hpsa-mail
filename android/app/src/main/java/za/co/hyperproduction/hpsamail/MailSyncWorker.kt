package za.co.hyperproduction.hpsamail

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

class MailSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val context = applicationContext
        if (!MailApi.hasSession(context)) return@withContext Result.success()

        val preferences = context.getSharedPreferences("hpsa_mail_sync", Context.MODE_PRIVATE)
        var cursor = preferences.getString("last_sync_cursor", "").orEmpty()
        var initialSyncComplete = preferences.getBoolean("initial_sync_complete", false)

        try {
            var hasMore: Boolean
            var pages = 0
            do {
                val response = MailApi.sync(context, cursor)
                val changes = response.optJSONArray("changes")
                if (changes != null) {
                    for (index in 0 until changes.length()) {
                        val item = changes.optJSONObject(index) ?: continue
                        val threadId = item.optString("id")
                        val messageCount = item.optInt("message_count")
                        val previousCount = preferences.getInt("message_count_$threadId", 0)
                        if (initialSyncComplete &&
                            messageCount > previousCount &&
                            item.optInt("is_read") == 0 &&
                            item.optInt("is_archived") == 0 &&
                            item.optInt("is_trashed") == 0 &&
                            item.optString("folder_key") == "inbox"
                        ) {
                            notifyNewMail(context, item)
                        }
                        if (threadId.isNotBlank()) preferences.edit().putInt("message_count_$threadId", messageCount).apply()
                    }
                }
                val previousCursor = cursor
                val nextCursor = response.optString("nextCursor", cursor)
                cursor = nextCursor
                hasMore = response.optBoolean("hasMore")
                preferences.edit().putString("last_sync_cursor", cursor).apply()
                if (!hasMore && !initialSyncComplete) {
                    initialSyncComplete = true
                    preferences.edit().putBoolean("initial_sync_complete", true).apply()
                }
                pages++
                if (nextCursor == previousCursor && (changes == null || changes.length() == 0)) break
            } while (hasMore && pages < 5)
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    private fun notifyNewMail(context: Context, item: JSONObject) {
        val settings = context.getSharedPreferences("hpsa_mail_settings", Context.MODE_PRIVATE)
        if (!settings.getBoolean("notifications_enabled", true)) return
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) return

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "New email", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            item.optString("id").hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_mail)
            .setContentTitle(item.optString("subject").ifBlank { "New email" })
            .setContentText(item.optString("snippet").ifBlank { "You have a new message" })
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()

        NotificationManagerCompat.from(context).notify(item.optString("id").hashCode(), notification)
    }

    companion object {
        const val CHANNEL_ID = "hpsa_mail_new_messages"
    }
}
