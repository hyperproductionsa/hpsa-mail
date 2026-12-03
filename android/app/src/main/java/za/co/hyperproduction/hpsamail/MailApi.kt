package za.co.hyperproduction.hpsamail

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

private const val API_BASE_URL = "https://hpsa-mail.hyperproductionsa.workers.dev"
private const val PREFS = "hpsa_mail_session"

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
                throw IllegalStateException(error.ifBlank { "Request failed ($code)" })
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

    fun authSetupAvailable(context: Context): Boolean =
        requestObject(context, "GET", "/api/auth/status").optBoolean("initialized").not()

    fun me(context: Context): JSONObject = requestObject(context, "GET", "/api/me")

    fun mailboxes(context: Context): List<ApiMailbox> {
        val rows = requestArray(context, "GET", "/api/mailboxes")
        return buildList {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                add(ApiMailbox(row.optString("id"), row.optString("email"), row.optString("name"), row.optInt("is_primary") == 1))
            }
        }
    }

    fun folders(context: Context): JSONArray = requestArray(context, "GET", "/api/folders")

    fun threads(context: Context, folder: String = "inbox", query: String = ""): JSONObject {
        val f = URLEncoder.encode(folder.lowercase(), "UTF-8")
        val q = URLEncoder.encode(query, "UTF-8")
        return requestObject(context, "GET", "/api/threads?folder=$f&q=$q")
    }

    fun thread(context: Context, id: String): JSONObject =
        requestObject(context, "GET", "/api/threads/${URLEncoder.encode(id, "UTF-8")}")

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
        isTrashed: Boolean? = null
    ): JSONObject {
        val payload = JSONObject()
        isRead?.let { payload.put("isRead", it) }
        isStarred?.let { payload.put("isStarred", it) }
        isImportant?.let { payload.put("isImportant", it) }
        isArchived?.let { payload.put("isArchived", it) }
        isTrashed?.let { payload.put("isTrashed", it) }
        return requestObject(context, "PATCH", "/api/threads/${URLEncoder.encode(id, "UTF-8")}", payload)
    }

    fun saveContact(context: Context, name: String, email: String): JSONObject =
        requestObject(context, "POST", "/api/contacts", JSONObject().put("name", name).put("email", email))

    fun send(
        context: Context,
        mailboxId: String,
        recipients: List<String>,
        subject: String,
        bodyText: String,
        threadId: String? = null,
        cc: List<String> = emptyList(),
        bcc: List<String> = emptyList(),
        bodyHtml: String? = null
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
        return requestObject(context, "POST", "/api/send", payload)
    }
}
