package za.co.hyperproduction.hpsamail

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

private const val API_BASE_URL = "https://hpsa-mail.hyperproductionsa.workers.dev"
private const val PREFS = "hpsa_mail_session"

class MailApiException(val statusCode: Int, message: String) : IllegalStateException(message)

data class ApiMailbox(val id: String, val email: String, val name: String, val primary: Boolean)

object MailApi {
    private fun token(context: Context): String? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("token", null)

    fun saveSession(context: Context, value: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("token", value).apply()
    }

    fun clearSession(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }

    fun hasSession(context: Context): Boolean = !token(context).isNullOrBlank()

    fun sessionUserId(context: Context): String? {
        val payload = token(context)?.split(".")?.getOrNull(1) ?: return null
        return runCatching {
            val decoded = android.util.Base64.decode(
                payload,
                android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING
            )
            JSONObject(String(decoded, Charsets.UTF_8)).optString("sub").takeIf { it.isNotBlank() }
        }.getOrNull()
    }

    fun accountPreferences(context: Context, namespace: String): android.content.SharedPreferences? {
        val userId = sessionUserId(context) ?: return null
        return context.getSharedPreferences("${namespace}_$userId", Context.MODE_PRIVATE)
    }

    private fun cachePreferences(context: Context): android.content.SharedPreferences? =
        accountPreferences(context, "hpsa_mail_cache")

    private fun invalidateCachePrefix(context: Context, prefix: String) {
        val preferences = cachePreferences(context) ?: return
        val editor = preferences.edit()
        preferences.all.keys.filter { it.startsWith(prefix) }.forEach { editor.remove(it) }
        editor.apply()
    }

    private fun readCache(context: Context, key: String): String? =
        cachePreferences(context)?.getString(key, null)

    private fun writeCache(context: Context, key: String, value: String) {
        cachePreferences(context)?.edit()?.putString(key, value)?.apply()
    }

    fun cachedMe(context: Context): JSONObject? =
        readCache(context, "profile")?.let { runCatching { JSONObject(it) }.getOrNull() }

