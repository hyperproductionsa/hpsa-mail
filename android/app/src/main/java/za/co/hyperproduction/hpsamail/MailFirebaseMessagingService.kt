package za.co.hyperproduction.hpsamail

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class MailFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d(TAG, "New FCM token received: $token")

        // Cache token in device SharedPreferences so MainActivity can register it even if received before login
        getSharedPreferences(PREFS_FCM, MODE_PRIVATE)
            .edit()
            .putString("fcm_token", token)
            .apply()

        if (MailApi.hasSession(this)) {
            CoroutineScope(Dispatchers.IO).launch {
                runCatching {
                    MailApi.registerDeviceToken(this@MailFirebaseMessagingService, token)
                    MailApi.accountPreferences(this@MailFirebaseMessagingService, "hpsa_mail_push")
                        ?.edit()?.putString("token", token)?.apply()
                }.onFailure { e ->
                    Log.e(TAG, "Failed to register FCM token with backend in onNewToken", e)
                }
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        Log.d(TAG, "FCM Message received from: ${message.from}")

        val data = message.data
        val notification = message.notification

        val threadId = data["threadId"] ?: data["thread_id"] ?: ""
        val mailboxId = data["mailboxId"] ?: data["mailbox_id"] ?: ""
        val userId = data["userId"] ?: data["user_id"]

        if (!MailApi.hasSession(this)) return

        val currentUserId = MailApi.sessionUserId(this)
        if (!userId.isNullOrBlank() && currentUserId != null && userId != currentUserId) {
            Log.d(TAG, "FCM message intended for user $userId, but current user is $currentUserId. Ignoring.")
            return
        }

        val title = notification?.title
            ?: data["title"]
            ?: data["subject"]
            ?: "New email"

        val body = notification?.body
            ?: data["body"]
            ?: data["snippet"]
            ?: "You have a new message"

        showNotification(
            threadId = threadId,
            mailboxId = mailboxId,
            title = title,
            body = body
        )
    }

    private fun showNotification(threadId: String, mailboxId: String, title: String, body: String) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            Log.w(TAG, "POST_NOTIFICATIONS permission not granted; skipping notification")
            return
        }

        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                MailSyncWorker.CHANNEL_ID,
                "New email",
                NotificationManager.IMPORTANCE_DEFAULT
            )
            manager.createNotificationChannel(channel)
        }

        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (threadId.isNotBlank()) {
                putExtra(MainActivity.EXTRA_NOTIFICATION_THREAD_ID, threadId)
            }
            if (mailboxId.isNotBlank()) {
                putExtra(MainActivity.EXTRA_NOTIFICATION_MAILBOX_ID, mailboxId)
            }
        }

        val notificationId = if (threadId.isNotBlank()) threadId.hashCode() else System.currentTimeMillis().toInt()
        val pendingIntent = PendingIntent.getActivity(
            this,
            notificationId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(this, MailSyncWorker.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_mail)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()

        NotificationManagerCompat.from(this).notify(notificationId, notification)
    }

    companion object {
        private const val TAG = "MailFCMService"
        private const val PREFS_FCM = "hpsa_mail_fcm_cache"
    }
}
