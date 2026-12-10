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
import java.time.Instant

class MailSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val context = applicationContext
        if (!MailApi.hasSession(context)) return@withContext Result.success()

        val preferences = MailApi.accountPreferences(context, "hpsa_mail_sync")
            ?: return@withContext Result.success()
        try {
            val storedSince = preferences.getString("last_sync_at", null)
            if (storedSince.isNullOrBlank()) {
                // Establish a baseline first so existing unread mail or ordinary thread edits
                // are not mistaken for newly arrived messages on the first background run.
                val baseline = MailApi.threads(context, "inbox")
                val rows = baseline.optJSONArray("threads")
                val editor = preferences.edit()
                if (rows != null) {
                    for (index in 0 until rows.length()) {
                        val item = rows.optJSONObject(index) ?: continue
                        val id = item.optString("id")
                        if (id.isNotBlank()) editor.putInt("message_count_$id", item.optInt("message_count"))
                    }
                }
                editor.putString("last_sync_at", Instant.now().toString()).apply()
                return@withContext Result.success()
            }
            val response = MailApi.sync(context, storedSince)
            val pushRegistered = MailApi.accountPreferences(context, "hpsa_mail_push")?.getBoolean("registered", false) == true
            val changes = response.optJSONArray("changes")
            if (changes != null) {
                for (index in 0 until changes.length()) {
                    val item = changes.optJSONObject(index) ?: continue
                    val threadId = item.optString("id")
                    val messageCount = item.optInt("message_count")
                    val previousCount = preferences.getInt("message_count_$threadId", 0)
                    if (!pushRegistered && messageCount > previousCount && item.optInt("is_read") == 0 && item.optString("folder_key") == "inbox") {
                        notifyNewMail(context, item)
                    }
                    if (threadId.isNotBlank()) preferences.edit().putInt("message_count_$threadId", messageCount).apply()
                }
            }
            preferences.edit()
                .putString("last_sync_at", response.optString("serverTime").ifBlank { Instant.now().toString() })
                .apply()
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    private fun notifyNewMail(context: Context, item: JSONObject) {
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
            putExtra(MainActivity.EXTRA_NOTIFICATION_THREAD_ID, item.optString("id"))
            putExtra(MainActivity.EXTRA_NOTIFICATION_MAILBOX_ID, item.optString("mailbox_id"))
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