    fun cachedMailboxes(context: Context): List<ApiMailbox>? {
        val rows = readCache(context, "mailboxes")?.let { runCatching { JSONArray(it) }.getOrNull() } ?: return null
        return buildList {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                add(ApiMailbox(row.optString("id"), row.optString("email"), row.optString("name"), row.optInt("is_primary") == 1))
            }
        }
    }

    fun cachedThreads(context: Context, folder: String, mailboxId: String): JSONObject? =
        readCache(context, "threads_${folder}_${mailboxId}")?.let { runCatching { JSONObject(it) }.getOrNull() }

    fun cachedThread(context: Context, id: String, mailboxId: String = ""): JSONObject? =
        readCache(context, "thread_detail_${mailboxId}_${id}")
            ?.let { runCatching { JSONObject(it) }.getOrNull() }

    fun cachedDrafts(context: Context, mailboxId: String): JSONArray? =
        readCache(context, "drafts_${mailboxId}")?.let { runCatching { JSONArray(it) }.getOrNull() }

    private fun requestText(context: Context, method: String, path: String, payload: JSONObject? = null): String {
        val connection = (URL(API_BASE_URL + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15000
            readTimeout = 20000
            setRequestProperty("Accept", "application/json")
            token(context)?.let { setRequestProperty("Authorization", "Bearer $it") }
            if (payload != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (payload != null) connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (code !in 200..299) {
                val error = runCatching { JSONObject(response).optString("error") }.getOrNull().orEmpty()
                throw MailApiException(code, error.ifBlank { "Request failed ($code)" })
            }
            return response
        } finally {
            connection.disconnect()
        }
    }

    private fun requestObject(context: Context, method: String, path: String, payload: JSONObject? = null): JSONObject =
        JSONObject(requestText(context, method, path, payload))

    private fun requestArray(context: Context, method: String, path: String): JSONArray =
        JSONArray(requestText(context, method, path))

    fun authenticate(context: Context, email: String, password: String, register: Boolean, setupKey: String = ""): String {
        val payload = JSONObject().put("email", email.trim()).put("password", password)
        if (register) payload.put("setupKey", setupKey)
        val result = requestObject(context, "POST", if (register) "/api/auth/register" else "/api/auth/login", payload)
        val value = result.optString("token")
        if (value.isBlank()) throw IllegalStateException("The server did not return a session token")
        saveSession(context, value)
        return value
    }

    fun changePassword(context: Context, email: String, password: String, setupKey: String): String {
        val payload = JSONObject()
            .put("email", email.trim())
            .put("password", password)
            .put("setupKey", setupKey)
        val result = requestObject(context, "POST", "/api/auth/password", payload)
        val value = result.optString("token")
        if (value.isBlank()) throw IllegalStateException("The server did not return a session token")
        saveSession(context, value)
        return value
    }

    fun authSetupAvailable(context: Context): Boolean =
        requestObject(context, "GET", "/api/auth/status").optBoolean("initialized").not()

    fun me(context: Context): JSONObject {
        val result = requestObject(context, "GET", "/api/me")
        writeCache(context, "profile", result.toString())
        return result
    }

    fun mailboxes(context: Context): List<ApiMailbox> {
        val rows = requestArray(context, "GET", "/api/mailboxes")
        writeCache(context, "mailboxes", rows.toString())
        return buildList {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                add(ApiMailbox(row.optString("id"), row.optString("email"), row.optString("name"), row.optInt("is_primary") == 1))
            }
        }
    }

    fun folders(context: Context): JSONArray = requestArray(context, "GET", "/api/folders")

    fun threads(context: Context, folder: String = "inbox", query: String = "", mailboxId: String = ""): JSONObject {
        val f = URLEncoder.encode(folder.lowercase(), "UTF-8")
        val q = URLEncoder.encode(query, "UTF-8")
        val mailbox = if (mailboxId.isBlank()) "" else "&mailboxId=" + URLEncoder.encode(mailboxId, "UTF-8")
        val result = requestObject(context, "GET", "/api/threads?folder=$f&q=$q$mailbox&limit=100")
        if (query.isBlank()) writeCache(context, "threads_${folder.lowercase()}_${mailboxId}", result.toString())
        return result
    }

    fun thread(context: Context, id: String, mailboxId: String = ""): JSONObject {
        val mailbox = if (mailboxId.isBlank()) "" else "?mailboxId=" + URLEncoder.encode(mailboxId, "UTF-8")
        val result = requestObject(context, "GET", "/api/threads/${URLEncoder.encode(id, "UTF-8")}$mailbox")
        writeCache(context, "thread_detail_${mailboxId}_${id}", result.toString())
        return result
    }

    fun contacts(context: Context, query: String): JSONArray {
        val q = URLEncoder.encode(query, "UTF-8")
        return requestArray(context, "GET", "/api/contacts?q=$q")
    }

    fun updateThread(
        context: Context,
        id: String,
        isRead: Boolean? = null,
        isStarred: Boolean? = null,
        isImportant: Boolean? = null,
        isArchived: Boolean? = null,
        isTrashed: Boolean? = null,
        folderKey: String? = null
    ): JSONObject {
        val payload = JSONObject()
        isRead?.let { payload.put("isRead", it) }
        isStarred?.let { payload.put("isStarred", it) }
        isImportant?.let { payload.put("isImportant", it) }
        isArchived?.let { payload.put("isArchived", it) }
        isTrashed?.let { payload.put("isTrashed", it) }
        folderKey?.let { payload.put("folderKey", it) }
        val result = requestObject(context, "PATCH", "/api/threads/${URLEncoder.encode(id, "UTF-8")}", payload)
        invalidateCachePrefix(context, "threads_")
        invalidateCachePrefix(context, "thread_detail_")
        return result
    }

    fun saveContact(context: Context, name: String, email: String): JSONObject =
        requestObject(context, "POST", "/api/contacts", JSONObject().put("name", name).put("email", email))

    fun sync(context: Context, since: String): JSONObject {
        val encoded = URLEncoder.encode(since, "UTF-8")
        return requestObject(context, "GET", "/api/sync?since=$encoded")
    }

    fun registerDeviceToken(context: Context, value: String) {
        requestObject(context, "POST", "/api/device-tokens", JSONObject().put("token", value).put("platform", "android"))
        accountPreferences(context, "hpsa_mail_push")?.edit()
            ?.putBoolean("registered", true)
            ?.putString("token", value)
            ?.apply()
    }

    fun unregisterDeviceToken(context: Context) {
        val preferences = accountPreferences(context, "hpsa_mail_push")
        val registeredToken = preferences?.getString("token", null)
        if (!registeredToken.isNullOrBlank()) {
            requestObject(context, "DELETE", "/api/device-tokens", JSONObject().put("token", registeredToken))
        }
        preferences?.edit()?.clear()?.apply()
    }
    fun drafts(context: Context, mailboxId: String = ""): JSONArray {
        val query = if (mailboxId.isBlank()) "" else "?mailboxId=" + URLEncoder.encode(mailboxId, "UTF-8")
        val result = requestArray(context, "GET", "/api/drafts$query")
        writeCache(context, "drafts_${mailboxId}", result.toString())
        return result
    }

    fun saveDraft(
        context: Context, mailboxId: String, id: String? = null, threadId: String? = null,
        to: List<String> = emptyList(), cc: List<String> = emptyList(), bcc: List<String> = emptyList(),
        subject: String = "", bodyText: String = "", bodyHtml: String = "", attachments: List<String> = emptyList()
    ): JSONObject {
        val payload = JSONObject()
            .put("mailboxId", mailboxId).put("to", JSONArray(to)).put("cc", JSONArray(cc))
            .put("bcc", JSONArray(bcc)).put("subject", subject).put("bodyText", bodyText)
            .put("bodyHtml", bodyHtml).put("attachments", JSONArray(attachments))
        if (!id.isNullOrBlank()) payload.put("id", id)
        if (!threadId.isNullOrBlank()) payload.put("threadId", threadId)
        val result = requestObject(context, "POST", "/api/drafts", payload)
        invalidateCachePrefix(context, "drafts_")
        return result
    }

    fun deleteDraft(context: Context, id: String): JSONObject {
        val result = requestObject(context, "DELETE", "/api/drafts/${URLEncoder.encode(id, "UTF-8")}")
        invalidateCachePrefix(context, "drafts_")
        return result
    }

    fun uploadAttachment(context: Context, uri: android.net.Uri): JSONObject {
        val resolver = context.contentResolver
        val fileName = resolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null } ?: "attachment"
        val contentType = resolver.getType(uri) ?: "application/octet-stream"
        val safeFileName = fileName.replace(Regex("[\\r\\n\\\\\"]"), "_")
        val safeContentType = contentType.replace(Regex("[\\r\\n]"), "").ifBlank { "application/octet-stream" }
        val boundary = "HPSAMail-${java.util.UUID.randomUUID()}"
        val connection = (URL(API_BASE_URL + "/api/attachments").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 20000
            readTimeout = 60000
            doOutput = true
            setChunkedStreamingMode(64 * 1024)
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            token(context)?.let { setRequestProperty("Authorization", "Bearer $it") }
        }
        try {
            connection.outputStream.use { output ->
                output.write("--$boundary\r\n".toByteArray())
                output.write("Content-Disposition: form-data; name=\"file\"; filename=\"$safeFileName\"\r\n".toByteArray())
                output.write("Content-Type: $safeContentType\r\n\r\n".toByteArray())
                resolver.openInputStream(uri)?.use { input -> input.copyTo(output) }
                    ?: throw IllegalStateException("Unable to read selected attachment")
                output.write("\r\n--$boundary--\r\n".toByteArray())
            }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (code !in 200..299) {
                val error = runCatching { JSONObject(response).optString("error") }.getOrNull().orEmpty()
                throw IllegalStateException(error.ifBlank { "Attachment upload failed ($code)" })
            }
            return JSONObject(response)
        } finally {
            connection.disconnect()
        }
    }

    fun downloadAttachment(context: Context, id: String, destination: java.io.OutputStream) {
        val connection = (URL(API_BASE_URL + "/api/attachments/" + URLEncoder.encode(id, "UTF-8")).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 15000
            readTimeout = 60000
            token(context)?.let { setRequestProperty("Authorization", "Bearer $it") }
        }
        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                val response = connection.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                val message = runCatching { JSONObject(response).optString("error") }.getOrNull().orEmpty()
                throw MailApiException(code, message.ifBlank { "Attachment download failed ($code)" })
            }
            connection.inputStream.use { input -> input.copyTo(destination) }
        } finally {
            connection.disconnect()
        }
    }

    fun send(
        context: Context,
        mailboxId: String,
        recipients: List<String>,
        subject: String,
        bodyText: String,
        threadId: String? = null,
        cc: List<String> = emptyList(),
        bcc: List<String> = emptyList(),
        bodyHtml: String? = null,
        attachmentIds: List<String> = emptyList(),
        draftId: String? = null
    ): JSONObject {
        val payload = JSONObject()
            .put("mailboxId", mailboxId)
            .put("to", JSONArray(recipients))
            .put("cc", JSONArray(cc))
            .put("bcc", JSONArray(bcc))
            .put("subject", subject)
            .put("bodyText", bodyText)
        if (!bodyHtml.isNullOrBlank()) payload.put("bodyHtml", bodyHtml)
        if (!threadId.isNullOrBlank()) payload.put("threadId", threadId)
        if (attachmentIds.isNotEmpty()) payload.put("attachmentIds", JSONArray(attachmentIds))
        if (!draftId.isNullOrBlank()) payload.put("draftId", draftId)
        val result = requestObject(context, "POST", "/api/send", payload)
        invalidateCachePrefix(context, "drafts_")
        invalidateCachePrefix(context, "threads_")
        invalidateCachePrefix(context, "thread_detail_")
        return result
    }

    fun signature(context: Context, mailboxId: String): String? {
        return try {
            val result = requestObject(context, "GET", "/api/signature?mailboxId=$mailboxId")
            result.optString("html").takeIf { it.isNotBlank() }
        } catch (e: Exception) {
            null
        }
    }
}
