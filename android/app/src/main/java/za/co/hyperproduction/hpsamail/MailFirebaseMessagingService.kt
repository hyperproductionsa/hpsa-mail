package za.co.hyperproduction.hpsamail

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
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
        if (!MailApi.hasSession(this)) return
        CoroutineScope(Dispatchers.IO).launch {
            runCatching {
                MailApi.registerDeviceToken(this@MailFirebaseMessagingService, token)
                MailApi.accountPreferences(this@MailFirebaseMessagingService, "hpsa_mail_push")
                    ?.edit()?.putString("token", token)?.apply()
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val threadId = data["threadId"].orEmpty()
        if (threadId.isBlank() || !MailApi.hasSession(this) || data["userId"] != MailApi.sessionUserId(this)) return
        showNotification(
            threadId = threadId,
            mailboxId = data["mailboxId"].orEmpty(),
            title = data["title"].orEmpty().ifBlank { "New email" },
            body = data["body"].orEmpty().ifBlank { "You have a new message" }
        )
    }

    private fun showNotification(threadId: String, mailboxId: String, title: String, body: String) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return

        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(MailSyncWorker.CHANNEL_ID, "New email", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_NOTIFICATION_THREAD_ID, threadId)
            putExtra(MainActivity.EXTRA_NOTIFICATION_MAILBOX_ID, mailboxId)
        }
        val notificationId = threadId.hashCode()
        val pendingIntent = PendingIntent.getActivity(
            this, notificationId, intent,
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
}
