package za.co.hyperproduction.hpsamail

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

private const val API_BASE_URL = "https://hpsa-mail-api.hyperproductionsa.workers.dev"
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

    private fun request(context: Context, method: String, path: String, payload: JSONObject? = null): JSONObject {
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
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            val result = if (text.isBlank()) JSONObject() else JSONObject(text)
            if (code !in 200..299) throw IllegalStateException(result.optString("error", "Request failed ($code)"))
            return result
        } finally {
            connection.disconnect()
        }
    }

    fun authenticate(context: Context, email: String, password: String, register: Boolean, displayName: String = ""): String {
        val body = JSONObject().put("email", email.trim()).put("password", password)
        if (register) body.put("displayName", displayName.ifBlank { email.substringBefore("@") })
        val result = request(context, "POST", if (register) "/api/auth/register" else "/api/auth/login", body)
        val value = result.optString("token")
        if (value.isBlank()) throw IllegalStateException("The server did not return a session token")
        saveSession(context, value)
        return value
    }

    fun mailboxes(context: Context): List<ApiMailbox> {
        val result = request(context, "GET", "/api/mailboxes")
        return buildList {
            for (i in 0 until result.length()) {
                val row = result.optJSONObject(i) ?: continue
                add(ApiMailbox(row.optString("id"), row.optString("email"), row.optString("name"), row.optInt("is_primary") == 1))
            }
        }
    }

    fun threads(context: Context, folder: String = "inbox", query: String = ""): JSONArray {
        val encodedFolder = java.net.URLEncoder.encode(folder.lowercase(), "UTF-8")
        val encodedQuery = java.net.URLEncoder.encode(query, "UTF-8")
        return request(context, "GET", "/api/threads?folder=$encodedFolder&q=$encodedQuery").optJSONArray("threads") ?: JSONArray()
    }

    fun thread(context: Context, id: String): JSONObject =
        request(context, "GET", "/api/threads/${java.net.URLEncoder.encode(id, "UTF-8")}")

    fun contacts(context: Context, query: String): JSONArray {
        val q = java.net.URLEncoder.encode(query, "UTF-8")
        return request(context, "GET", "/api/contacts?q=$q").let { result ->
            if (result.has("contacts")) result.optJSONArray("contacts") ?: JSONArray() else JSONArray().apply {
                // The contacts endpoint currently returns an array; this fallback is kept for API envelope compatibility.
            }
        }
    }

    fun send(context: Context, mailboxId: String, recipients: List<String>, subject: String, bodyText: String, threadId: String? = null): JSONObject {
        val payload = JSONObject()
            .put("mailboxId", mailboxId)
            .put("to", JSONArray(recipients))
            .put("subject", subject)
            .put("bodyText", bodyText)
        if (!threadId.isNullOrBlank()) payload.put("threadId", threadId)
        return request(context, "POST", "/api/send", payload)
    }
}
