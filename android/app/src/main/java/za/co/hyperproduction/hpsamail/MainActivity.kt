package za.co.hyperproduction.hpsamail

import android.os.Bundle
import android.content.Intent
import android.app.Activity
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import org.json.JSONObject
import org.json.JSONArray
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Report
import androidx.compose.material.icons.filled.FormatBold
import androidx.compose.material.icons.filled.FormatItalic
import androidx.compose.material.icons.filled.FormatUnderlined
import androidx.compose.material.icons.filled.FormatStrikethrough
import androidx.compose.material.icons.filled.FormatListBulleted
import androidx.compose.material.icons.filled.Link
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Archive
import androidx.compose.material.icons.filled.Unarchive
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.LabelImportant
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material.icons.filled.MarkEmailUnread
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.SideEffect
import androidx.core.view.WindowCompat
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.stringResource
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val HpsaYellow = Color(0xFFE5DE69)
private val HpsaYellowLightMode = Color(0xFF756D18)

@Composable
private fun ReplyActionIcon(all: Boolean, modifier: Modifier = Modifier, mirrored: Boolean = false) {
    val iconColor = androidx.compose.material3.LocalContentColor.current
    Canvas(modifier.size(24.dp)) {
        val sx = size.width / 24f
        val sy = size.height / 24f
        val strokeWidth = 1.dp.toPx()
        val firstArrow = Path().apply {
            if (all) { moveTo(12f, 17f); lineTo(7f, 12f); lineTo(12f, 7f) }
            else { moveTo(10f, 17f); lineTo(5f, 12f); lineTo(10f, 7f) }
        }
        val returnPath = Path().apply {
            if (all) {
                moveTo(22f, 18f); lineTo(22f, 16f)
                cubicTo(22f, 13.79f, 20.21f, 12f, 18f, 12f); lineTo(7f, 12f)
            } else {
                moveTo(20f, 18f); lineTo(20f, 16f)
                cubicTo(20f, 13.79f, 18.21f, 12f, 16f, 12f); lineTo(5f, 12f)
            }
        }
        val secondArrow = if (all) Path().apply {
            moveTo(7f, 17f); lineTo(2f, 12f); lineTo(7f, 7f)
        } else null
        drawContext.transform.scale(sx, sy, pivot = androidx.compose.ui.geometry.Offset.Zero)
        if (mirrored) drawContext.transform.scale(-1f, 1f, pivot = androidx.compose.ui.geometry.Offset(12f, 12f))
        val style = Stroke(strokeWidth, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawPath(firstArrow, iconColor, style = style)
        drawPath(returnPath, iconColor, style = style)
        if (secondArrow != null) drawPath(secondArrow, iconColor, style = style)
        if (mirrored) drawContext.transform.scale(-1f, 1f, pivot = androidx.compose.ui.geometry.Offset(12f, 12f))
        drawContext.transform.scale(1f / sx, 1f / sy, pivot = androidx.compose.ui.geometry.Offset.Zero)
    }
}

private data class MailAttachment(val id: String, val name: String, val contentType: String, val size: Long)

private data class MailMessage(
    val sender: String,
    val email: String,
    val recipient: String,
    val time: String,
    val snippet: String,
    val body: String,
    val avatar: Color,
    val quoted: QuoteNode? = null,
    val rfcMessageId: String? = null,
    val attachments: List<MailAttachment> = emptyList(),
    val toRecipients: List<String> = emptyList(),
    val ccRecipients: List<String> = emptyList(),
    val bodyHtml: String? = null,
    val replyToRecipients: List<String> = emptyList(),
    val bodyIncludesQuote: Boolean = false,
    val attributionDate: String = time
)

private data class QuoteNode(
    val message: MailMessage,
    val previous: QuoteNode? = null
)

private data class MailThread(
    val subject: String,
    val sender: String,
    val time: String,
    val snippet: String,
    val avatar: Color,
    val unread: Boolean = false,
    val starred: Boolean = false,
    val important: Boolean = false,
    val messages: List<MailMessage>,
    val id: String? = null,
    val archived: Boolean = false,
    val mailboxId: String? = null,
    val senderEmail: String? = null
)

private val designOriginal = MailMessage(
    "Sarah Jenkins", "sarah@example.com", "you", "Yesterday, 4:18 PM",
    "Quick heads up — I'm wrapping up the mobile screens tonight.",
    "Hey,\n\nQuick heads up — I'm wrapping up the mobile screens tonight and will send the final layout links in the morning.\n\nBest,\nSarah",
    Color(0xFF0F9D58)
)

private val designReply = MailMessage(
    "Me", "you@yourdomain.com", "Sarah Jenkins", "Yesterday, 5:02 PM",
    "Sounds good, keep the top bar minimal and drop any extra tabs.",
    "Sounds good, keep the top bar minimal and drop any extra tabs.\n\nSend them over whenever you're ready.",
    Color(0xFF1A73E8),
    QuoteNode(designOriginal)
)

private val designLatest = MailMessage(
    "Sarah Jenkins", "sarah@example.com", "you", "10:12 AM",
    "Hey! Attached are the updated screens with the stripped-down layout.",
    "Hey!\n\nAttached are the updated screens with the stripped-down layout. Let me know if the spacing on the thread view feels right on mobile or if you want tighter padding around the reply box.\n\nCheers,\nSarah",
    Color(0xFF0F9D58),
    QuoteNode(designReply, QuoteNode(designOriginal))
)

private val initialThreads = listOf(
    MailThread(
        "Your Google Play Order Receipt", "Google Play", "11:45 AM",
        "Thank you for your purchase on Google Play...", Color(0xFF1A73E8), true,
        messages = listOf(
            MailMessage("Google Play", "googleplay@example.com", "you", "11:45 AM",
                "Thank you for your purchase on Google Play...",
                "Thank you for your purchase on Google Play. Your receipt is ready.", Color(0xFF1A73E8))
        )
    ),
    MailThread(
        "Design mockups for the new app", "Sarah Jenkins", "10:12 AM",
        "Hey! Attached are the updated Figma screens...", Color(0xFF0F9D58), true,
        messages = listOf(designOriginal, designReply, designLatest)
    ),
    MailThread(
        "New arrival: Season 4 is now streaming", "Netflix", "Yesterday",
        "Watch the latest episodes now on any device...", Color(0xFFE53935),
        messages = listOf(
            MailMessage("Netflix", "updates@netflix.example", "you", "Yesterday",
                "Watch the latest episodes now on any device...",
                "A new season is now available to stream.", Color(0xFFE53935))
        )
    ),
    MailThread(
        "[PR #42] Fix responsive layout on mobile", "GitHub", "Nov 28",
        "Merged pull request #42 into main branch...", Color(0xFFF4B400),
        messages = listOf(
            MailMessage("GitHub", "noreply@github.com", "you", "Nov 28",
                "Merged pull request #42 into main branch...",
                "The pull request was merged into the main branch.", Color(0xFFF4B400))
        )
    )
)

private data class RecipientContact(val name: String, val email: String)

private enum class MailScreen { Inbox, Thread, Compose }
private enum class ComposeMode { New, Reply, ReplyAll, Forward }

private fun mailThreadFromSummary(row: JSONObject): MailThread {
    val sender = row.optString("participants").split(",").firstOrNull()?.trim().orEmpty().ifBlank { "Unknown sender" }
    val subject = row.optString("subject").ifBlank { "(no subject)" }
    val snippet = row.optString("snippet")
    val time = formatMailDate(jsonText(row, "last_message_at"))
    val preview = MailMessage(sender, "", "you", time, snippet, snippet, Color(0xFF756D18))
    return MailThread(subject, sender, time, snippet, Color(0xFF756D18),
        unread = row.optInt("is_read") == 0,
        starred = row.optInt("is_starred") == 1,
        important = row.optInt("is_important") == 1,
        messages = listOf(preview), id = row.optString("id"),
        archived = row.optInt("is_archived") == 1,
        mailboxId = row.optString("mailbox_id").ifBlank { null },
        senderEmail = row.optString("sender_email").ifBlank { null })
}

private fun jsonArrayStrings(value: String): List<String> {
    val array = runCatching { JSONArray(value) }.getOrDefault(JSONArray())
    return buildList { for (i in 0 until array.length()) array.optString(i).takeIf { it.isNotBlank() }?.let { add(it) } }
}

private fun replyToAddresses(headers: JSONObject, normalizedJson: String): List<String> {
    val emailPattern = Regex("[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+", RegexOption.IGNORE_CASE)
    val candidates = mutableListOf<String>()
    candidates += jsonArrayStrings(normalizedJson)
    val key = headers.keys().asSequence().firstOrNull { it.equals("replyTo", true) || it.equals("reply-to", true) }
    if (key != null) {
        when (val value = headers.opt(key)) {
            is JSONArray -> for (index in 0 until value.length()) {
                val entry = value.opt(index)
                when (entry) {
                    is JSONObject -> candidates += entry.optString("address")
                    is String -> candidates += emailPattern.findAll(entry).map { it.value }.toList()
                }
            }
            is String -> candidates += emailPattern.findAll(value).map { it.value }.toList()
        }
    }
    return candidates.flatMap { value -> emailPattern.findAll(value).map { it.value }.toList() }
        .distinctBy { it.lowercase() }
}
private fun draftAttachmentPairs(draft: JSONObject?): List<Pair<String, String>> {
    if (draft == null) return emptyList()
    val ids = jsonArrayStrings(draft.optString("attachment_ids_json", "[]"))
    val rows = runCatching { JSONArray(draft.optString("attachments_json", "[]")) }.getOrDefault(JSONArray())
    val names = buildMap {
        for (index in 0 until rows.length()) {
            val item = rows.optJSONObject(index) ?: continue
            val id = item.optString("id")
            if (id.isNotBlank()) put(id, item.optString("name").ifBlank { id })
        }
    }
    return ids.map { id -> id to (names[id] ?: id) }
}

private fun composeBodyHtml(body: String, bold: Boolean, italic: Boolean, underline: Boolean, strike: Boolean, bulleted: Boolean): String {
    var content = if (bulleted) {
        body.lineSequence().joinToString("") { "<li>${escapeMailHtml(it)}</li>" }.let { "<ul>$it</ul>" }
    } else escapeMailHtml(body).replace("\n", "<br>")
    if (strike) content = "<s>$content</s>"
    if (underline) content = "<u>$content</u>"
    if (italic) content = "<em>$content</em>"
    if (bold) content = "<strong>$content</strong>"
    return "<div>$content</div>"
}

private fun mailThreadFromDraft(row: JSONObject): MailThread {
    val subject = row.optString("subject").ifBlank { "(no subject)" }
    val snippet = row.optString("body_text").replace("\\s+".toRegex(), " ").take(180).ifBlank { "Draft" }
    val time = formatMailDate(jsonText(row, "updated_at"))
    val preview = MailMessage("Draft", "", "you", time, snippet, snippet, Color(0xFF756D18))
    return MailThread(subject, "Draft", time, snippet, Color(0xFF756D18),
        unread = false, starred = false, important = false,
        messages = listOf(preview), id = "draft:" + row.optString("id"),
        mailboxId = row.optString("mailbox_id").ifBlank { null })
}
private fun quoteAsPlainText(node: QuoteNode, mode: ComposeMode = ComposeMode.Reply, subject: String = ""): String {
    val sender = node.message.sender.takeIf { it.isNotBlank() && !it.equals(node.message.email, ignoreCase = true) }.orEmpty()
    val address = node.message.email.takeIf { it.isNotBlank() }?.let { "${if (sender.isNotBlank()) ", " else ""}<$it>" }.orEmpty()
    val name = listOf(sender, address).filter { it.isNotBlank() }.joinToString("")
    return if (mode == ComposeMode.Forward) {
        "---------- Forwarded message ---------\nFrom: $sender <${node.message.email}>\nDate: ${node.message.attributionDate}\nSubject: $subject\n\n${node.message.body.trim()}"
    } else {
        val body = node.message.body.trim().lineSequence().joinToString("\n") { "> $it" }
        "On ${node.message.attributionDate} $name wrote:\n$body"
    }
}

private fun escapeMailHtml(value: String): String = value
    .replace("&", "&amp;")
    .replace("<", "&lt;")
    .replace(">", "&gt;")
    .replace("\"", "&quot;")
    .replace("'", "&#39;")

private fun plainTextAsLinkedHtml(value: String): String {
    val pattern = Regex("(?i)https?://[^\\s<>]+|www\\.[^\\s<>]+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}")
    val result = StringBuilder()
    var cursor = 0
    for (match in pattern.findAll(value)) {
        val raw = match.value
        val trailing = raw.takeLastWhile { it in ".,!?:;)" }
        val linkText = raw.dropLast(trailing.length)
        if (linkText.isBlank()) continue
        result.append(escapeMailHtml(value.substring(cursor, match.range.first)).replace("\n", "<br>"))
        val href = when {
            linkText.startsWith("www.", true) -> "https://$linkText"
            linkText.contains("@") && !linkText.startsWith("http", true) -> "mailto:$linkText"
            else -> linkText
        }
        result.append("<a href=\"").append(escapeMailHtml(href)).append("\">")
            .append(escapeMailHtml(linkText)).append("</a>").append(escapeMailHtml(trailing))
        cursor = match.range.last + 1
    }
    result.append(escapeMailHtml(value.substring(cursor)).replace("\n", "<br>"))
    return result.toString()
}

private fun sanitizeEmailFragment(source: String): String {
    var html = source
        .replace(Regex("(?s)<!--.*?-->"), "")
        .replace(Regex("(?is)<(script|iframe|object|embed|form)\\b[^>]*>.*?</\\1\\s*>"), "")
        .replace(Regex("(?is)<base\\b[^>]*>|<link\\b[^>]*>|<meta\\b(?=[^>]*http-equiv\\s*=)[^>]*>"), "")
        .replace(Regex("(?is)\\s+on[a-z]+\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)"), "")
    html = Regex("(?is)\\s+(href|src)\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))").replace(html) { match ->
        val name = match.groupValues[1]
        val value = match.groupValues[3].ifBlank { match.groupValues[4].ifBlank { match.groupValues[5] } }.trim()
        val normalized = when {
            value.startsWith("//") -> "https:$value"
            name.equals("href", true) && (value.startsWith("www.", true) || Regex("(?i)^[\\w.-]+\\.[a-z]{2,}(?::\\d+)?(?:/|$)").containsMatchIn(value)) -> "https://$value"
            else -> value
        }
        val allowed = if (name.equals("href", true)) {
            Regex("(?i)^(https?:|mailto:|tel:|cid:|#)").containsMatchIn(normalized)
        } else Regex("(?i)^(https?:|data:image/|cid:)").containsMatchIn(normalized)
        if (!allowed) ""
        else if (normalized == value) match.value
        else " ${name}=\"${escapeMailHtml(normalized)}\""
    }
    html = Regex("(?is)srcset\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)").replace(html, "")
    html = Regex("(?is)\\s+target\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)").replace(html, "")
    html = Regex("(?is)<style\\b[^>]*>.*?</style\\s*>").replace(html) { style ->
        style.value.replace(Regex("(?is)@import[^;]+;?|expression\\s*\\([^)]*\\)|javascript\\s*:|-moz-binding|behavior\\s*:"), "")
    }
    val headStyles = Regex("(?is)<head\\b[^>]*>(.*?)</head\\s*>").find(html)?.groupValues?.get(1)
        ?.let { Regex("(?is)<style\\b[^>]*>.*?</style\\s*>").findAll(it).joinToString("") { style ->
            style.value.replace(Regex("(?is)@import[^;]+;?|expression\\s*\\([^)]*\\)|javascript\\s*:|-moz-binding|behavior\\s*:"), "")
        } }.orEmpty()
    val body = Regex("(?is)<body\\b[^>]*>(.*?)</body\\s*>").find(html)?.groupValues?.get(1)
        ?: html.replace(Regex("(?is)<!doctype[^>]*>|</?(html|head|body)\\b[^>]*>"), "")
    return headStyles + body
}

private fun emailViewerEnhancementScript(dark: Boolean, compose: Boolean, quoteControls: Boolean): String {
    val darkMode = dark
    return """
        (function() {
          // Port of the webmail dark-mode colour transform: remap every
          // element's background/text/border through an HSL lightness curve
          // so emails with explicit light surfaces still go dark.
          var emailOriginalStyles = new WeakMap();
          function emailParseRgba(value) {
            var match = String(value || '').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/ ]\s*([\d.]+)%?)?\s*\)/i);
            if (!match) return null;
            var raw = String(value);
            var alpha = match[4] === undefined ? 1 : Number(match[4]) / (raw.indexOf('%') >= 0 ? 100 : 1);
            return {
              r: Math.max(0, Math.min(255, Number(match[1]))),
              g: Math.max(0, Math.min(255, Number(match[2]))),
              b: Math.max(0, Math.min(255, Number(match[3]))),
              a: Math.max(0, Math.min(1, alpha))
            };
          }
          function emailRgbToHsl(rgb) {
            var r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
            var max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
            var h = 0, s = 0, l = (max + min) / 2;
            if (delta) {
              s = delta / (1 - Math.abs(2 * l - 1));
              if (max === r) h = ((g - b) / delta) % 6;
              else if (max === g) h = (b - r) / delta + 2;
              else h = (r - g) / delta + 4;
              h *= 60; if (h < 0) h += 360;
            }
            return { h: h, s: s, l: l };
          }
          function emailHslToRgb(hsl) {
            var c = (1 - Math.abs(2 * hsl.l - 1)) * hsl.s;
            var x = c * (1 - Math.abs((hsl.h / 60) % 2 - 1));
            var m = hsl.l - c / 2;
            var rgb;
            if (hsl.h < 60) rgb = [c, x, 0];
            else if (hsl.h < 120) rgb = [x, c, 0];
            else if (hsl.h < 180) rgb = [0, c, x];
            else if (hsl.h < 240) rgb = [0, x, c];
            else if (hsl.h < 300) rgb = [x, 0, c];
            else rgb = [c, 0, x];
            return rgb.map(function(v) { return Math.round((v + m) * 255); });
          }
          function emailDarkColor(value, kind) {
            var rgba = emailParseRgba(value);
            if (!rgba || rgba.a === 0) return null;
            var hsl = emailRgbToHsl(rgba);
            var lightness = hsl.l;
            if (kind === 'background') {
              if (lightness > 0.55) lightness = 0.11 + (1 - lightness) * 0.22;
              else if (lightness > 0.28) lightness = 0.13 + (lightness - 0.28) * 0.18;
            } else if (kind === 'text') {
              if (lightness < 0.55) lightness = 0.88 - lightness * 0.12;
            } else {
              if (lightness > 0.55) lightness = 0.34;
              else if (lightness > 0.22) lightness = 0.30;
              else if (lightness < 0.20) lightness = 0.74;
            }
            var rgb = emailHslToRgb({ h: hsl.h, s: hsl.s, l: Math.max(0, Math.min(1, lightness)) });
            return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + rgba.a + ')';
          }
          function emailDarkGradient(value) {
            return String(value || '').replace(/rgba?\(\s*[\d.]+[,\s]+[\d.]+[,\s]+[\d.]+(?:\s*[,/]\s*[\d.]+%?)?\s*\)/gi, function(colour) {
              return emailDarkColor(colour, 'background') || colour;
            });
          }
          function setEmailDarkMode(rootEl, enabled) {
            if (!rootEl) return;
            var view = rootEl.ownerDocument.defaultView;
            rootEl.dataset.theme = enabled ? 'dark' : 'light';
            var elements = [rootEl].concat(Array.prototype.slice.call(rootEl.querySelectorAll('*')));
            elements.forEach(function(element) {
              if (element.matches('img,svg,video,audio,canvas,iframe,picture,source')) return;
              if (!enabled) {
                if (!emailOriginalStyles.has(element)) return;
                var original = emailOriginalStyles.get(element);
                if (original === null) element.removeAttribute('style');
                else element.setAttribute('style', original);
                emailOriginalStyles.delete(element);
                return;
              }
              if (emailOriginalStyles.has(element)) return;
              emailOriginalStyles.set(element, element.hasAttribute('style') ? element.getAttribute('style') : null);
              var computed = view.getComputedStyle(element);
              var background = emailDarkColor(computed.backgroundColor, 'background');
              if (background) element.style.setProperty('background-color', background, 'important');
              if (computed.backgroundImage && computed.backgroundImage !== 'none' && /gradient\(/i.test(computed.backgroundImage)) {
                var gradient = emailDarkGradient(computed.backgroundImage);
                if (gradient !== computed.backgroundImage) {
                  element.style.setProperty('background-image', gradient, 'important');
                }
              }
              var color = emailDarkColor(computed.color, 'text');
              if (color) element.style.setProperty('color', color, 'important');
              ['top', 'right', 'bottom', 'left'].forEach(function(side) {
                if (computed.getPropertyValue('border-' + side + '-style') === 'none') return;
                var border = emailDarkColor(computed.getPropertyValue('border-' + side + '-color'), 'border');
                if (border) element.style.setProperty('border-' + side + '-color', border, 'important');
              });
            });
          }
          function emailRgbToHsl(rgb) {
            var r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
            var max = Math.max(r, g, b), min = Math.min(r, g, b);
            var h = 0, s = 0, l = (max + min) / 2;
            var d = max - min;
            if (d) {
              s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
              if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
              else if (max === g) h = ((b - r) / d + 2) * 60;
              else h = ((r - g) / d + 4) * 60;
            }
            return { h: h, s: s, l: l };
          }
          // Strict greyscale only: every visible pixel must be neutral.
          // Single-hue brand icons (blue Facebook etc.) must stay coloured.
          function emailGreyPaletteEligible(colours) {
            if (!colours.length) return false;
            for (var i = 0; i < colours.length; i++) {
              var c = colours[i];
              var chroma = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
              if (chroma > 24) return false;
            }
            return true;
          }
          function inspectEmailLogoImages(rootEl) {
            Array.prototype.forEach.call(rootEl.querySelectorAll('img'), function(image) {
              var source = (image.getAttribute('src') || image.getAttribute('data-src') || image.currentSrc || '').toLowerCase();
              if (!(/\.png(?:[?#]|$)/.test(source) || source.indexOf('data:image/png') === 0 ||
                    /\.svg(?:[?#]|$)/.test(source) || source.indexOf('data:image/svg') === 0)) return;
              if (image.classList.contains('email-dark-logo')) return;
              var inspect = function(viaProxy) {
                var source = image.currentSrc || image.src || '';
                var isSvg = /\.svg(?:[?#]|$)/.test(source) || source.indexOf('data:image/svg') === 0;
                // SVGs without intrinsic dimensions report naturalWidth 0; the
                // rendered-size gate still applies so don't require natural size.
                if ((!image.naturalWidth || !image.naturalHeight) && !isSvg) return;
                var height = image.clientHeight || image.getBoundingClientRect().height || image.height || image.naturalHeight || 0;
                if (!(height > 0 && height <= 60)) return;
                // Analyse through a CORS-enabled probe so Gmail-proxied images
                // (which send Access-Control-Allow-Origin) stay inspectable.
                try {
                  var probe = new Image();
                  probe.crossOrigin = 'anonymous';
                  probe.onload = function() {
                    try {
                      var canvas = document.createElement('canvas');
                      var naturalWidth = probe.naturalWidth || 300;
                      var naturalHeight = probe.naturalHeight || 150;
                      var scale = Math.min(1, 96 / naturalWidth, 96 / naturalHeight);
                      canvas.width = Math.max(1, Math.round(naturalWidth * scale));
                      canvas.height = Math.max(1, Math.round(naturalHeight * scale));
                      var context = canvas.getContext('2d', { willReadFrequently: true });
                      if (!context) return;
                      context.drawImage(probe, 0, 0, canvas.width, canvas.height);
                      var pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                      var paletteColours = [];
                      for (var p = 0; p < pixels.length; p += 4) {
                        if (pixels[p + 3] < 24) continue;
                        paletteColours.push({ r: pixels[p], g: pixels[p + 1], b: pixels[p + 2] });
                      }
                      if (emailGreyPaletteEligible(paletteColours)) image.classList.add('email-dark-logo');
                    } catch (_) {
                      // Cross-origin images that cannot be inspected are left unchanged.
                    }
                  };
                  probe.onerror = function() {
                    // Hosts without CORS headers fail the direct probe; retry once
                    // through the worker's image proxy, which re-serves the bytes
                    // with Access-Control-Allow-Origin: *.
                    if (viaProxy || source.indexOf('data:') === 0) return;
                    inspect(true);
                  };
                  probe.src = viaProxy
                    ? 'https://hpsa-mail.hyperproductionsa.workers.dev/api/img-proxy?u=' + encodeURIComponent(source)
                    : source;
                } catch (_) {
                  // Unreadable images remain unchanged.
                }
              };
              if (image.complete) inspect(false);
              else image.addEventListener('load', function() { inspect(false); }, { once: true });
            });
          }
          function applyGmailDarkMode(rootEl) {
            setEmailDarkMode(rootEl, true);
            inspectEmailLogoImages(rootEl);
          }
          function attachGmailQuoteToggles(rootEl, compose, dark) {
            // Match webmail's DOM-based quote detection. Regex-wrapping blockquotes
            // breaks on nested markup and can leave the full history exposed.
            var doc = rootEl.ownerDocument;
            var quoteBlocks = Array.prototype.slice.call(rootEl.querySelectorAll('blockquote'));
            function quoteDepth(el) {
              var count = 0, parent = el.parentElement;
              while (parent && parent !== rootEl) {
                if (parent.tagName === 'BLOCKQUOTE') count++;
                parent = parent.parentElement;
              }
              return count;
            }
            quoteBlocks.sort(function(a, b) { return quoteDepth(b) - quoteDepth(a); }).forEach(function(quote) {
              if (!quote.isConnected || (quote.parentElement && quote.parentElement.tagName === 'DETAILS')) return;
              var attribution = quote.previousElementSibling;
              var hideAttribution = attribution && (
                attribution.classList.contains('gmail_attr') ||
                attribution.classList.contains('hpsa-quote-attribution') ||
                /On .{1,240} wrote:/i.test(attribution.textContent || '')
              );
              var details = doc.createElement('details');
              details.setAttribute('data-hpsa-trimmed-quote', 'true');
              var summary = doc.createElement('summary');
              summary.textContent = 'Show quoted text';
              summary.setAttribute('aria-label', 'Show quoted text');
              (hideAttribution ? attribution : quote).replaceWith(details);
              details.appendChild(summary);
              if (hideAttribution) details.appendChild(attribution);
              details.appendChild(quote);
              details.addEventListener('toggle', function() {
                summary.textContent = details.open ? 'Hide quoted text' : 'Show quoted text';
                if (details.open && dark && !compose) inspectEmailLogoImages(details);
              });
            });
            var quoteDetails = Array.prototype.slice.call(rootEl.querySelectorAll('details[data-hpsa-trimmed-quote],details.hpsa-trimmed-quote'));
            function depth(el) {
              var count = 0, parent = el.parentElement;
              while (parent && parent !== rootEl) { if (parent.matches('details[data-hpsa-trimmed-quote],details.hpsa-trimmed-quote')) count++; parent = parent.parentElement; }
              return count;
            }
            quoteDetails.sort(function(a, b) { return depth(b) - depth(a); }).forEach(function(details) {
              if (!details.isConnected) return;
              var contents = Array.prototype.slice.call(details.childNodes).filter(function(child) {
                return !(child.nodeType === 1 && child.tagName === 'SUMMARY');
              });
              var parent = details.parentNode;
              var fragment = document.createDocumentFragment();
              contents.forEach(function(child) { fragment.appendChild(child); });
              parent.replaceChild(fragment, details);
            });
            if ($quoteControls) {
              var quoteSelector = '.gmail_quote_container,.hpsa-quote-container,.gmail_quote,.yahoo_quoted,.protonmail_quote,blockquote';
              var quotes = Array.prototype.filter.call(rootEl.querySelectorAll(quoteSelector), function(quote) {
                return !(quote.parentElement && quote.parentElement.closest(quoteSelector));
              });
              if (quotes.length && !rootEl.dataset.hpsaToggleBound) {
                rootEl.dataset.hpsaToggleBound = 'true';
                var parts = [];
                quotes.forEach(function(quote) {
                  var previous = quote.previousElementSibling;
                  var hasAttribution = previous && (previous.classList.contains('gmail_attr') ||
                    previous.classList.contains('hpsa-quote-attribution') || /On .{1,240} wrote:/i.test(previous.textContent || ''));
                  if (hasAttribution && parts.indexOf(previous) < 0) parts.push(previous);
                  if (parts.indexOf(quote) < 0) parts.push(quote);
                });
                var button = document.createElement('button');
                button.type = 'button';
                button.className = 'hpsa-quote-toggle';
                button.setAttribute('data-compose', String(compose));
                button.setAttribute('aria-expanded', 'false');
                button.setAttribute('aria-label', 'Show quoted text');
                button.textContent = 'Show quoted text';
                parts.forEach(function(part) { part.hidden = true; });
                button.addEventListener('click', function() {
                  var expanded = parts.some(function(part) { return part.hidden; });
                  parts.forEach(function(part) { part.hidden = !expanded; });
                  if (expanded && dark && !compose) parts.forEach(function(part) { inspectEmailLogoImages(part); });
                  button.setAttribute('aria-expanded', String(expanded));
                  button.setAttribute('aria-label', expanded ? 'Hide quoted text' : 'Show quoted text');
                  button.title = expanded ? 'Hide quoted text' : 'Show quoted text';
                  button.textContent = expanded ? 'Hide quoted text' : 'Show quoted text';
                });
                parts[0].parentNode.insertBefore(button, parts[0]);
              }
            }
            var darkModeApplied = false;
            window.hpsaSetEmailDarkMode = function(enabled) {
              var shouldDarken = enabled && !compose;
              if (shouldDarken === darkModeApplied) return;
              rootEl.dataset.theme = shouldDarken ? 'dark' : 'light';
              if (shouldDarken) applyGmailDarkMode(rootEl);
              else {
                setEmailDarkMode(rootEl, false);
                Array.prototype.forEach.call(rootEl.querySelectorAll('img.email-dark-logo'), function(image) { image.classList.remove('email-dark-logo'); });
                Array.prototype.forEach.call(rootEl.querySelectorAll('.hpsa-light-bg-default-text'), function(el) { el.classList.remove('hpsa-light-bg-default-text'); });
                Array.prototype.forEach.call(rootEl.querySelectorAll('.hpsa-no-bg-light-text'), function(el) { el.classList.remove('hpsa-no-bg-light-text'); });
              }
              darkModeApplied = shouldDarken;
            };
            if (dark) window.hpsaSetEmailDarkMode(true);
          }
          // Signature blocks have a fixed 520px design width; zoom them down as
          // a unit so the logo, divider and text shrink proportionally.
          function wrapSignatureBlocks(rootEl) {
            if (!rootEl || !rootEl.querySelectorAll) return;
            Array.prototype.forEach.call(rootEl.querySelectorAll('[data-hpsa-signature="true"]'), function(sig) {
              if (sig.querySelector('[data-hpsa-sig-outer]')) return;
              var content = sig.innerHTML;
              sig.innerHTML = '<div data-hpsa-sig-outer style="width:100%"><div data-hpsa-sig style="width:max-content">' + content + '</div></div>';
            });
          }
          function fitSignatureBlocks(rootEl) {
            if (!rootEl || !rootEl.querySelectorAll) return;
            Array.prototype.forEach.call(rootEl.querySelectorAll('[data-hpsa-sig-outer]'), function(outer) {
              var inner = outer.firstElementChild;
              if (!inner) return;
              inner.style.zoom = '';
              inner.style.transform = 'none';
              var naturalWidth = inner.offsetWidth;
              var naturalHeight = inner.offsetHeight;
              if (!naturalWidth) return;
              var available = outer.clientWidth;
              var scale = available ? Math.min(1, available / naturalWidth) : 1;
              if (scale >= 0.999) {
                outer.style.height = '';
                outer.style.overflow = '';
                return;
              }
              if ('zoom' in document.documentElement.style) {
                inner.style.zoom = String(scale);
              } else {
                inner.style.transform = 'scale(' + scale + ')';
                inner.style.transformOrigin = 'top left';
                outer.style.height = Math.ceil(naturalHeight * scale) + 'px';
                outer.style.overflow = 'hidden';
              }
            });
          }
          var rootEl = document.getElementById('hpsa-email-root') || document.body;
          attachGmailQuoteToggles(rootEl, $compose, $darkMode);
          wrapSignatureBlocks(rootEl);
          fitSignatureBlocks(rootEl);
          if (!window.__hpsaSigFitBound) {
            window.__hpsaSigFitBound = true;
            window.addEventListener('resize', function() {
              var root = document.getElementById('hpsa-email-root') || document.body;
              wrapSignatureBlocks(root);
              fitSignatureBlocks(root);
            });
          }
        })();
    """.trimIndent()
}

private fun nestedQuoteChainAsHtml(node: QuoteNode, depth: Int = 0): String {
    if (depth >= 8) return ""
    val message = node.message
    val body = message.bodyHtml?.let(::sanitizeEmailFragment)
        ?: plainTextAsLinkedHtml(message.body.trim())
    val sender = message.sender.takeIf { it.isNotBlank() } ?: message.email
    val emailLink = message.email.takeIf { it.isNotBlank() }?.let {
        " &lt;<a href=\"mailto:${escapeMailHtml(it)}\">${escapeMailHtml(it)}</a>&gt;"
    }.orEmpty()
    val previous = if (!message.bodyIncludesQuote) node.previous?.let {
        nestedQuoteChainAsHtml(it, depth + 1)
    }.orEmpty() else ""
    return """<div class="hpsa-native-quote-level">
        <div class="gmail_attr hpsa-quote-attribution">On ${escapeMailHtml(message.attributionDate)} ${escapeMailHtml(sender)}${emailLink} wrote:</div>
        <blockquote class="gmail_quote hpsa-quoted-message">$body$previous</blockquote>
    </div>"""
}
private fun quoteAsHtml(node: QuoteNode, mode: ComposeMode = ComposeMode.Reply, subject: String = ""): String {
    val message = node.message
    val body = message.bodyHtml?.let(::sanitizeEmailFragment)
        ?: plainTextAsLinkedHtml(message.body.trim())
    if (mode == ComposeMode.Forward) {
        return """<div class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex"><div style="padding-top:8px;color:#555">---------- Forwarded message ---------<br>From: ${escapeMailHtml(message.sender)} &lt;${escapeMailHtml(message.email)}&gt;<br>Date: ${escapeMailHtml(message.attributionDate)}<br>Subject: ${escapeMailHtml(subject)}</div><br>$body</div>"""
    }
    return nestedQuoteChainAsHtml(node)
}

private fun splitQuotedPlainText(value: String): Pair<String, String> {
    val marker = Regex("(?im)^(?:On .{1,240} wrote:|[-_]{2,}\\s*Original Message\\s*[-_]{2,}|>+\\s?)").find(value) ?: return value to ""
    return value.substring(0, marker.range.first).trimEnd() to value.substring(marker.range.first).trimStart()
}

private fun parseMailInstant(raw: String): Instant? {
    val value = raw.trim()
    if (value.isEmpty()) return null

    runCatching { Instant.parse(value) }.getOrNull()?.let { return it }
    runCatching { java.time.OffsetDateTime.parse(value).toInstant() }.getOrNull()?.let { return it }
    runCatching { java.time.ZonedDateTime.parse(value).toInstant() }.getOrNull()?.let { return it }
    runCatching {
        java.time.LocalDateTime.parse(value.replace(' ', 'T'))
            .toInstant(java.time.ZoneOffset.UTC)
    }.getOrNull()?.let { return it }
    runCatching { java.time.LocalDate.parse(value).atStartOfDay(java.time.ZoneOffset.UTC).toInstant() }
        .getOrNull()?.let { return it }
    runCatching { java.time.ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant() }
        .getOrNull()?.let { return it }

    value.toLongOrNull()?.let { timestamp ->
        return if (kotlin.math.abs(timestamp) >= 100_000_000_000L) {
            Instant.ofEpochMilli(timestamp)
        } else {
            Instant.ofEpochSecond(timestamp)
        }
    }
    return null
}

private fun formatMailDate(raw: String): String {
    val value = raw.trim().takeUnless { it.isEmpty() || it.equals("null", ignoreCase = true) } ?: return ""
    val instant = parseMailInstant(value) ?: return ""
    val zone = ZoneId.systemDefault()
    val date = instant.atZone(zone)
    val today = java.time.LocalDate.now(zone)
    return when {
        date.toLocalDate() == today ->
            date.format(DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT).withLocale(Locale.getDefault()))
        date.year == today.year ->
            date.format(DateTimeFormatter.ofPattern("MMM d", Locale.getDefault()))
        else ->
            date.format(DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.getDefault()))
    }
}

private fun formatAttributionDate(raw: String): String {
    val value = raw.trim().takeUnless { it.isEmpty() || it.equals("null", ignoreCase = true) } ?: return ""
    val instant = parseMailInstant(value) ?: return ""
    return instant.atZone(ZoneId.systemDefault())
        .format(DateTimeFormatter.ofPattern("EEE, dd MMM yyyy, HH:mm", Locale.ENGLISH))
}

private fun messageKey(row: JSONObject, index: Int): String {
    val headers = runCatching { JSONObject(jsonText(row, "headers_json").ifBlank { "{}" }) }.getOrDefault(JSONObject())
    return jsonText(row, "message_id")
        .ifBlank { jsonText(row, "provider_message_id") }
        .ifBlank { jsonText(headers, "messageId") }
        .ifBlank { jsonText(row, "id").ifBlank { "message-$index" } }
}

/**
 * Removes email-client preheaders and spacer-only markup before the first real
 * content node. This deliberately does not collapse spacing inside the message.
 */
/**
 * Removes email-client preheaders and spacer-only markup before the first real
 * content node. Spacing inside the actual message is left untouched.
 */
private fun stripLeadingEmailNoise(value: String): String {
    var html = value
        .replace(Regex("""(?is)^\s*<!doctype[^>]*>"""), "")
        .replace(Regex("""(?is)^\s*<!--.*?-->"""), "")
        .trimStart()

    fun removeLeadingPreheader(source: String): String {
        val openingTag = Regex("""(?is)^<([a-z][a-z0-9]*)\b([^>]*)>""").find(source)
            ?: return source
        val tagName = openingTag.groupValues[1]
        val attributes = openingTag.groupValues[2]
        val markedAsPreview = Regex(
            """(?is)(?:class|id)\s*=\s*['"][^'"]*(?:preheader|preview)[^'"]*['"]"""
        ).containsMatchIn(attributes)
        val hiddenByStyle = Regex(
            """(?is)style\s*=\s*['"][^'"]*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all|max-height\s*:\s*0|opacity\s*:\s*0)[^'"]*['"]"""
        ).containsMatchIn(attributes)
        if (!markedAsPreview && !hiddenByStyle) return source

        val closingTag = Regex("(?is)</" + Regex.escape(tagName) + "\\s*>")
            .find(source, openingTag.range.last + 1)
            ?: return source
        return source.removeRange(0, closingTag.range.last + 1)
    }
    val emptySpacer = Regex(
        """(?is)^<(p|div|span|td|tr)[^>]*>(?:\s|&nbsp;|&#160;|&#x0*a0;|<br\s*/?>|<span[^>]*>(?:\s|&nbsp;|&#160;)*</span>)*</\1\s*>"""
    )
    val heightSpacer = Regex(
        """(?is)^<(div|p|td)[^>]*style\s*=\s*['"][^'"]*(?:height|min-height)\s*:\s*(?:[1-9][0-9]{2,}|[1-9][0-9]*\s*(?:px|pt))[^'"]*['"][^>]*>(?:\s|&nbsp;|&#160;|<br\s*/?>)*</\1\s*>"""
    )
    repeat(30) {
        val before = html
        html = html.trimStart()
            .replace(Regex("""(?is)^<!--.*?-->\s*"""), "")
            .let(::removeLeadingPreheader)
            .replace(emptySpacer, "")
            .replace(heightSpacer, "")
            .replace(Regex("""(?is)^(?:<br\s*/?>\s*)+"""), "")
            .replace(Regex("""(?is)^(?:(?:&nbsp;|&#160;|&#x0*a0;|[\s\u200B\uFEFF])+)+"""), "")
        if (html == before) return@repeat
    }
    return html.trimStart()
}

private fun htmlToPlainText(value: String): String {
    if (value.isBlank()) return ""
    val cleaned = stripLeadingEmailNoise(value)
    val safeMarkup = cleaned.replace(Regex("""(?is)<(script|style)\b[^>]*>.*?</\1\s*>"""), "")
    val rendered = android.text.Html.fromHtml(safeMarkup, android.text.Html.FROM_HTML_MODE_COMPACT)
    val linked = android.text.SpannableStringBuilder(rendered)
    val spans = rendered.getSpans(0, rendered.length, android.text.style.URLSpan::class.java)
        .map { Triple(rendered.getSpanStart(it), rendered.getSpanEnd(it), it.url) }
        .sortedByDescending { it.first }
    spans.forEach { (start, end, url) ->
        if (start >= 0 && end in start..linked.length && linked.substring(start, end).trim() != url) {
            linked.insert(end, " <$url>")
        }
    }
    return linked.toString().replace('\u00a0', ' ').replace(Regex("""^[\s\u200B\uFEFF]+"""), "").trimEnd()
}
private fun jsonText(json: JSONObject, key: String): String {
    val value = json.opt(key)
    if (value == null || value == JSONObject.NULL) return ""
    return value.toString().takeUnless { it.equals("null", ignoreCase = true) }.orEmpty()
}

private fun mailThreadFromDetail(data: JSONObject): MailThread {
    val thread = data.optJSONObject("thread") ?: JSONObject()
    val rows = data.optJSONArray("messages") ?: JSONArray()
    val parsedRows = (0 until rows.length()).mapNotNull { rows.optJSONObject(it) }
    val messagesByRowId = linkedMapOf<String, MailMessage>()
    val rowByDbId = linkedMapOf<String, JSONObject>()
    val rowByRfcId = linkedMapOf<String, JSONObject>()

    fun canonicalMessageId(value: String): String =
        value.trim().removePrefix("<").removeSuffix(">").trim().lowercase()

    parsedRows.forEachIndexed { index, row ->
        val from = jsonText(row, "from_email")
        val sender = jsonText(row, "from_name").ifBlank { from.ifBlank { "Unknown sender" } }
        val bodyText = jsonText(row, "body_text")
        val bodyHtml = jsonText(row, "body_html")
        val body = if (bodyHtml.isNotBlank()) {
            // HTML contains the structure needed to identify and remove preview blocks.
            htmlToPlainText(bodyHtml)
        } else {
            bodyText.replace(Regex("""^[\s\u00a0\u200B\uFEFF]+"""), "").trimEnd()
        }
        val bodyIncludesQuote = if (bodyHtml.isNotBlank()) {
            Regex("(?is)<blockquote\\b|gmail_quote|yahoo_quoted|protonmail_quote|hpsa-quote-container").containsMatchIn(bodyHtml) || splitQuotedPlainText(body).second.isNotBlank()
        } else splitQuotedPlainText(bodyText).second.isNotBlank()
        val toRecipients = jsonArrayStrings(jsonText(row, "to_json"))
        val ccRecipients = jsonArrayStrings(jsonText(row, "cc_json"))
        val to = toRecipients.firstOrNull() ?: "you"

        // Match Webmail's sent_at || received_at fallback. JSONObject.optString()
        // turns SQL NULL into the literal string "null", so never use it for nullable dates.
        val rawDate = jsonText(row, "sent_at").ifBlank { jsonText(row, "received_at") }
        val headers = runCatching { JSONObject(jsonText(row, "headers_json").ifBlank { "{}" }) }.getOrDefault(JSONObject())
        val replyToRecipients = replyToAddresses(headers, jsonText(row, "reply_to_json"))
        val messageId = jsonText(row, "message_id")
            .ifBlank { jsonText(row, "provider_message_id") }
            .ifBlank { jsonText(headers, "messageId") }
            .ifBlank { jsonText(row, "id").ifBlank { "message-$index" } }
        val dbId = jsonText(row, "id")
        val attachmentRows = runCatching { JSONArray(jsonText(row, "attachment_json").ifBlank { "[]" }) }.getOrDefault(JSONArray())
        val attachments = buildList {
            for (i in 0 until attachmentRows.length()) {
                val item = attachmentRows.optJSONObject(i) ?: continue
                add(MailAttachment(jsonText(item, "id"), jsonText(item, "name"), jsonText(item, "contentType"), item.optLong("size")))
            }
        }
        val previewText = body.replace(Regex("""\s+"""), " ").trim().take(180)
        val message = MailMessage(sender, from, to, formatMailDate(rawDate),
            previewText, body, Color(0xFF756D18),
            rfcMessageId = messageId.takeIf { it.isNotBlank() }, attachments = attachments,
            toRecipients = toRecipients, ccRecipients = ccRecipients,
            bodyHtml = bodyHtml.takeIf { it.isNotBlank() }, replyToRecipients = replyToRecipients,
            bodyIncludesQuote = bodyIncludesQuote, attributionDate = formatAttributionDate(rawDate))
        if (dbId.isNotBlank()) {
            messagesByRowId[dbId] = message
            rowByDbId[dbId] = row
        }
        if (messageId.isNotBlank()) rowByRfcId[canonicalMessageId(messageId)] = row
    }

    fun parentRow(row: JSONObject): JSONObject? {
        val directParentId = jsonText(row, "parent_message_id")
        if (directParentId.isNotBlank()) rowByDbId[directParentId]?.let { return it }

        val headers = runCatching { JSONObject(jsonText(row, "headers_json").ifBlank { "{}" }) }.getOrDefault(JSONObject())
        val inReplyTo = jsonText(row, "in_reply_to").ifBlank { jsonText(headers, "inReplyTo") }
        if (inReplyTo.isNotBlank()) {
            rowByRfcId[canonicalMessageId(inReplyTo)]?.let { return it }
        }

        val references = jsonArrayStrings(jsonText(row, "references_json"))
            .ifEmpty { jsonArrayStrings(jsonText(headers, "references")) }
        return references.asReversed().firstNotNullOfOrNull { reference ->
            rowByRfcId[canonicalMessageId(reference)]
        }
    }

    fun buildQuote(row: JSONObject, visited: Set<String> = emptySet(), depth: Int = 0): QuoteNode? {
        val dbId = jsonText(row, "id")
        if (dbId.isBlank() || dbId in visited || depth >= 8) return null
        val message = messagesByRowId[dbId] ?: return null
        val previous = parentRow(row)?.let { buildQuote(it, visited + dbId, depth + 1) }
        return QuoteNode(message, previous)
    }

    val messages = parsedRows.mapNotNull { row ->
        val dbId = jsonText(row, "id")
        val message = messagesByRowId[dbId] ?: return@mapNotNull null
        message.copy(quoted = parentRow(row)?.let { buildQuote(it) })
    }
    val first = messages.firstOrNull()
    val latest = messages.lastOrNull()
    val threadDate = jsonText(thread, "last_message_at")
        .ifBlank { parsedRows.lastOrNull()?.let { jsonText(it, "sent_at").ifBlank { jsonText(it, "received_at") } }.orEmpty() }
    return MailThread(
        jsonText(thread, "subject").ifBlank { "(no subject)" },
        latest?.sender ?: first?.sender ?: "Unknown sender",
        formatMailDate(threadDate),
        jsonText(thread, "snippet"),
        Color(0xFF756D18),
        unread = thread.optInt("is_read") == 0,
        starred = thread.optInt("is_starred") == 1,
        important = thread.optInt("is_important") == 1,
        messages = messages,
        id = jsonText(thread, "id"),
        archived = thread.optInt("is_archived") == 1,
        mailboxId = jsonText(thread, "mailbox_id").ifBlank { null },
        senderEmail = latest?.email?.ifBlank { null } ?: first?.email?.ifBlank { null }
    )
}

@Composable
private fun ChangePasswordDialog(
    email: String,
    busy: Boolean,
    error: String,
    onDismiss: () -> Unit,
    onSubmit: (String, String) -> Unit
) {
    var setupKey by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var localError by remember { mutableStateOf("") }
    androidx.compose.ui.window.Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(24.dp), color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.fillMaxWidth().padding(24.dp)) {
                Text("Change password", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                Text(email, Modifier.padding(top = 6.dp, bottom = 16.dp),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedTextField(setupKey, { setupKey = it }, Modifier.fillMaxWidth(),
                    label = { Text(stringResource(R.string.setup_api_key)) }, singleLine = true,
                    visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(),
                    label = { Text(stringResource(R.string.new_password)) }, singleLine = true,
                    visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(confirm, { confirm = it }, Modifier.fillMaxWidth(),
                    label = { Text(stringResource(R.string.confirm_new_password)) }, singleLine = true,
                    visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
                val message = localError.ifBlank { error }
                if (message.isNotBlank()) {
                    Text(message, Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall)
                }
                Row(Modifier.fillMaxWidth().padding(top = 18.dp), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss, enabled = !busy) { Text(stringResource(R.string.cancel)) }
                    Button(
                        onClick = {
                            if (password.length < 12) localError = "Password must be at least 12 characters."
                            else if (password != confirm) localError = "Passwords do not match."
                            else { localError = ""; onSubmit(setupKey, password) }
                        },
                        enabled = !busy && setupKey.isNotBlank() && password.length >= 12 && confirm.isNotBlank()
                    ) { Text(if (busy) "Updating…" else "Update") }
                }
            }
        }
    }
}

@Composable
private fun LoginScreen(
    setupAvailable: Boolean,
    onAuthenticate: (String, String, Boolean, String) -> Unit,
    onChangePassword: (String, String, String) -> Unit,
    error: String,
    busy: Boolean
) {
    var email by remember { mutableStateOf("contact@hyperproduction.co.za") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var setupKey by remember { mutableStateOf("") }
    var registering by remember(setupAvailable) { mutableStateOf(setupAvailable) }
    var resetting by remember { mutableStateOf(false) }
    Box(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
      Column(
          Modifier.fillMaxSize().padding(horizontal = 28.dp).imePadding().verticalScroll(rememberScrollState()),
          verticalArrangement = Arrangement.Center
      ) {
        Text("HPSA Mail", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(28.dp))
        OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.email_address)) }, singleLine = true)
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.password)) },
            singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
        if (registering || resetting) {
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(setupKey, { setupKey = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.setup_api_key)) },
                singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
        }
        if (resetting) {
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(confirmPassword, { confirmPassword = it }, Modifier.fillMaxWidth(),
                label = { Text(stringResource(R.string.confirm_new_password)) }, singleLine = true,
                visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation())
            if (confirmPassword.isNotBlank() && confirmPassword != password) {
                Text("Passwords do not match.", color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall)
            }
        }
        if (error.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(20.dp))
        Button(
            onClick = {
                if (resetting) onChangePassword(email.trim(), password, setupKey)
                else onAuthenticate(email.trim(), password, registering, setupKey)
            },
            Modifier.fillMaxWidth(),
            enabled = !busy && email.isNotBlank() && password.length >= (if (registering || resetting) 12 else 1) &&
                (!(registering || resetting) || setupKey.isNotBlank()) &&
                (!resetting || (confirmPassword.isNotBlank() && confirmPassword == password))
        ) {
            Text(if (busy) "Please wait…" else if (resetting) "Update password" else if (registering) "Set up owner account" else "Sign in")
        }
        if (resetting) {
            TextButton(onClick = { resetting = false; password = ""; confirmPassword = ""; setupKey = "" },
                Modifier.align(Alignment.CenterHorizontally)) { Text(stringResource(R.string.back_to_sign_in)) }
        } else if (setupAvailable) {
            TextButton(onClick = { registering = !registering }, Modifier.align(Alignment.CenterHorizontally)) {
                Text(if (registering) "Already set up? Sign in" else "Initialise HPSA owner account")
            }
        }
        if (!registering && !resetting) {
            TextButton(onClick = { resetting = true; password = ""; confirmPassword = ""; setupKey = "" },
                Modifier.align(Alignment.CenterHorizontally)) { Text(stringResource(R.string.change_password_using_setup_api_key)) }
        }
        Text(
            if (resetting) "Enter the owner setup API key to update the existing account password. Mail data and account records are preserved."
            else if (registering) "One-time setup is restricted to the primary HPSA mailbox. All seven sender identities will be provisioned together."
            else "Sign in with the primary HPSA account.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
      }
    }
}

class MainActivity : ComponentActivity() {
    var notificationThreadId by androidx.compose.runtime.mutableStateOf<String?>(null)
        private set
    var notificationMailboxId by androidx.compose.runtime.mutableStateOf<String?>(null)
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        captureNotificationIntent(intent)
        setContent {
            HpsaMailApp(
                notificationThreadId = notificationThreadId,
                notificationMailboxId = notificationMailboxId,
                onNotificationHandled = {
                    notificationThreadId = null
                    notificationMailboxId = null
                }
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureNotificationIntent(intent)
    }

    private fun captureNotificationIntent(intent: Intent?) {
        notificationThreadId = intent?.getStringExtra(EXTRA_NOTIFICATION_THREAD_ID)
            ?.takeIf { it.isNotBlank() }
        notificationMailboxId = intent?.getStringExtra(EXTRA_NOTIFICATION_MAILBOX_ID)
            ?.takeIf { it.isNotBlank() }
    }

    companion object {
        const val EXTRA_NOTIFICATION_THREAD_ID = "za.co.hyperproduction.hpsamail.NOTIFICATION_THREAD_ID"
        const val EXTRA_NOTIFICATION_MAILBOX_ID = "za.co.hyperproduction.hpsamail.NOTIFICATION_MAILBOX_ID"
    }
}

@Composable
private fun HpsaMailApp(
    notificationThreadId: String?,
    notificationMailboxId: String?,
    onNotificationHandled: () -> Unit
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val systemDark = isSystemInDarkTheme()
    var themeOverride by remember { mutableStateOf(context.getSharedPreferences("hpsa_mail_settings", android.content.Context.MODE_PRIVATE).getString("theme_override", "system") ?: "system") }
    val dark = when (themeOverride) { "dark" -> true; "light" -> false; else -> systemDark }
    val accent = if (dark) HpsaYellow else HpsaYellowLightMode
    val scheme = if (dark) {
        darkColorScheme(
            primary = accent,
            onPrimary = Color.Black,
            secondary = accent,
            onSecondary = Color.Black,
            tertiary = HpsaYellow,
            onTertiary = Color.Black,
            surface = Color(0xFF000000),
            surfaceVariant = Color(0xFF1C1C1C),
            background = Color(0xFF000000)
        )
    } else {
        lightColorScheme(
            primary = accent,
            onPrimary = Color.White,
            secondary = accent,
            onSecondary = Color.White,
            tertiary = HpsaYellowLightMode,
            onTertiary = Color.Black,
            surface = Color.White,
            surfaceVariant = Color(0xFFF1F3F4),
            background = Color.White
        )
    }

    MaterialTheme(colorScheme = scheme) {
        val activity = context as? Activity
        SideEffect {
            activity?.window?.let { window ->
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                controller.isAppearanceLightStatusBars = !dark
                controller.isAppearanceLightNavigationBars = !dark
            }
        }
        val scope = rememberCoroutineScope()
        val notificationPermissionLauncher = androidx.activity.compose.rememberLauncherForActivityResult(
            contract = androidx.activity.result.contract.ActivityResultContracts.RequestPermission()
        ) { }
        var authenticated by remember { mutableStateOf(MailApi.hasSession(context)) }
        LaunchedEffect(authenticated) {
            val workManager = androidx.work.WorkManager.getInstance(context)
            if (authenticated) {
                runCatching {
                    com.google.firebase.messaging.FirebaseMessaging.getInstance().token
                        .addOnSuccessListener { fcmToken ->
                            kotlinx.coroutines.CoroutineScope(Dispatchers.IO).launch {
                                runCatching {
                                    MailApi.registerDeviceToken(context, fcmToken)
                                    MailApi.accountPreferences(context, "hpsa_mail_push")?.edit()?.putString("token", fcmToken)?.apply()
                                }
                            }
                        }
                }
                val syncConstraints = androidx.work.Constraints.Builder()
                    .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED)
                    .build()
                val syncRequest = androidx.work.PeriodicWorkRequestBuilder<MailSyncWorker>(15, java.util.concurrent.TimeUnit.MINUTES)
                    .setConstraints(syncConstraints)
                    .build()
                workManager.enqueueUniquePeriodicWork(
                    "hpsa-mail-background-sync",
                    androidx.work.ExistingPeriodicWorkPolicy.KEEP,
                    syncRequest
                )
                if (android.os.Build.VERSION.SDK_INT >= 33 &&
                    androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED
                ) {
                    notificationPermissionLauncher.launch(android.Manifest.permission.POST_NOTIFICATIONS)
                }
            } else {
                workManager.cancelUniqueWork("hpsa-mail-background-sync")
            }
        }
        var setupAvailable by remember { mutableStateOf(false) }
        LaunchedEffect(Unit) {
            if (!authenticated) {
                setupAvailable = withContext(Dispatchers.IO) {
                    runCatching { MailApi.authSetupAvailable(context) }.getOrDefault(false)
                }
            }
        }
        var authBusy by remember { mutableStateOf(false) }
        var sendBusy by remember { mutableStateOf(false) }
        var mailboxLoading by remember { mutableStateOf(false) }
        var mailboxLoadGeneration by remember { mutableIntStateOf(0) }
        var mailboxRefreshTick by remember { mutableIntStateOf(0) }
        var pullRefreshing by remember { mutableStateOf(false) }
        var authError by remember { mutableStateOf("") }
        var workerConnected by remember { mutableStateOf(false) }
        val snackbarHostState = remember { SnackbarHostState() }
        LaunchedEffect(authError, authenticated) {
            if (authenticated && authError.isNotBlank()) {
                snackbarHostState.showSnackbar(authError)
                authError = ""
            }
        }
        var selectedFolder by remember { mutableStateOf("Inbox") }
        var searchQuery by remember { mutableStateOf("") }
        var threads by remember { mutableStateOf<List<MailThread>>(emptyList()) }
        var mailboxes by remember { mutableStateOf<List<ApiMailbox>>(emptyList()) }
        var accountProfile by remember { mutableStateOf(JSONObject()) }
        var selectedMailboxId by remember { mutableStateOf("") }
        var composeSenderId by remember { mutableStateOf("") }
        var selectedDraft by remember { mutableStateOf<JSONObject?>(null) }
        var selectedThread by remember { mutableIntStateOf(0) }
        var composeReplyTarget by remember { mutableStateOf<MailMessage?>(null) }
        LaunchedEffect(authenticated, selectedFolder, selectedMailboxId, searchQuery, mailboxRefreshTick) {
            if (authenticated) {
                val query = searchQuery.trim()
                val requestedFolder = selectedFolder
                val requestedMailboxId = selectedMailboxId
                if (query.isNotBlank()) kotlinx.coroutines.delay(350)
                val loadGeneration = ++mailboxLoadGeneration
                mailboxLoading = true
                val folderKey = when (selectedFolder) {
                    "Starred" -> "starred"
                    "Important" -> "important"
                    "Sent" -> "sent"
                    "Trash" -> "trash"
                    "Spam" -> "spam"
                    "Drafts" -> "drafts"
                    "Archive" -> "archive"
                    else -> "inbox"
                }
                // Render the last successful mailbox snapshot immediately, then refresh it.
                val cached = withContext(Dispatchers.IO) {
                    val profile = MailApi.cachedMe(context)
                    val boxes = MailApi.cachedMailboxes(context)
                    if (profile == null || boxes == null || query.isNotBlank()) null else {
                        // Blank selectedMailboxId is the unified "All mailboxes" view.
                        val activeMailboxId = boxes.firstOrNull { it.id == selectedMailboxId }?.id ?: ""
                        val parsed = if (selectedFolder == "Drafts") {
                            MailApi.cachedDrafts(context, activeMailboxId)?.let { draftRows ->
                                buildList {
                                    for (i in 0 until draftRows.length()) draftRows.optJSONObject(i)?.let { add(mailThreadFromDraft(it)) }
                                }
                            }
                        } else {
                            MailApi.cachedThreads(context, folderKey, activeMailboxId)?.let { inbox ->
                                val rows = inbox.optJSONArray("threads") ?: JSONArray()
                                buildList { for (i in 0 until rows.length()) rows.optJSONObject(i)?.let { add(mailThreadFromSummary(it)) } }
                            }
                        }
                        if (parsed == null) null else Triple(profile, boxes, Pair(parsed, activeMailboxId))
                    }
                }
                cached?.let { (profile, boxes, result) ->
                    accountProfile = profile
                    mailboxes = boxes
                    if (composeSenderId.isBlank() || boxes.none { it.id == composeSenderId }) {
                        composeSenderId = boxes.firstOrNull { it.primary }?.id ?: boxes.firstOrNull()?.id.orEmpty()
                    }
                    threads = result.first
                    if (selectedMailboxId != result.second) selectedMailboxId = result.second
                    selectedThread = 0
                }

                runCatching {
                    withContext(Dispatchers.IO) {
                        // These independent account requests should not add two network round-trips in series.
                        val accountData = kotlinx.coroutines.coroutineScope {
                            val profileRequest = async { MailApi.me(context) }
                            val mailboxRequest = async { MailApi.mailboxes(context) }
                            profileRequest.await() to mailboxRequest.await()
                        }
                        val profile = accountData.first
                        val boxes = accountData.second
                        // Blank selectedMailboxId is the unified "All mailboxes" view.
                        val activeMailboxId = boxes.firstOrNull { it.id == selectedMailboxId }?.id ?: ""
                        val parsed = if (selectedFolder == "Drafts") {
                            val draftRows = MailApi.drafts(context, activeMailboxId)
                            buildList {
                                for (i in 0 until draftRows.length()) draftRows.optJSONObject(i)?.let { add(mailThreadFromDraft(it)) }
                            }
                        } else {
                            val inbox = MailApi.threads(context, folderKey, query = query, mailboxId = activeMailboxId)
                            val rows = inbox.optJSONArray("threads") ?: JSONArray()
                            buildList { for (i in 0 until rows.length()) rows.optJSONObject(i)?.let { add(mailThreadFromSummary(it)) } }
                        }
                        Triple(profile, boxes, Pair(parsed, activeMailboxId))
                    }
                }.onSuccess { (profile, boxes, result) ->
                    if (searchQuery.trim() == query && selectedFolder == requestedFolder && selectedMailboxId == requestedMailboxId) {
                        accountProfile = profile
                        mailboxes = boxes
                        if (composeSenderId.isBlank() || boxes.none { it.id == composeSenderId }) {
                            composeSenderId = boxes.firstOrNull { it.primary }?.id ?: boxes.firstOrNull()?.id.orEmpty()
                        }
                        threads = result.first
                        if (selectedMailboxId != result.second) selectedMailboxId = result.second
                        selectedThread = 0
                        authError = ""
                        workerConnected = true
                    }
                }.onFailure { error ->
                    if (searchQuery.trim() == query && selectedFolder == requestedFolder && selectedMailboxId == requestedMailboxId) {
                        workerConnected = false
                        authError = error.message ?: "Unable to refresh mailbox"
                        // Only an explicit unauthorised response invalidates a session.
                        // Timeouts, offline mode and Worker 5xx errors must not sign the user out.
                        if ((error as? MailApiException)?.statusCode == 401) {
                            MailApi.clearSession(context)
                            authenticated = false
                        }
                    }
                }
                if (loadGeneration == mailboxLoadGeneration) {
                    mailboxLoading = false
                    pullRefreshing = false
                }
            }
        }
        if (!authenticated) {
            LoginScreen(
                setupAvailable = setupAvailable,
                onChangePassword = { email, password, setupKey ->
                    authBusy = true
                    authError = ""
                    scope.launch {
                        runCatching {
                            withContext(Dispatchers.IO) { MailApi.changePassword(context, email, password, setupKey) }
                        }.onSuccess { authenticated = true }
                            .onFailure { authError = it.message ?: "Password change failed" }
                        authBusy = false
                    }
                },
                onAuthenticate = { email, password, register, setupKey ->
                    authBusy = true
                    authError = ""
                    scope.launch {
                        runCatching { withContext(Dispatchers.IO) { MailApi.authenticate(context, email, password, register, setupKey) } }
                            .onSuccess { authenticated = true }
                            .onFailure { authError = it.message ?: "Authentication failed" }
                        authBusy = false
                    }
                },
                error = authError,
                busy = authBusy
            )
        } else {
        var screen by remember { mutableStateOf(MailScreen.Inbox) }
        var composeMode by remember { mutableStateOf(ComposeMode.New) }
        var composeHeaderScrolled by remember { mutableStateOf(false) }

        LaunchedEffect(notificationThreadId, notificationMailboxId, authenticated) {
            val targetId = notificationThreadId
            if (!targetId.isNullOrBlank() && authenticated) {
                val targetMailbox = notificationMailboxId?.takeIf { it.isNotBlank() } ?: selectedMailboxId
                selectedFolder = "Inbox"
                searchQuery = ""
                if (targetMailbox.isNotBlank()) selectedMailboxId = targetMailbox

                val cached = withContext(Dispatchers.IO) {
                    MailApi.cachedThread(context, targetId, targetMailbox)
                }
                if (cached != null) {
                    val cachedThread = mailThreadFromDetail(cached).copy(unread = false)
                    val existing = threads.indexOfFirst { it.id == targetId }
                    threads = if (existing >= 0) threads.toMutableList().also { it[existing] = cachedThread }
                        else listOf(cachedThread) + threads
                    selectedThread = threads.indexOfFirst { it.id == targetId }
                    screen = MailScreen.Thread
                }

                runCatching {
                    withContext(Dispatchers.IO) { MailApi.thread(context, targetId, targetMailbox) }
                }.onSuccess { data ->
                    val detail = mailThreadFromDetail(data).copy(unread = false)
                    val existing = threads.indexOfFirst { it.id == targetId }
                    threads = if (existing >= 0) threads.toMutableList().also { it[existing] = detail }
                        else listOf(detail) + threads
                    selectedThread = threads.indexOfFirst { it.id == targetId }
                    screen = MailScreen.Thread
                    scope.launch {
                        runCatching {
                            withContext(Dispatchers.IO) {
                                MailApi.updateThread(context, targetId, isRead = true)
                            }
                        }
                    }
                }.onFailure { error ->
                    if (cached == null) authError = error.message ?: "Unable to open notification message"
                }
                onNotificationHandled()
            }
        }

        fun back() {
            screen = when (screen) {
                MailScreen.Compose -> if (composeMode != ComposeMode.New) MailScreen.Thread else MailScreen.Inbox
                MailScreen.Thread -> MailScreen.Inbox
                MailScreen.Inbox -> MailScreen.Inbox
            }
        }
        BackHandler(enabled = screen != MailScreen.Inbox) { back() }

        Surface(
            modifier = Modifier.fillMaxSize(),
            color = if (screen == MailScreen.Compose && !composeHeaderScrolled)
                MaterialTheme.colorScheme.primary.copy(alpha = 0.10f)
                    .compositeOver(MaterialTheme.colorScheme.background)
            else MaterialTheme.colorScheme.background
        ) {
            Box(
                Modifier.fillMaxSize()
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
            ) {
            when (screen) {
                MailScreen.Inbox -> InboxScreen(
                    threads = threads,
                    loading = mailboxLoading,
                    selectedFolder = selectedFolder,
                    onFolderChange = { selectedFolder = it },
                    onOpen = { index ->
                        selectedThread = index
                        val threadId = threads.getOrNull(index)?.id
                        if (threadId?.startsWith("draft:") == true) {
                            scope.launch {
                                runCatching {
                                    withContext(Dispatchers.IO) {
                                        val rows = MailApi.drafts(context, selectedMailboxId)
                                        (0 until rows.length()).mapNotNull { rows.optJSONObject(it) }
                                            .firstOrNull { it.optString("id") == threadId.removePrefix("draft:") }
                                    }
                                }.onSuccess { draft ->
                                    if (draft == null) authError = "This draft is no longer available" else {
                                        selectedDraft = draft
                                        draft.optString("mailbox_id").takeIf { it.isNotBlank() }?.let { composeSenderId = it }
                                        composeMode = ComposeMode.New
                                        composeHeaderScrolled = false
                                        screen = MailScreen.Compose
                                    }
                                }.onFailure { authError = it.message ?: "Unable to open draft" }
                            }
                        } else if (threadId != null) {
                            // Open from the local snapshot immediately; refresh the full thread in the background.
                            scope.launch {
                                val cachedData = withContext(Dispatchers.IO) {
                                    MailApi.cachedThread(context, threadId, selectedMailboxId)
                                }
                                if (cachedData != null) {
                                    threads = threads.toMutableList().also { list ->
                                        if (index in list.indices) list[index] = mailThreadFromDetail(cachedData).copy(unread = false)
                                    }
                                }
                                screen = MailScreen.Thread

                                runCatching {
                                    withContext(Dispatchers.IO) {
                                        MailApi.thread(context, threadId, selectedMailboxId)
                                    }
                                }.onSuccess { data ->
                                    threads = threads.toMutableList().also { list ->
                                        val currentIndex = list.indexOfFirst { it.id == threadId }
                                        if (currentIndex >= 0) list[currentIndex] = mailThreadFromDetail(data).copy(unread = false)
                                    }
                                    scope.launch {
                                        runCatching {
                                            withContext(Dispatchers.IO) {
                                                MailApi.updateThread(context, threadId, isRead = true)
                                            }
                                        }.onFailure { authError = it.message ?: "Unable to mark as read" }
                                    }
                                }.onFailure { error ->
                                    if (cachedData == null) {
                                        authError = error.message ?: "Unable to load message"
                                    }
                                }
                            }
                        } else screen = MailScreen.Thread
                    },
                    onCompose = { selectedDraft = null; composeHeaderScrolled = false; composeMode = ComposeMode.New; screen = MailScreen.Compose },
                    profileName = accountProfile.optString("displayName").ifBlank { accountProfile.optString("display_name") },
                    primaryEmail = accountProfile.optString("email"),
                    searchQuery = searchQuery,
                    onSearchChange = { searchQuery = it },
                    themeModeLabel = if (dark) "Dark mode" else "Light mode",
                    themeActionLabel = if (themeOverride == "system") { if (dark) "Switch to light mode" else "Switch to dark mode" } else "Use system theme",
                    workerConnected = workerConnected,
                    onToggleTheme = {
                        themeOverride = if (themeOverride == "system") { if (dark) "light" else "dark" } else "system"
                        context.getSharedPreferences("hpsa_mail_settings", android.content.Context.MODE_PRIVATE).edit().putString("theme_override", themeOverride).apply()
                    },
                    activeMailbox = mailboxes.firstOrNull { it.id == selectedMailboxId },
                    mailboxes = mailboxes,
                    onMailboxSelect = { selectedMailboxId = it },
                    onBulkArchive = { ids ->
                        val shouldArchive = selectedFolder != "Archive"
                        val removedThreads = threads.filter { it.id in ids }
                        // Optimistic UI update - instant feedback
                        threads = threads.filterNot { it.id in ids }
                        if (!shouldArchive) selectedFolder = "Inbox"
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id -> async { MailApi.updateThread(context, id, isArchived = shouldArchive) } }.awaitAll()
                                }
                            }
                        }
                        scope.launch {
                            val result = snackbarHostState.showSnackbar(
                                message = if (shouldArchive) "Archived" else "Moved to inbox",
                                actionLabel = "Undo",
                                duration = SnackbarDuration.Short
                            )
                            if (result == SnackbarResult.ActionPerformed) {
                                threads = threads + removedThreads
                                mailboxRefreshTick++
                                scope.launch {
                                    withContext(Dispatchers.IO) {
                                        coroutineScope {
                                            ids.map { id -> async { MailApi.updateThread(context, id, isArchived = !shouldArchive) } }.awaitAll()
                                        }
                                    }
                                }
                            }
                        }
                    },
                    onBulkDelete = { ids ->
                        // Optimistic UI update - instant feedback
                        threads = threads.filterNot { it.id in ids }
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id -> async { MailApi.updateThread(context, id, isTrashed = true) } }.awaitAll()
                                }
                            }
                        }
                    },
                    onBulkMarkUnread = { ids ->
                        // Optimistic UI update - instant feedback
                        threads = threads.map { if (it.id in ids) it.copy(unread = true) else it }
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id -> async { MailApi.updateThread(context, id, isRead = false) } }.awaitAll()
                                }
                            }
                        }
                    },
                    onBulkStar = { ids ->
                        // Optimistic UI update - instant feedback
                        threads = threads.map { if (it.id in ids) it.copy(starred = true) else it }
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id -> async { MailApi.updateThread(context, id, isStarred = true) } }.awaitAll()
                                }
                            }
                        }
                    },
                    onBulkNotImportant = { ids ->
                        // Optimistic UI update - instant feedback
                        threads = threads.map { if (it.id in ids) it.copy(important = false) else it }
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id -> async { MailApi.updateThread(context, id, isImportant = false) } }.awaitAll()
                                }
                            }
                        }
                    },
                    onBulkMove = { ids, destination ->
                        // Optimistic UI update - instant feedback
                        threads = when (destination) {
                            "inbox" -> threads.map { if (it.id in ids) it.copy(archived = false) else it }
                            "archive", "spam", "trash" -> threads.filterNot { it.id in ids }
                            else -> threads
                        }
                        if (destination == "inbox") selectedFolder = "Inbox"
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id ->
                                        async {
                                            when (destination) {
                                                "inbox" -> MailApi.updateThread(context, id, isArchived = false, folderKey = "inbox")
                                                "archive" -> MailApi.updateThread(context, id, isArchived = true)
                                                "spam" -> MailApi.updateThread(context, id, folderKey = "spam")
                                                "trash" -> MailApi.updateThread(context, id, isTrashed = true)
                                                else -> null
                                            }
                                        }
                                    }.awaitAll()
                                }
                            }
                        }
                    },
                    onBulkReportSpam = { ids ->
                        // Optimistic UI update - instant feedback
                        threads = threads.filterNot { it.id in ids }
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id -> async { MailApi.updateThread(context, id, folderKey = "spam") } }.awaitAll()
                                }
                            }
                        }
                    },
                    onBulkNotSpam = { ids ->
                        // Optimistic UI update - instant feedback
                        threads = threads.filterNot { it.id in ids }
                        selectedFolder = "Inbox"
                        // Background sync without blocking
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                coroutineScope {
                                    ids.map { id -> async { MailApi.updateThread(context, id, isArchived = false, folderKey = "inbox") } }.awaitAll()
                                }
                            }
                        }
                    },
                    refreshing = pullRefreshing,
                    onRefresh = {
                        pullRefreshing = true
                        mailboxRefreshTick++
                    },
                    onSignOut = {
                        scope.launch {
                            withContext(Dispatchers.IO) { runCatching { MailApi.unregisterDeviceToken(context) } }
                            MailApi.clearSession(context)
                            authenticated = false
                            accountProfile = JSONObject()
                            mailboxes = emptyList()
                            selectedMailboxId = ""
                        }
                    },
                    onChangePassword = { setupKey, newPassword ->
                        authBusy = true
                        scope.launch {
                            runCatching {
                                withContext(Dispatchers.IO) {
                                    MailApi.changePassword(context, accountProfile.optString("email"), newPassword, setupKey)
                                }
                            }.onSuccess { authError = "Password updated successfully" }
                                .onFailure { authError = it.message ?: "Password change failed" }
                            authBusy = false
                        }
                    }
                )
                MailScreen.Thread -> threads.getOrNull(selectedThread)?.let { activeThread -> ThreadScreen(
                    thread = activeThread,
                    onBack = { screen = MailScreen.Inbox },
                    onToggleStar = {
                        val current = threads.getOrNull(selectedThread) ?: return@ThreadScreen
                        val threadId = current.id ?: return@ThreadScreen
                        val next = !current.starred
                        threads = threads.toMutableList().also { it[selectedThread] = current.copy(starred = next) }
                        scope.launch {
                            runCatching { withContext(Dispatchers.IO) { MailApi.updateThread(context, threadId, isStarred = next) } }
                                .onFailure { error ->
                                    threads = threads.toMutableList().also { list ->
                                        val index = list.indexOfFirst { it.id == threadId }
                                        if (index >= 0) list[index] = list[index].copy(starred = !next)
                                    }
                                    authError = error.message ?: "Unable to update star"
                                }
                        }
                    },
                    onToggleImportant = {
                        val current = threads.getOrNull(selectedThread) ?: return@ThreadScreen
                        val next = !current.important
                        val id = current.id ?: return@ThreadScreen
                        threads = threads.toMutableList().also { it[selectedThread] = current.copy(important = next) }
                        scope.launch {
                            runCatching { withContext(Dispatchers.IO) { MailApi.updateThread(context, id, isImportant = next) } }
                                .onFailure { error ->
                                    threads = threads.toMutableList().also { list ->
                                        val item = list.getOrNull(selectedThread)
                                        if (item?.id == id) list[selectedThread] = item.copy(important = !next)
                                    }
                                    authError = error.message ?: "Unable to update importance"
                                }
                        }
                    },
                    onArchive = {
                        val current = threads.getOrNull(selectedThread) ?: return@ThreadScreen
                        val id = current.id ?: return@ThreadScreen
                        val shouldArchive = !current.archived
                        scope.launch {
                            runCatching { withContext(Dispatchers.IO) { MailApi.updateThread(context, id, isArchived = shouldArchive) } }
                                .onSuccess {
                                    threads = threads.filterNot { it.id == id }
                                    if (!shouldArchive) selectedFolder = "Inbox"
                                    screen = MailScreen.Inbox
                                }
                                .onFailure { authError = it.message ?: "Unable to update archive status" }
                        }
                    },
                    onReply = { target ->
                        composeReplyTarget = target ?: threads.getOrNull(selectedThread)?.messages?.lastOrNull()
                        threads.getOrNull(selectedThread)?.mailboxId?.let { composeSenderId = it }
                        composeHeaderScrolled = false; composeMode = ComposeMode.Reply; screen = MailScreen.Compose
                    },
                    onReplyAll = { target ->
                        composeReplyTarget = target ?: threads.getOrNull(selectedThread)?.messages?.lastOrNull()
                        threads.getOrNull(selectedThread)?.mailboxId?.let { composeSenderId = it }
                        composeHeaderScrolled = false; composeMode = ComposeMode.ReplyAll; screen = MailScreen.Compose
                    },
                    onForward = { target ->
                        composeReplyTarget = target ?: threads.getOrNull(selectedThread)?.messages?.lastOrNull()
                        threads.getOrNull(selectedThread)?.mailboxId?.let { composeSenderId = it }
                        composeHeaderScrolled = false; composeMode = ComposeMode.Forward; screen = MailScreen.Compose
                    },
                    onDelete = {
                        val threadId = threads.getOrNull(selectedThread)?.id ?: return@ThreadScreen
                        scope.launch {
                            runCatching { withContext(Dispatchers.IO) { MailApi.updateThread(context, threadId, isTrashed = true) } }
                                .onSuccess { threads = threads.filterNot { it.id == threadId }; screen = MailScreen.Inbox }
                                .onFailure { authError = it.message ?: "Unable to delete thread" }
                        }
                    },
                    onMarkUnread = {
                        val current = threads.getOrNull(selectedThread) ?: return@ThreadScreen
                        val threadId = current.id ?: return@ThreadScreen
                        scope.launch {
                            runCatching { withContext(Dispatchers.IO) { MailApi.updateThread(context, threadId, isRead = false) } }
                                .onSuccess {
                                    threads = threads.toMutableList().also { list ->
                                        val index = list.indexOfFirst { it.id == threadId }
                                        if (index >= 0) list[index] = list[index].copy(unread = true)
                                    }
                                    screen = MailScreen.Inbox
                                }
                                .onFailure { authError = it.message ?: "Unable to mark unread" }
                        }
                    },
                    onMarkSpam = {
                        val threadId = threads.getOrNull(selectedThread)?.id ?: return@ThreadScreen
                        scope.launch {
                            runCatching { withContext(Dispatchers.IO) { MailApi.updateThread(context, threadId, folderKey = "spam") } }
                                .onSuccess { threads = threads.filterNot { it.id == threadId }; screen = MailScreen.Inbox }
                                .onFailure { authError = it.message ?: "Unable to mark as spam" }
                        }
                    },
                    onDownloadAttachment = { attachment ->
                        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q &&
                            androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                                != android.content.pm.PackageManager.PERMISSION_GRANTED
                        ) {
                            activity?.let {
                                androidx.core.app.ActivityCompat.requestPermissions(
                                    it, arrayOf(android.Manifest.permission.WRITE_EXTERNAL_STORAGE), 501
                                )
                            }
                            android.widget.Toast.makeText(context, "Allow storage access, then tap the attachment again", android.widget.Toast.LENGTH_LONG).show()
                        } else {
                            scope.launch {
                                runCatching {
                                    withContext(Dispatchers.IO) {
                                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                                            val values = android.content.ContentValues().apply {
                                                put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, attachment.name)
                                                put(android.provider.MediaStore.MediaColumns.MIME_TYPE, attachment.contentType)
                                                put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS)
                                            }
                                            val uri = context.contentResolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                                                ?: throw IllegalStateException("Unable to create Downloads file")
                                            try {
                                                val output = context.contentResolver.openOutputStream(uri)
                                                    ?: throw IllegalStateException("Unable to open Downloads file")
                                                output.use { MailApi.downloadAttachment(context, attachment.id, it) }
                                            } catch (error: Exception) {
                                                context.contentResolver.delete(uri, null, null)
                                                throw error
                                            }
                                        } else {
                                            val directory = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS)
                                            if (!directory.exists() && !directory.mkdirs()) throw IllegalStateException("Unable to create Downloads folder")
                                            val fileName = attachment.name.substringAfterLast('/').substringAfterLast('\\')
                                                .replace(Regex("[\\r\\n]"), "_")
                                            val file = java.io.File(directory, fileName.ifBlank { "attachment" })
                                            java.io.FileOutputStream(file).use { MailApi.downloadAttachment(context, attachment.id, it) }
                                            android.media.MediaScannerConnection.scanFile(
                                                context, arrayOf(file.absolutePath), arrayOf(attachment.contentType), null
                                            )
                                        }
                                    }
                                }.onSuccess { android.widget.Toast.makeText(context, "Attachment saved to Downloads", android.widget.Toast.LENGTH_SHORT).show() }
                                    .onFailure { android.widget.Toast.makeText(context, it.message ?: "Download failed", android.widget.Toast.LENGTH_LONG).show() }
                            }
                        }
                    }
                ) } ?: Text("Message is no longer available", modifier = Modifier.padding(24.dp))
                MailScreen.Compose -> ComposeScreen(
                    mode = composeMode,
                    draft = selectedDraft,
                    mailboxes = mailboxes,
                    selectedMailboxId = composeSenderId,
                    threadId = if (composeMode == ComposeMode.Reply || composeMode == ComposeMode.ReplyAll) {
                        threads.getOrNull(selectedThread)?.id
                    } else selectedDraft?.optString("thread_id")?.takeIf { it.isNotBlank() },
                    sending = sendBusy,
                    onMailboxChange = { composeSenderId = it },
                    initialTo = if (composeMode == ComposeMode.Reply || composeMode == ComposeMode.ReplyAll) {
                        val own = mailboxes.map { it.email.lowercase() }.toSet()
                        val target = composeReplyTarget ?: threads.getOrNull(selectedThread)?.messages?.lastOrNull()
                        target?.let { message ->
                            val senderEmail = message.email.lowercase()
                            val isOwnSender = senderEmail in own
                            if (composeMode == ComposeMode.Reply) {
                                if (isOwnSender) {
                                    message.toRecipients.filter { it.isNotBlank() && it.lowercase() !in own }
                                        .ifEmpty { listOf(message.email) }
                                        .joinToString(", ")
                                } else {
                                    message.replyToRecipients.ifEmpty { listOf(message.email) }.filter { it.isNotBlank() }.joinToString(", ")
                                }
                            } else {
                                val replyTargets = if (isOwnSender) {
                                    message.toRecipients.filter { it.isNotBlank() && it.lowercase() !in own }
                                } else {
                                    message.replyToRecipients.ifEmpty { listOf(message.email) }
                                }
                                val toMap = linkedMapOf<String, String>()
                                (replyTargets + message.toRecipients).filter { it.isNotBlank() && it.lowercase() !in own }
                                    .forEach { toMap.putIfAbsent(it.lowercase(), it) }
                                if (toMap.isEmpty() && message.email.isNotBlank()) toMap[message.email.lowercase()] = message.email
                                toMap.values.joinToString(", ")
                            }
                        }.orEmpty()
                    } else "",
                    initialCc = if (composeMode == ComposeMode.ReplyAll) {
                        val own = mailboxes.map { it.email.lowercase() }.toSet()
                        val target = composeReplyTarget ?: threads.getOrNull(selectedThread)?.messages?.lastOrNull()
                        target?.let { message ->
                            val senderEmail = message.email.lowercase()
                            val isOwnSender = senderEmail in own
                            val replyTargets = if (isOwnSender) {
                                message.toRecipients.filter { it.isNotBlank() && it.lowercase() !in own }
                            } else {
                                message.replyToRecipients.ifEmpty { listOf(message.email) }
                            }
                            val toKeys = (replyTargets + message.toRecipients).filter { it.isNotBlank() && it.lowercase() !in own }
                                .map { it.lowercase() }.toSet()
                            message.ccRecipients.filter { it.isNotBlank() && it.lowercase() !in own && it.lowercase() !in toKeys }
                                .distinctBy { it.lowercase() }
                        }.orEmpty()
                    } else emptyList(),
                    initialSubject = if (composeMode != ComposeMode.New) threads.getOrNull(selectedThread)?.subject.orEmpty() else "",
                    quote = if (composeMode != ComposeMode.New) {
                        val target = composeReplyTarget ?: threads.getOrNull(selectedThread)?.messages?.lastOrNull()
                        target?.let { QuoteNode(it) }
                    } else null,
                    onModeChange = { composeMode = it },
                    onHeaderScrolledChange = { composeHeaderScrolled = it },
                    onBack = { back() },
                    onSend = { to, cc, bcc, subject, body, quote, attachmentIds, draftId, bodyHtml ->
                        if (!sendBusy) {
                            // Validate email addresses
                            val recipients = to.split(",").map { it.trim() }.filter { it.isNotBlank() }
                            val ccRecipients = cc.split(",").map { it.trim() }.filter { it.isNotBlank() }
                            val bccRecipients = bcc.split(",").map { it.trim() }.filter { it.isNotBlank() }
                            val allRecipients = recipients + ccRecipients + bccRecipients
                            val invalidEmails = allRecipients.filter { !android.util.Patterns.EMAIL_ADDRESS.matcher(it).matches() }
                            if (invalidEmails.isNotEmpty()) {
                                authError = "Invalid email address(es): ${invalidEmails.joinToString(", ")}"
                                return@ComposeScreen
                            }
                            
                            sendBusy = true
                            val senderId = composeSenderId.ifBlank {
                                mailboxes.firstOrNull { it.primary }?.id ?: mailboxes.firstOrNull()?.id.orEmpty()
                            }
                            val sendThreadId = if (composeMode == ComposeMode.Reply || composeMode == ComposeMode.ReplyAll) {
                                threads.getOrNull(selectedThread)?.id
                            } else selectedDraft?.optString("thread_id")?.takeIf { it.isNotBlank() }
                            val sendBodyText = body + (quote?.let { "\n\n" + quoteAsPlainText(it, composeMode, threads.getOrNull(selectedThread)?.subject.orEmpty()) } ?: "")
                            // Return immediately; delivery continues in the background.
                            // A failed send leaves the auto-saved draft in Drafts.
                            back()
                            scope.launch {
                            runCatching {
                                withContext(Dispatchers.IO) {
                                    MailApi.send(context, senderId, recipients, subject, sendBodyText,
                                        sendThreadId, ccRecipients, bccRecipients,
                                        bodyHtml, attachmentIds, draftId)
                                }
                            }.onSuccess {
                                selectedDraft = null
                                if (selectedFolder != "Drafts") {
                                    runCatching {
                                        withContext(Dispatchers.IO) {
                                            val folderKey = when (selectedFolder) {
                                                "Starred" -> "starred"
                                                "Important" -> "important"
                                                "Sent" -> "sent"
                                                "Trash" -> "trash"
                                                "Spam" -> "spam"
                                                "Archive" -> "archive"
                                                else -> "inbox"
                                            }
                                            val result = MailApi.threads(context, folderKey, mailboxId = selectedMailboxId)
                                            val rows = result.optJSONArray("threads") ?: JSONArray()
                                            buildList { for (i in 0 until rows.length()) rows.optJSONObject(i)?.let { add(mailThreadFromSummary(it)) } }
                                        }
                                    }.onSuccess { threads = it }
                                }
                            }.onFailure {
                                snackbarHostState.showSnackbar(it.message ?: "Unable to send message")
                            }
                            sendBusy = false
                            }
                        }
                    }
                )
            }
            SnackbarHost(hostState = snackbarHostState, modifier = Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
            }
            }
        }
        }
    }

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun InboxScreen(
    threads: List<MailThread>,
    loading: Boolean,
    selectedFolder: String,
    onFolderChange: (String) -> Unit,
    onOpen: (Int) -> Unit,
    onCompose: () -> Unit,
    profileName: String,
    searchQuery: String,
    onSearchChange: (String) -> Unit,
    themeModeLabel: String,
    themeActionLabel: String,
    onToggleTheme: () -> Unit,
    workerConnected: Boolean,
    primaryEmail: String,
    activeMailbox: ApiMailbox?,
    mailboxes: List<ApiMailbox>,
    onMailboxSelect: (String) -> Unit,
    onBulkArchive: (List<String>) -> Unit,
    onBulkDelete: (List<String>) -> Unit,
    onBulkMarkUnread: (List<String>) -> Unit,
    onBulkStar: (List<String>) -> Unit,
    onBulkNotImportant: (List<String>) -> Unit,
    onBulkMove: (List<String>, String) -> Unit,
    onBulkReportSpam: (List<String>) -> Unit,
    onBulkNotSpam: (List<String>) -> Unit,
    refreshing: Boolean,
    onRefresh: () -> Unit,
    onSignOut: () -> Unit,
    onChangePassword: (String, String) -> Unit
) {
    var selected by remember { mutableStateOf(setOf<Int>()) }
    var selectionMoreOpen by remember { mutableStateOf(false) }
    var accountOpen by remember { mutableStateOf(false) }
    var changePasswordOpen by remember { mutableStateOf(false) }
    val drawerState = rememberDrawerState(initialValue = DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val folders = listOf("Inbox", "Starred", "Important", "Sent", "Drafts", "Archive", "Spam", "Trash")
    LaunchedEffect(searchQuery, selectedFolder, activeMailbox?.id, threads) { selected = emptySet() }

    val visibleThreads = threads.mapIndexed { index, thread -> index to thread }.filter { (_, thread) ->
        val inFolder = when (selectedFolder) {
            "Starred" -> thread.starred
            "Important" -> thread.important
            else -> true
        }
        inFolder && (selectedFolder != "Drafts" || searchQuery.isBlank() ||
            thread.sender.contains(searchQuery, true) || thread.subject.contains(searchQuery, true) ||
            thread.snippet.contains(searchQuery, true))
    }
    val folderListState = rememberLazyListState()
    var composeFabExpanded by remember { mutableStateOf(true) }
    var previousScrollPosition by remember { mutableStateOf(0 to 0) }
    LaunchedEffect(folderListState) {
        snapshotFlow { folderListState.firstVisibleItemIndex to folderListState.firstVisibleItemScrollOffset }
            .collect { position ->
                val previous = previousScrollPosition
                when {
                    position.first > previous.first || (position.first == previous.first && position.second > previous.second) -> composeFabExpanded = false
                    position.first < previous.first || (position.first == previous.first && position.second < previous.second) -> composeFabExpanded = true
                }
                if (position.first == 0 && position.second == 0) composeFabExpanded = true
                previousScrollPosition = position
            }
    }
    LaunchedEffect(selectedFolder, searchQuery, activeMailbox?.id) {
        folderListState.scrollToItem(0)
        composeFabExpanded = true
        previousScrollPosition = 0 to 0
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(
                modifier = Modifier.fillMaxHeight().fillMaxWidth(0.75f),
                drawerContainerColor = MaterialTheme.colorScheme.background,
                drawerContentColor = MaterialTheme.colorScheme.onSurface
            ) {
                Text("Mail", modifier = Modifier.padding(start = 24.dp, top = 28.dp, bottom = 18.dp),
                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                folders.forEach { folder ->
                    val icon = when (folder) {
                        "Starred" -> Icons.Default.Star
                        "Important" -> Icons.Default.LabelImportant
                        "Sent" -> Icons.Default.Send
                        "Drafts" -> Icons.Default.Edit
                        "Archive" -> Icons.Default.Archive
                        "Spam" -> Icons.Default.LabelImportant
                        "Trash" -> Icons.Default.DeleteOutline
                        else -> Icons.Default.Inbox
                    }
                    NavigationDrawerItem(
                        icon = { Icon(icon, contentDescription = null) },
                        label = { Text(folder) },
                        selected = selectedFolder == folder,
                        onClick = {
                            onFolderChange(folder)
                            selected = emptySet()
                            scope.launch { drawerState.close() }
                        },
                        modifier = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding),
                        colors = NavigationDrawerItemDefaults.colors(
                            selectedContainerColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.10f)
                                .compositeOver(MaterialTheme.colorScheme.background),
                            unselectedContainerColor = Color.Transparent,
                            selectedIconColor = MaterialTheme.colorScheme.primary,
                            selectedTextColor = MaterialTheme.colorScheme.onSurface,
                            unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            unselectedTextColor = MaterialTheme.colorScheme.onSurface
                        )
                    )
                }
            }
        }
    ) {
        Box(Modifier.fillMaxSize().navigationBarsPadding()) {
            Column(Modifier.fillMaxSize()) {
                Row(
                    Modifier.fillMaxWidth().widthIn(max = 720.dp)
                        .align(Alignment.CenterHorizontally)
                        .height(72.dp).padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (selected.isNotEmpty()) {
                        IconButton(onClick = { selected = emptySet() }) {
                            Icon(Icons.Default.Close, contentDescription = "Exit selection")
                        }
                        Text(
                            "${selected.size} selected",
                            modifier = Modifier.weight(1f),
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        val selectedIds = selected.mapNotNull {
                            threads.getOrNull(it)?.id?.takeUnless { id -> id.startsWith("draft:") }
                        }
                        IconButton(
                            onClick = {
                                onBulkArchive(selectedIds)
                                selected = emptySet()
                            },
                            enabled = selectedIds.isNotEmpty()
                        ) {
                            Icon(
                                if (selectedFolder == "Archive") Icons.Default.Unarchive else Icons.Default.Archive,
                                contentDescription = if (selectedFolder == "Archive") "Move to inbox" else "Archive"
                            )
                        }
                        IconButton(
                            onClick = {
                                onBulkMarkUnread(selectedIds)
                                selected = emptySet()
                            },
                            enabled = selectedIds.isNotEmpty()
                        ) {
                            Icon(Icons.Default.MarkEmailUnread, contentDescription = "Mark unread")
                        }
                        IconButton(
                            onClick = {
                                onBulkDelete(selectedIds)
                                selected = emptySet()
                            },
                            enabled = selectedIds.isNotEmpty()
                        ) {
                            Icon(Icons.Default.DeleteOutline, contentDescription = "Delete")
                        }
                        Box {
                            IconButton(onClick = { selectionMoreOpen = true }) {
                                Icon(Icons.Default.MoreVert, contentDescription = "More selection options")
                            }
                            DropdownMenu(
                                expanded = selectionMoreOpen,
                                onDismissRequest = { selectionMoreOpen = false }
                            ) {
                                var moveMenuOpen by remember { mutableStateOf(false) }
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.move_to)) },
                                    leadingIcon = { Icon(Icons.Default.Archive, contentDescription = null) },
                                    trailingIcon = { Icon(Icons.Default.ChevronRight, contentDescription = null) },
                                    onClick = { moveMenuOpen = true }
                                )
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.add_star)) },
                                    leadingIcon = { Icon(Icons.Default.StarBorder, contentDescription = null) },
                                    onClick = {
                                        onBulkStar(selectedIds)
                                        selected = emptySet()
                                        selectionMoreOpen = false
                                    }
                                )
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.mark_as_not_important)) },
                                    leadingIcon = { Icon(Icons.Default.LabelImportant, contentDescription = null) },
                                    onClick = {
                                        onBulkNotImportant(selectedIds)
                                        selected = emptySet()
                                        selectionMoreOpen = false
                                    }
                                )
                                if (selectedFolder == "Spam") {
                                    DropdownMenuItem(
                                        text = { Text(stringResource(R.string.not_spam)) },
                                        leadingIcon = { Icon(Icons.Default.Inbox, contentDescription = null) },
                                        onClick = {
                                            onBulkNotSpam(selectedIds)
                                            selected = emptySet()
                                            selectionMoreOpen = false
                                        }
                                    )
                                } else {
                                    DropdownMenuItem(
                                        text = { Text(stringResource(R.string.report_spam)) },
                                        leadingIcon = { Icon(Icons.Default.Report, contentDescription = null) },
                                        onClick = {
                                            onBulkReportSpam(selectedIds)
                                            selected = emptySet()
                                            selectionMoreOpen = false
                                        }
                                    )
                                }
                                DropdownMenu(
                                    expanded = moveMenuOpen,
                                    onDismissRequest = { moveMenuOpen = false }
                                ) {
                                    listOf("Inbox" to "inbox", "Archive" to "archive", "Spam" to "spam", "Trash" to "trash").forEach { (label, key) ->
                                        DropdownMenuItem(
                                            text = { Text(label) },
                                            onClick = {
                                                onBulkMove(selectedIds, key)
                                                selected = emptySet()
                                                moveMenuOpen = false
                                                selectionMoreOpen = false
                                            }
                                        )
                                    }
                                }
                            }
                        }
                    } else {
                        IconButton(onClick = { scope.launch { drawerState.open() } }) {
                            Icon(Icons.Default.Menu, contentDescription = "Open folders")
                        }
                        Box(
                            Modifier.weight(1f).height(56.dp)
                                .clip(RoundedCornerShape(28.dp))
                                .background(MaterialTheme.colorScheme.surfaceVariant)
                                .padding(horizontal = 16.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            BasicTextField(
                                value = searchQuery,
                                onValueChange = onSearchChange,
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodyLarge.copy(
                                    color = MaterialTheme.colorScheme.onSurface,
                                    textAlign = TextAlign.Center
                                ),
                                decorationBox = { inner ->
                                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                                        if (searchQuery.isEmpty()) Text(
                                            "Search in emails",
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            textAlign = TextAlign.Center
                                        )
                                        inner()
                                    }
                                }
                            )
                        }
                        IconButton(onClick = { accountOpen = true }) {
                            Avatar(profileName.ifBlank { primaryEmail }, MaterialTheme.colorScheme.primary, 32,
                                email = activeMailbox?.email ?: primaryEmail)
                        }
                    }
                    if (accountOpen) {
                        androidx.compose.ui.window.Dialog(onDismissRequest = { accountOpen = false }) {
                            Surface(
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(24.dp),
                                color = MaterialTheme.colorScheme.surface,
                                tonalElevation = 6.dp
                            ) {
                                Column(Modifier.padding(20.dp).verticalScroll(rememberScrollState())) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            if (activeMailbox == null && mailboxes.isNotEmpty()) "All mailboxes"
                                            else activeMailbox?.email?.substringAfter("@") ?: primaryEmail.substringAfter("@"),
                                            Modifier.weight(1f),
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                        IconButton(onClick = { accountOpen = false }, modifier = Modifier.size(32.dp)) {
                                            Icon(Icons.Default.Close, contentDescription = "Close account")
                                        }
                                    }
                                    Row(
                                        Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 16.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Avatar(activeMailbox?.name?.ifBlank { profileName } ?: profileName,
                                            MaterialTheme.colorScheme.primary, 48,
                                            email = activeMailbox?.email ?: primaryEmail)
                                        Column(Modifier.padding(start = 14.dp).weight(1f)) {
                                            Text(activeMailbox?.name?.ifBlank { profileName } ?: profileName,
                                                fontSize = 16.sp, fontWeight = FontWeight.Medium,
                                                color = MaterialTheme.colorScheme.onSurface)
                                            Text(if (activeMailbox == null && mailboxes.isNotEmpty()) "All mailboxes"
                                                else activeMailbox?.email ?: primaryEmail,
                                                fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            if (primaryEmail.isNotBlank() && primaryEmail != activeMailbox?.email) {
                                                Text("Account: $primaryEmail", fontSize = 11.sp,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            }
                                        }
                                    }
                                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                    Text("Switch sender alias", Modifier.padding(top = 14.dp, bottom = 6.dp),
                                        fontSize = 14.sp, fontWeight = FontWeight.Medium)
                                    Row(
                                        Modifier.fillMaxWidth()
                                            .clip(RoundedCornerShape(12.dp))
                                            .clickable {
                                                onMailboxSelect("")
                                                accountOpen = false
                                            }
                                            .padding(horizontal = 10.dp, vertical = 11.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(Modifier.weight(1f)) {
                                            Text("All mailboxes", fontSize = 14.sp,
                                                color = MaterialTheme.colorScheme.onSurface)
                                            Text("Combined inbox", fontSize = 12.sp,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                        if (activeMailbox == null && mailboxes.isNotEmpty()) {
                                            Icon(Icons.Default.Check, contentDescription = "Active view",
                                                tint = MaterialTheme.colorScheme.primary)
                                        }
                                    }
                                    mailboxes.forEach { mailbox ->
                                        Row(
                                            Modifier.fillMaxWidth()
                                                .clip(RoundedCornerShape(12.dp))
                                                .clickable {
                                                    onMailboxSelect(mailbox.id)
                                                    accountOpen = false
                                                }
                                                .padding(horizontal = 10.dp, vertical = 11.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Column(Modifier.weight(1f)) {
                                                Text(mailbox.name, fontSize = 14.sp,
                                                    color = MaterialTheme.colorScheme.onSurface)
                                                Text(mailbox.email, fontSize = 12.sp,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            }
                                            if (mailbox.id == activeMailbox?.id) {
                                                Icon(Icons.Default.Check, contentDescription = "Active sender",
                                                    tint = MaterialTheme.colorScheme.primary)
                                            }
                                        }
                                    }
                                    HorizontalDivider(Modifier.padding(top = 8.dp),
                                        color = MaterialTheme.colorScheme.outlineVariant)
                                    Row(
                                        Modifier.fillMaxWidth().padding(top = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(Modifier.size(8.dp).clip(CircleShape)
                                            .background(if (workerConnected) Color(0xFF2E9D61) else MaterialTheme.colorScheme.error))
                                        Text(if (workerConnected) "Worker connected" else "Worker unavailable · cached data",
                                            Modifier.padding(start = 8.dp).weight(1f),
                                            fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Column(Modifier.weight(1f)) {
                                            Text(themeModeLabel, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurface)
                                            Text(if (themeActionLabel == "Use system theme") "Manual override active" else "Following Android setting",
                                                fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                        TextButton(onClick = onToggleTheme) { Text(themeActionLabel) }
                                    }
                                    TextButton(
                                        onClick = { accountOpen = false; changePasswordOpen = true },
                                        modifier = Modifier.fillMaxWidth().padding(top = 4.dp)
                                    ) {
                                        Text("Change password", color = MaterialTheme.colorScheme.onSurface)
                                    }
                                    TextButton(
                                        onClick = { accountOpen = false; onSignOut() },
                                        modifier = Modifier.fillMaxWidth().padding(top = 4.dp)
                                    ) {
                                        Text("Sign out", color = MaterialTheme.colorScheme.onSurface)
                                    }
                                }
                            }
                        }
                    }
                }
                if (changePasswordOpen) {
                    ChangePasswordDialog(
                        email = primaryEmail,
                        busy = false,
                        error = "",
                        onDismiss = { changePasswordOpen = false },
                        onSubmit = { setupKey, newPassword ->
                            changePasswordOpen = false
                            onChangePassword(setupKey, newPassword)
                        }
                    )
                }
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(selectedFolder.uppercase(), style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, letterSpacing = 1.sp)
                    if (loading) {
                        Spacer(Modifier.width(10.dp))
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                }
                PullToRefreshBox(
                    modifier = Modifier.weight(1f),
                    isRefreshing = refreshing,
                    onRefresh = onRefresh
                ) {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                    state = folderListState
                ) {
                    itemsIndexed(visibleThreads) { itemIndex, indexedThread ->
                        val index = indexedThread.first
                        val thread = indexedThread.second
                        val isSelected = index in selected
                        val swipeAllowed = thread.id?.startsWith("draft:") != true && selected.isEmpty()
                        var swipeOffset by remember(thread.id) { mutableFloatStateOf(0f) }
                        val revealDistance = with(androidx.compose.ui.platform.LocalDensity.current) { 76.dp.toPx() }
                        val animatedSwipeOffset by animateFloatAsState(swipeOffset, label = "folderTileSwipe")
                        val archiveIconRotation by animateFloatAsState(
                            if (swipeOffset == 0f) 0f else 360f,
                            label = "folderArchiveIcon"
                        )
                        val swipeLabel = if (selectedFolder == "Archive") "Restore to inbox" else "Archive"
                        val tileShape = when {
                            visibleThreads.size == 1 -> RoundedCornerShape(16.dp)
                            itemIndex == 0 -> RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)
                            itemIndex == visibleThreads.lastIndex -> RoundedCornerShape(bottomStart = 16.dp, bottomEnd = 16.dp)
                            else -> RoundedCornerShape(0.dp)
                        }
                        // Opaque composite keeps the original tinted-card look without
                        // letting the swipe pill bleed through the tile.
                        val tileColor by animateColorAsState(
                            targetValue = MaterialTheme.colorScheme.primary
                                .copy(alpha = if (isSelected) 0.36f else 0.18f)
                                .compositeOver(MaterialTheme.colorScheme.background),
                            label = "mailTileSelection"
                        )
                        var tileHeightPx by remember(thread.id) { mutableIntStateOf(0) }
                        val density = androidx.compose.ui.platform.LocalDensity.current
                        Column(Modifier.fillMaxWidth()) {
                            Box(Modifier.fillMaxWidth()) {
                                // Full-height action pill matching the tile, revealed as it slides.
                                if (swipeAllowed && swipeOffset != 0f && tileHeightPx > 0) {
                                    val pillWidth = (kotlin.math.abs(animatedSwipeOffset) / density.density).dp
                                    val pillHeight = (tileHeightPx / density.density).dp
                                    Box(
                                        Modifier.align(if (swipeOffset > 0f) Alignment.CenterStart else Alignment.CenterEnd)
                                            .width(pillWidth)
                                            .height(pillHeight)
                                            .clip(tileShape)
                                            .background(MaterialTheme.colorScheme.primary),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            if (selectedFolder == "Archive") Icons.Default.Unarchive else Icons.Default.Archive,
                                            contentDescription = swipeLabel,
                                            tint = MaterialTheme.colorScheme.onPrimary,
                                            modifier = Modifier.size(24.dp).graphicsLayer { rotationZ = archiveIconRotation }
                                        )
                                    }
                                }
                                Row(
                                Modifier.fillMaxWidth()
                                    .graphicsLayer { translationX = animatedSwipeOffset }
                                    .pointerInput(thread.id, swipeAllowed, revealDistance) {
                                        detectHorizontalDragGestures(
                                            onHorizontalDrag = { change, dragAmount ->
                                                if (swipeAllowed) {
                                                    change.consume()
                                                    swipeOffset = (swipeOffset + dragAmount)
                                                        .coerceIn(-revealDistance * 2.5f, revealDistance * 2.5f)
                                                    if (kotlin.math.abs(swipeOffset) > revealDistance * 1.8f) {
                                                        val id = thread.id
                                                        if (id != null) onBulkArchive(listOf(id))
                                                        swipeOffset = 0f
                                                    }
                                                }
                                            },
                                            onDragEnd = {
                                                if (kotlin.math.abs(swipeOffset) > revealDistance * 1.3f) {
                                                    val id = thread.id
                                                    if (id != null) onBulkArchive(listOf(id))
                                                    swipeOffset = 0f
                                                } else if (kotlin.math.abs(swipeOffset) > revealDistance * 0.45f) {
                                                    swipeOffset = kotlin.math.sign(swipeOffset) * revealDistance
                                                } else {
                                                	swipeOffset = 0f
                                                }
                                            },
                                            onDragCancel = { swipeOffset = 0f }
                                        )
                                    }
                                    .onSizeChanged { tileHeightPx = it.height }
                                    .clip(tileShape).background(tileColor)
                                    .combinedClickable(
                                        onClick = {
                                            if (selected.isNotEmpty()) {
                                                selected = if (isSelected) selected - index else selected + index
                                            } else onOpen(index)
                                        },
                                        onLongClick = {
                                            selected = if (isSelected) selected - index else selected + index
                                        }
                                    )
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.Top
                                ) {
                                Avatar(thread.sender, thread.avatar, 42, isSelected, email = thread.senderEmail)
                                Spacer(Modifier.width(14.dp))
                                Column(Modifier.weight(1f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(thread.sender, Modifier.weight(1f), fontSize = 15.sp,
                                            fontWeight = if (thread.unread) FontWeight.Bold else FontWeight.Normal,
                                            color = MaterialTheme.colorScheme.onSurface,
                                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(thread.time, fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Text(thread.subject, fontSize = 14.sp,
                                        fontWeight = if (thread.unread) FontWeight.Bold else FontWeight.Normal,
                                        color = MaterialTheme.colorScheme.onSurface,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(thread.snippet, Modifier.weight(1f), fontSize = 13.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Icon(
                                            if (thread.starred) Icons.Default.Star else Icons.Default.StarBorder,
                                            contentDescription = "Star",
                                            tint = if (thread.starred) MaterialTheme.colorScheme.primary
                                                else MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                }
                                }
                            }
                            if (itemIndex < visibleThreads.lastIndex) Spacer(Modifier.height(4.dp))
                        }
                    }
                }
                }
            }
            AnimatedContent(
                targetState = composeFabExpanded,
                modifier = Modifier.align(Alignment.BottomEnd).padding(end = 18.dp, bottom = 86.dp),
                label = "composeFabSize"
            ) { expanded ->
                if (expanded) {
                    ExtendedFloatingActionButton(
                        onClick = onCompose,
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary
                    ) {
                        Icon(Icons.Default.Edit, contentDescription = null)
                        Spacer(Modifier.width(10.dp))
                        Text(stringResource(R.string.compose))
                    }
                } else {
                    FloatingActionButton(
                        onClick = onCompose,
                        modifier = Modifier.size(56.dp),
                        shape = RoundedCornerShape(16.dp),
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary
                    ) {
                        Icon(Icons.Default.Edit, contentDescription = "Compose")
                    }
                }
            }
        }
    }
}
private fun emailHtmlDocument(source: String, dark: Boolean, compose: Boolean = false, quoteControls: Boolean = true): String {
    val sanitizedSource = sanitizeEmailFragment(source)
    val body = sanitizedSource
    val emailDark = dark
    val foreground = if (emailDark) "#e3e3e3" else "#202124"
    val colorScheme = if (emailDark) "dark" else "light"
    val quotesCollapsed = body
    val enhancementScript = emailViewerEnhancementScript(emailDark, compose, quoteControls)
    val scriptNonce = java.util.UUID.randomUUID().toString().replace("-", "")
    val contentSecurityPolicy = "default-src 'none'; img-src https: http: data: cid:; style-src 'unsafe-inline' https: http:; font-src https: data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; script-src 'nonce-$scriptNonce'"
    val bodyPadding = if (compose) "0" else "12px"
    return """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="$colorScheme"><meta http-equiv="Content-Security-Policy" content="$contentSecurityPolicy"><style>
        html,body{width:100%;min-width:0;min-height:100%;margin:0;background:transparent!important;color:$foreground;font:14px/1.55 system-ui,-apple-system,Arial,sans-serif;overflow-wrap:anywhere;color-scheme:$colorScheme;overflow-x:hidden}
        body{width:100%;min-width:0;padding:$bodyPadding;overflow-x:hidden}#hpsa-email-root{display:block;width:100%;min-width:0;max-width:100%;overflow-wrap:anywhere}*,*::before,*::after{box-sizing:border-box;max-width:100%;min-width:0}img,video,svg{max-width:100%!important;height:auto!important}[data-hpsa-sig-outer],[data-hpsa-sig-outer] *{max-width:none!important;min-width:0!important}table{max-width:100%!important;min-width:0!important;border-collapse:collapse}td,th{min-width:0!important;max-width:100%!important;overflow-wrap:anywhere;word-break:break-word}pre{max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}[width]{max-width:100%!important}
        a{overflow-wrap:anywhere}#hpsa-email-root[data-theme="dark"] img.email-dark-logo{filter:brightness(0) invert(1)!important}#hpsa-email-root[data-theme="dark"] .hpsa-light-bg-default-text{color:#202124!important}#hpsa-email-root[data-theme="dark"] .hpsa-no-bg-light-text{color:#e3e3e3!important}.hpsa-native-quote-level{display:block;width:100%;margin:0;padding:0}.hpsa-native-quote-level>.hpsa-quote-attribution{display:block;margin:0;padding:0;font:14px/20px system-ui,-apple-system,Arial,sans-serif}.hpsa-native-quote-level>blockquote{margin:0 0 4px 0!important;padding:0 0 0 9px!important;border-left:1px solid #9aa0a6!important;overflow-wrap:anywhere}blockquote{max-width:100%;margin-left:0!important;padding-left:9px!important;border-left:1px solid #9aa0a6!important;overflow-wrap:anywhere}.gmail_quote_container,.hpsa-quote-container,.gmail_quote,.yahoo_quoted,.protonmail_quote,blockquote,.gmail_quote_container *,.hpsa-quote-container *,.gmail_quote *,.yahoo_quoted *,.protonmail_quote *,blockquote *{font-size:inherit!important}.gmail_quote_container,.hpsa-quote-container,.gmail_quote,.yahoo_quoted,.protonmail_quote,blockquote,.gmail_quote_container *,.hpsa-quote-container *,.gmail_quote *,.yahoo_quoted *,.protonmail_quote *,blockquote *{color:inherit!important}.gmail_quote_container a,.hpsa-quote-container a,.gmail_quote a,.yahoo_quoted a,.protonmail_quote a,blockquote a{color:${if (emailDark) "#8ab4f8" else "#1a73e8"}!important}.hpsa-quote-toggle{display:inline-block;max-width:100%;margin:0;padding:0 8px;border:1px solid rgba(128,134,139,.45);border-radius:12px;background:transparent;color:${if (emailDark) "#c4c7c5" else "#444746"};font:inherit;font-size:12px;line-height:1.5;vertical-align:baseline;cursor:pointer}.hpsa-quote-toggle[data-compose="true"]{padding:1px 8px}.hpsa-quote-toggle[data-compose="false"]{display:block;width:100%;margin:4px 0;padding:0;border:0;border-radius:0;background:transparent;color:${if (emailDark) "#8ab4f8" else "#1a73e8"};font-size:13px;line-height:1.5;text-align:left;cursor:pointer}.hpsa-quoted-content[hidden],[hidden]{display:none!important}${if (compose) "#hpsa-email-root{font-size:16px!important}#hpsa-email-root *{font-size:inherit!important}" else ""}
    </style></head><body><div id="hpsa-email-root">$quotesCollapsed</div><script nonce="$scriptNonce">$enhancementScript</script></body></html>"""
}

private fun openEmailLink(context: android.content.Context, value: String): Boolean {
    if (value.startsWith("#")) return false
    val safeValue = value.trim().let { if (it.startsWith("www.", true)) "https://$it" else it }
    val uri = runCatching { android.net.Uri.parse(safeValue) }.getOrNull() ?: return true
    if (uri.scheme.equals("data", true) && uri.fragment != null) return false
    if (uri.scheme?.lowercase() !in setOf("http", "https", "mailto", "tel")) return true
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
    return true
}

@Composable
private fun EmailHtmlBody(html: String, dark: Boolean, compose: Boolean = false, quoteControls: Boolean = true) {
    val document = remember(html, dark, compose, quoteControls) { emailHtmlDocument(html, dark, compose, quoteControls) }
    // Compose must own the WebView's measured height. Updating only the native
    // LayoutParams can leave AndroidView measured at its original 120dp height.
    val contentHeightDp = remember(document) { mutableIntStateOf(120) }
    AndroidView(
        modifier = Modifier.fillMaxWidth().height(contentHeightDp.intValue.dp),
        factory = { context ->
            WebView(context).apply {
                setBackgroundColor(android.graphics.Color.TRANSPARENT)
                layoutParams = android.view.ViewGroup.LayoutParams(
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                    (120 * resources.displayMetrics.density).toInt()
                )
                // The only executable script is our nonce-protected viewer helper;
                // message-provided scripts are removed by sanitizeEmailFragment.
                settings.javaScriptEnabled = true
                settings.useWideViewPort = true
                settings.loadWithOverviewMode = false
                settings.textZoom = 100
                addJavascriptInterface(object {
                    @android.webkit.JavascriptInterface
                    fun onContentHeightChanged(cssHeight: Float) {
                        post {
                            if (!cssHeight.isFinite() || cssHeight <= 0f) return@post
                            // With the device-width viewport, WebView CSS pixels map to dp.
                            // Updating Compose state forces AndroidView to be remeasured.
                            val targetHeightDp = cssHeight.toInt().coerceIn(120, 100000)
                            if (contentHeightDp.intValue != targetHeightDp) {
                                contentHeightDp.intValue = targetHeightDp
                            }
                        }
                    }
                }, "HpsaEmailSize")
                settings.domStorageEnabled = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.setSupportMultipleWindows(false)
                settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                    settings.safeBrowsingEnabled = true
                }
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                    settings.forceDark = android.webkit.WebSettings.FORCE_DARK_OFF
                }
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String) {
                        super.onPageFinished(view, url)
                        view.evaluateJavascript(
                            """
                            (function() {
                              const report = function() {
                                const root = document.getElementById('hpsa-email-root') || document.body;
                                const height = Math.max(
                                  document.documentElement ? document.documentElement.scrollHeight : 0,
                                  document.body ? document.body.scrollHeight : 0,
                                  root ? root.scrollHeight : 0,
                                  root ? root.getBoundingClientRect().height : 0
                                );
                                if (window.HpsaEmailSize && height > 0) {
                                  window.HpsaEmailSize.onContentHeightChanged(height);
                                }
                              };
                              if (window.__hpsaSizeObserver) window.__hpsaSizeObserver.disconnect();
                              window.__hpsaSizeObserver = new ResizeObserver(report);
                              window.__hpsaSizeObserver.observe(document.documentElement);
                              if (document.body) window.__hpsaSizeObserver.observe(document.body);
                              const root = document.getElementById('hpsa-email-root');
                              if (root) window.__hpsaSizeObserver.observe(root);
                              document.querySelectorAll('img, video').forEach(function(el) {
                                el.addEventListener('load', report);
                                el.addEventListener('error', report);
                              });
                              if (document.fonts && document.fonts.ready) {
                                document.fonts.ready.then(report);
                              }
                              report();
                              setTimeout(report, 100);
                              setTimeout(report, 500);
                              setTimeout(report, 1500);
                            })();
                            """.trimIndent(),
                            null
                        )
                    }

                    @Suppress("DEPRECATION")
                    override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean =
                        openEmailLink(context, url)

                    override fun shouldOverrideUrlLoading(
                        view: WebView,
                        request: android.webkit.WebResourceRequest
                    ): Boolean {
                        return openEmailLink(context, request.url.toString())
                    }
                }
                loadDataWithBaseURL(null, document, "text/html", "UTF-8", null)
            }
        },
        update = { view ->
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                view.settings.forceDark = android.webkit.WebSettings.FORCE_DARK_OFF
            }
            if (view.tag != document) {
                view.tag = document
                view.loadDataWithBaseURL(null, document, "text/html", "UTF-8", null)
            }
        },
        onRelease = { view ->
            view.stopLoading()
            view.loadUrl("about:blank")
            view.destroy()
        }
    )
}

@Composable
private fun ThreadScreen(
    thread: MailThread,
    onBack: () -> Unit,
    onToggleStar: () -> Unit,
    onToggleImportant: () -> Unit,
    onArchive: () -> Unit,
    onReply: (MailMessage?) -> Unit,
    onReplyAll: (MailMessage?) -> Unit,
    onForward: (MailMessage?) -> Unit,
    onDelete: () -> Unit,
    onMarkUnread: () -> Unit,
    onMarkSpam: () -> Unit,
    onDownloadAttachment: (MailAttachment) -> Unit
) {
    // Thread messages are returned oldest-to-newest; expand the newest message.
    val initiallyExpanded = remember(thread) {
        thread.messages.indices.lastOrNull()?.let { setOf(it) } ?: emptySet()
    }
    var expanded by remember(thread) { mutableStateOf(initiallyExpanded) }
    val dark = MaterialTheme.colorScheme.background == Color.Black
    val quotedLabelColor = if (dark) Color(0xFFC4C7C5) else Color(0xFF444746)
    Column(Modifier.fillMaxSize().navigationBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().height(72.dp).background(MaterialTheme.colorScheme.surface).padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) { Icon(Icons.Default.ArrowBack, contentDescription = "Back") }
            Spacer(Modifier.weight(1f))
            IconButton(onClick = onToggleImportant) {
                Icon(Icons.Default.LabelImportant, contentDescription = "Important",
                    tint = if (thread.important) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            IconButton(onClick = onArchive) {
                Icon(if (thread.archived) Icons.Default.Unarchive else Icons.Default.Archive,
                    contentDescription = if (thread.archived) "Move to inbox" else "Archive thread")
            }
            IconButton(onClick = onMarkUnread) { Icon(Icons.Default.MarkEmailUnread, contentDescription = "Mark unread") }
            IconButton(onClick = onMarkSpam) { Icon(Icons.Default.Report, contentDescription = "Mark as spam") }
            IconButton(onClick = onDelete) { Icon(Icons.Default.Delete, contentDescription = "Delete thread") }
        }
        Row(Modifier.fillMaxWidth().padding(start = 18.dp, end = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.Top) {
            Text(thread.subject, Modifier.weight(1f), fontSize = 21.sp, lineHeight = 27.sp, color = MaterialTheme.colorScheme.onSurface)
            IconButton(onClick = onToggleStar) {
                Icon(if (thread.starred) Icons.Default.Star else Icons.Default.StarBorder,
                    contentDescription = "Star thread",
                    tint = if (thread.starred) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        LazyColumn(Modifier.weight(1f).padding(horizontal = 16.dp)) {
            itemsIndexed(thread.messages) { index, message ->
                val isExpanded = index in expanded
                val tileShape = when {
                    thread.messages.size == 1 -> RoundedCornerShape(16.dp)
                    index == 0 -> RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)
                    index == thread.messages.lastIndex -> RoundedCornerShape(bottomStart = 16.dp, bottomEnd = 16.dp)
                    else -> RoundedCornerShape(0.dp)
                }
                var messageMenuExpanded by remember(message) { mutableStateOf(false) }
                Column(
                    Modifier.fillMaxWidth().clip(tileShape)
                        .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.10f))
                        .padding(horizontal = 14.dp, vertical = 12.dp)
                ) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                        Row(
                            Modifier.weight(1f).clickable {
                                expanded = if (isExpanded) expanded - index else expanded + index
                            },
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Avatar(message.sender, message.avatar, 38, email = message.email)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(message.sender, fontWeight = FontWeight.Medium,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(if (isExpanded) "to ${message.recipient}" else message.snippet,
                                    fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(message.time, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            IconButton(onClick = { onReply(message) }, modifier = Modifier.size(36.dp)) {
                                ReplyActionIcon(all = false, modifier = Modifier.size(20.dp))
                            }
                            Box {
                                IconButton(onClick = { messageMenuExpanded = true }, modifier = Modifier.size(36.dp)) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "More message actions", modifier = Modifier.size(20.dp))
                                }
                                DropdownMenu(expanded = messageMenuExpanded, onDismissRequest = { messageMenuExpanded = false }) {
                                    DropdownMenuItem(text = { Text(stringResource(R.string.reply_all)) }, leadingIcon = { ReplyActionIcon(all = true) },
                                        onClick = { messageMenuExpanded = false; onReplyAll(message) })
                                    DropdownMenuItem(text = { Text(stringResource(R.string.forward)) }, leadingIcon = { ReplyActionIcon(all = false, mirrored = true) },
                                        onClick = { messageMenuExpanded = false; onForward(message) })
                                }
                            }
                        }
                    }
                    if (isExpanded) {
                        val html = message.bodyHtml
                        if (!html.isNullOrBlank()) {
                            EmailHtmlBody(html, dark)
                        } else {
                            PlainMessageBody(message.body)
                        }
                        if (message.quoted != null && !message.bodyIncludesQuote) {
                            var showQuotedText by remember(message) { mutableStateOf(false) }
                            Spacer(Modifier.height(4.dp))
                            TextButton(
                                onClick = { showQuotedText = !showQuotedText },
                                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 2.dp),
                                modifier = Modifier.padding(start = 4.dp)
                            ) {
                                Text(if (showQuotedText) "Hide quoted text" else "Show quoted text",
                                    color = quotedLabelColor, fontSize = 13.sp)
                            }
                            if (showQuotedText) EmailHtmlBody(nestedQuoteChainAsHtml(message.quoted), MaterialTheme.colorScheme.background == Color.Black)
                        }
                        message.attachments.forEach { attachment ->
                            Row(
                                Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant)
                                    .clickable { onDownloadAttachment(attachment) }
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.AttachFile, contentDescription = null, modifier = Modifier.size(18.dp))
                                Column(Modifier.weight(1f).padding(start = 10.dp)) {
                                    Text(attachment.name, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${(attachment.size / 1024).coerceAtLeast(1)} KB", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Icon(Icons.Default.Download, contentDescription = "Download attachment", modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
            }
        }
        Row(
            Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedButton(onClick = { onReply(null) }, modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(28.dp), contentPadding = PaddingValues(vertical = 12.dp)) {
                ReplyActionIcon(all = false)
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.reply))
            }
            OutlinedButton(onClick = { onForward(null) }, modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(28.dp), contentPadding = PaddingValues(vertical = 12.dp)) {
                ReplyActionIcon(all = false, mirrored = true)
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.forward))
            }
        }
    }
}

@Composable
private fun ComposeScreen(
    mode: ComposeMode,
    draft: JSONObject? = null,
    mailboxes: List<ApiMailbox>,
    selectedMailboxId: String,
    threadId: String? = null,
    sending: Boolean = false,
    onMailboxChange: (String) -> Unit,
    initialTo: String,
    initialCc: List<String> = emptyList(),
    initialSubject: String,
    quote: QuoteNode?,
    onBack: () -> Unit,
    onModeChange: (ComposeMode) -> Unit,
    onHeaderScrolledChange: (Boolean) -> Unit,
    onSend: (String, String, String, String, String, QuoteNode?, List<String>, String, String) -> Unit
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val composeScope = rememberCoroutineScope()
    val draftId = remember(draft) { draft?.optString("id")?.takeIf { it.isNotBlank() } ?: java.util.UUID.randomUUID().toString() }
    var currentMode by remember { mutableStateOf(mode) }
    val selectedRecipients = remember(mode, initialTo, draft) { mutableStateListOf<Pair<String, String>>().apply {
        val savedTo = runCatching { JSONArray(draft?.optString("to_json") ?: "[]") }.getOrDefault(JSONArray())
        for (i in 0 until savedTo.length()) savedTo.optString(i).takeIf { it.isNotBlank() }?.let { add(it to it) }
        if (isEmpty() && initialTo.isNotBlank()) add(initialTo to initialTo)
    } }
    var recipientQuery by remember { mutableStateOf("") }
    var recipientPicking by remember { mutableStateOf(false) }
    var matchingContacts by remember { mutableStateOf<List<RecipientContact>>(emptyList()) }
    LaunchedEffect(recipientQuery) {
        if (recipientQuery.isBlank()) {
            matchingContacts = emptyList()
        } else {
            kotlinx.coroutines.delay(250)
            runCatching {
                withContext(Dispatchers.IO) {
                    val rows = MailApi.contacts(context, recipientQuery)
                    buildList {
                        for (i in 0 until rows.length()) {
                            val row = rows.optJSONObject(i) ?: continue
                            add(RecipientContact(row.optString("name"), row.optString("email")))
                        }
                    }
                }
            }.onSuccess { matchingContacts = it }
        }
    }
    val effectiveMailboxId = selectedMailboxId.ifBlank {
        mailboxes.firstOrNull { it.primary }?.id ?: mailboxes.firstOrNull()?.id.orEmpty()
    }
    val selectedMailbox = mailboxes.firstOrNull { it.id == effectiveMailboxId }
    val queryIsEmail = android.util.Patterns.EMAIL_ADDRESS.matcher(recipientQuery.trim()).matches()
    val canAddTypedAddress = queryIsEmail && !matchingContacts.any { it.email.equals(recipientQuery.trim(), true) } && !selectedRecipients.any { it.first.equals(recipientQuery.trim(), true) }
    var cc by remember(draft, mode, initialCc) {
        mutableStateOf(if (draft != null) jsonArrayStrings(draft.optString("cc_json")).joinToString(", ")
            else if (mode == ComposeMode.ReplyAll) initialCc.joinToString(", ") else "")
    }
    var bcc by remember(draft) { mutableStateOf(jsonArrayStrings(draft?.optString("bcc_json").orEmpty()).joinToString(", ")) }
    var showCc by remember(draft) { mutableStateOf(cc.isNotBlank()) }
    var showBcc by remember(draft) { mutableStateOf(bcc.isNotBlank()) }
    var subject by remember(mode, initialSubject, draft) {
        mutableStateOf(
            draft?.optString("subject")?.takeIf { it.isNotBlank() } ?: when (mode) {
                ComposeMode.Reply, ComposeMode.ReplyAll ->
                    if (initialSubject.startsWith("Re:", true)) initialSubject else "Re: $initialSubject"
                ComposeMode.Forward ->
                    if (initialSubject.startsWith("Fwd:", true)) initialSubject else "Fwd: $initialSubject"
                ComposeMode.New -> initialSubject
            }
        )
    }
    var body by remember(draft) { mutableStateOf(draft?.optString("body_text").orEmpty()) }
    var signatureHtml by remember(effectiveMailboxId) { mutableStateOf<String?>(null) }
    var uploadedAttachments by remember(draft) { mutableStateOf(draftAttachmentPairs(draft)) }

    // Fetch signature HTML whenever compose opens or the sender alias changes
    LaunchedEffect(effectiveMailboxId) {
        if (effectiveMailboxId.isNotBlank()) {
            signatureHtml = null
            runCatching {
                withContext(Dispatchers.IO) {
                    MailApi.signature(context, effectiveMailboxId)
                }
            }.onSuccess { signatureHtml = it }
        } else {
            signatureHtml = null
        }
    }

    var attachmentBusy by remember { mutableStateOf(false) }
    val maxAttachmentSize = 5 * 1024 * 1024 // 5MB per file
    val maxTotalAttachments = 20 * 1024 * 1024 // 20MB total
    val attachmentPicker = androidx.activity.compose.rememberLauncherForActivityResult(
        contract = androidx.activity.result.contract.ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            // Check file size before upload
            val fileSize = context.contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize } ?: 0L
            if (fileSize > maxAttachmentSize) {
                android.widget.Toast.makeText(context, "File too large. Maximum size is 5MB.", android.widget.Toast.LENGTH_LONG).show()
                return@rememberLauncherForActivityResult
            }
            val currentTotalSize = uploadedAttachments.sumOf { attachment ->
                // Estimate size from metadata if available, otherwise assume average
                attachment.first.toLongOrNull() ?: 1024L // Default 1KB estimate
            }
            if (currentTotalSize + fileSize > maxTotalAttachments) {
                android.widget.Toast.makeText(context, "Total attachment size exceeds 20MB limit.", android.widget.Toast.LENGTH_LONG).show()
                return@rememberLauncherForActivityResult
            }
            
            attachmentBusy = true
            composeScope.launch {
                runCatching { withContext(Dispatchers.IO) { MailApi.uploadAttachment(context, uri) } }
                    .onSuccess { uploadedAttachments = uploadedAttachments + (it.optString("id") to it.optString("name")) }
                    .onFailure { android.widget.Toast.makeText(context, it.message ?: "Attachment upload failed", android.widget.Toast.LENGTH_LONG).show() }
                attachmentBusy = false
            }
        }
    }
    var showQuote by remember { mutableStateOf(false) }
    var fromMenu by remember { mutableStateOf(false) }
    var recipientMenu by remember { mutableStateOf(false) }
    var composeMenu by remember { mutableStateOf(false) }
    var discarded by remember { mutableStateOf(false) }
    var bodyFocused by remember { mutableStateOf(false) }
    val bodyBringIntoViewRequester = remember { BringIntoViewRequester() }
    var bodyTextLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
    var boldActive by remember { mutableStateOf(false) }
    var italicActive by remember { mutableStateOf(false) }
    var underlineActive by remember { mutableStateOf(false) }
    var strikeActive by remember { mutableStateOf(false) }
    var listActive by remember { mutableStateOf(false) }


    LaunchedEffect(effectiveMailboxId, selectedRecipients.toList(), cc, bcc, subject, body, signatureHtml, uploadedAttachments, currentMode, discarded, sending, boldActive, italicActive, underlineActive, strikeActive, listActive) {
        if (!discarded && !sending && effectiveMailboxId.isNotBlank() && (selectedRecipients.isNotEmpty() || subject.isNotBlank() || body.isNotBlank())) {
            kotlinx.coroutines.delay(900)
            runCatching {
                withContext(Dispatchers.IO) {
                    val sigHtml = signatureHtml
                    val sigText = if (!sigHtml.isNullOrBlank()) {
                        // Simple HTML-to-text conversion for plain-text body
                        sigHtml
                            .replace(Regex("<br\\s*/?>", RegexOption.IGNORE_CASE), "\n")
                            .replace(Regex("<[^>]+>"), "")
                            .replace(Regex("&nbsp;"), " ")
                            .replace(Regex("&amp;"), "&")
                            .replace(Regex("&lt;"), "<")
                            .replace(Regex("&gt;"), ">")
                            .trim()
                    } else null
                    MailApi.saveDraft(
                        context, effectiveMailboxId, id = draftId,
                        to = selectedRecipients.map { it.first },
                        cc = cc.split(",").map { it.trim() }.filter { it.isNotBlank() },
                        bcc = bcc.split(",").map { it.trim() }.filter { it.isNotBlank() },
                        subject = subject,
                        bodyHtml = composeBodyHtml(body, boldActive, italicActive, underlineActive, strikeActive, listActive) +
                            (sigHtml?.let { "<div><br></div>$it" } ?: "") +
                            (quote?.let { "<div><br></div>" + quoteAsHtml(it, currentMode, initialSubject) } ?: ""),
                        bodyText = body +
                            (sigText?.let { "\n\n$it" } ?: "") +
                            (quote?.let { "\n\n" + quoteAsPlainText(it, currentMode, initialSubject) } ?: ""),
                        attachments = uploadedAttachments.map { it.first },
                        threadId = threadId
                    )
                }
            }
        }
    }

    fun changeMode(next: ComposeMode) {
        currentMode = next
        onModeChange(next)
        selectedRecipients.clear()
        recipientQuery = ""
        recipientPicking = false
        val original = quote?.message
        val own = mailboxes.map { it.email.lowercase() }.toSet()
        val replyTargets = original?.let { it.replyToRecipients.ifEmpty { listOf(it.email) } }.orEmpty()
        when (next) {
            ComposeMode.Reply -> {
                val targets = replyTargets
                targets.filter { it.isNotBlank() }.distinctBy { it.lowercase() }
                    .forEach { selectedRecipients.add(it to it) }
                cc = ""; bcc = ""; showCc = false; showBcc = false
                subject = if (initialSubject.startsWith("Re:", true)) initialSubject else "Re: $initialSubject"
            }
            ComposeMode.ReplyAll -> {
                val targets = replyTargets
                val toMap = linkedMapOf<String, String>()
                (targets + original?.toRecipients.orEmpty()).filter { it.isNotBlank() && it.lowercase() !in own }
                    .forEach { toMap.putIfAbsent(it.lowercase(), it) }
                if (toMap.isEmpty() && !original?.email.isNullOrBlank()) {
                    toMap[original!!.email.lowercase()] = original.email
                }
                toMap.values.forEach { selectedRecipients.add(it to it) }
                val toKeys = toMap.keys
                cc = original?.ccRecipients.orEmpty()
                    .filter { it.isNotBlank() && it.lowercase() !in own && it.lowercase() !in toKeys }
                    .distinctBy { it.lowercase() }.joinToString(", ")
                bcc = ""; showCc = cc.isNotBlank(); showBcc = false
                subject = if (initialSubject.startsWith("Re:", true)) initialSubject else "Re: $initialSubject"
            }
            ComposeMode.Forward -> {
                cc = ""; bcc = ""; showCc = false; showBcc = false
                subject = if (initialSubject.startsWith("Fwd:", true)) initialSubject else "Fwd: $initialSubject"
            }
            ComposeMode.New -> {
                cc = ""; bcc = ""; showCc = false; showBcc = false
            }
        }
        showQuote = false
    }

    val composeScrollState = rememberScrollState()
    val composeTint = MaterialTheme.colorScheme.primary.copy(alpha = 0.10f)
        .compositeOver(MaterialTheme.colorScheme.background)
    // Keep the header fixed and only switch its surface once the From row
    // has scrolled beneath it, matching the intended scroll transition.
    val headerHasScrolled = composeScrollState.value >= with(androidx.compose.ui.platform.LocalDensity.current) { 72.dp.roundToPx() }
    val headerBackground = if (headerHasScrolled) MaterialTheme.colorScheme.background else composeTint
    LaunchedEffect(headerHasScrolled) {
        onHeaderScrolledChange(headerHasScrolled)
    }

    // Bring the insertion point into view as the message grows, so typing
    // never continues underneath the formatting bar or keyboard.
    LaunchedEffect(body, bodyFocused, bodyTextLayout) {
        if (bodyFocused && body.isNotEmpty()) {
            val layout = bodyTextLayout
            if (layout != null) {
                val cursor = layout.getCursorRect(body.length)
                bodyBringIntoViewRequester.bringIntoView(cursor)
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        // Fixed composer header.
        Row(
            Modifier.fillMaxWidth().background(headerBackground)
                .height(72.dp).padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.Default.ArrowBack, contentDescription = "Back", tint = MaterialTheme.colorScheme.onSurface)
            }
            Spacer(Modifier.weight(1f))
            IconButton(onClick = { attachmentPicker.launch(arrayOf("*/*")) }, enabled = !attachmentBusy) {
                Icon(Icons.Default.AttachFile, contentDescription = "Attach file", tint = MaterialTheme.colorScheme.onSurface)
            }
            IconButton(
                onClick = {
                    if (!sending) {
                        val sigHtml = signatureHtml
                        val sigText = if (!sigHtml.isNullOrBlank()) {
                            sigHtml
                                .replace(Regex("<br\\s*/?>", RegexOption.IGNORE_CASE), "\n")
                                .replace(Regex("<[^>]+>"), "")
                                .replace(Regex("&nbsp;"), " ")
                                .replace(Regex("&amp;"), "&")
                                .replace(Regex("&lt;"), "<")
                                .replace(Regex("&gt;"), ">")
                                .trim()
                        } else null
                        val trimmedBody = body.trim()
                        val fullPlainBody = if (!sigText.isNullOrBlank() && !trimmedBody.contains(sigText)) {
                            if (trimmedBody.isEmpty()) sigText else "$trimmedBody\n\n$sigText"
                        } else trimmedBody
                        onSend(
                            selectedRecipients.joinToString(", ") { it.first }.trim(), cc, bcc, subject.trim(),
                            fullPlainBody, quote, uploadedAttachments.map { it.first }, draftId,
                            composeBodyHtml(trimmedBody, boldActive, italicActive, underlineActive, strikeActive, listActive) +
                                (sigHtml?.let { "<div><br></div>$it" } ?: "") +
                                (quote?.let { "<div><br></div>" + quoteAsHtml(it, currentMode, initialSubject) } ?: "")
                        )
                    }
                },
                enabled = !sending && !attachmentBusy && selectedRecipients.isNotEmpty() && (body.isNotBlank() || subject.isNotBlank())
            ) {
                if (sending) CircularProgressIndicator(
                    modifier = Modifier.size(20.dp), strokeWidth = 2.dp,
                    color = MaterialTheme.colorScheme.onSurface
                ) else Icon(Icons.Default.Send, contentDescription = "Send", tint = MaterialTheme.colorScheme.onSurface)
            }
            Box {
                IconButton(onClick = { composeMenu = true }) {
                    Icon(Icons.Default.MoreVert, contentDescription = "More options", tint = MaterialTheme.colorScheme.onSurface)
                }
                DropdownMenu(expanded = composeMenu, onDismissRequest = { composeMenu = false }) {
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.discard)) },
                        leadingIcon = { Icon(Icons.Default.Delete, contentDescription = null) },
                        onClick = {
                            discarded = true
                            composeScope.launch { runCatching { withContext(Dispatchers.IO) { MailApi.deleteDraft(context, draftId) } } }
                            selectedRecipients.clear(); recipientQuery = ""; recipientPicking = false
                            uploadedAttachments = emptyList()
                            cc = ""; bcc = ""; subject = ""; body = ""
                            showQuote = false; composeMenu = false
                            onBack()
                        }
                    )
                }
            }
        }

        // Address fields and message body scroll together beneath the fixed header.
        Column(Modifier.fillMaxWidth().weight(1f).background(composeTint).verticalScroll(composeScrollState)) {
        Column(Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().height(72.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("From:", Modifier.width(52.dp), fontSize = 14.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(selectedMailbox?.email ?: "", Modifier.weight(1f), fontSize = 15.sp,
                    color = MaterialTheme.colorScheme.onSurface, maxLines = 1,
                    textAlign = TextAlign.Start,
                    overflow = TextOverflow.Ellipsis)
                Box {
                    IconButton(onClick = { fromMenu = true }) {
                        Icon(Icons.Default.ExpandMore, contentDescription = "Choose sending account")
                    }
                    DropdownMenu(expanded = fromMenu, onDismissRequest = { fromMenu = false }) {
                        mailboxes.forEach { mailbox ->
                            DropdownMenuItem(
                                text = { Text("${mailbox.name}  <${mailbox.email}>") },
                                onClick = { onMailboxChange(mailbox.id); fromMenu = false }
                            )
                        }
                    }
                }
            }
            HorizontalDivider(modifier = Modifier.fillMaxWidth().height(1.dp), thickness = 1.dp, color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
            Row(Modifier.fillMaxWidth().heightIn(min = 72.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                if (currentMode == ComposeMode.New) {
                    Text("To:", Modifier.width(52.dp), fontSize = 14.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    Box {
                        Surface(
                            onClick = { recipientMenu = true },
                            modifier = Modifier.size(40.dp),
                            shape = RoundedCornerShape(8.dp),
                            color = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                if (currentMode == ComposeMode.Forward) {
                                    ReplyActionIcon(all = false, mirrored = true, modifier = Modifier.size(19.dp))
                                } else {
                                    ReplyActionIcon(all = currentMode == ComposeMode.ReplyAll, modifier = Modifier.size(19.dp))
                                }
                            }
                        }
                        DropdownMenu(expanded = recipientMenu, onDismissRequest = { recipientMenu = false }) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.reply)) },
                                leadingIcon = { ReplyActionIcon(all = false) },
                                onClick = { recipientMenu = false; changeMode(ComposeMode.Reply) }
                            )
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.reply_all)) },
                                leadingIcon = { ReplyActionIcon(all = true) },
                                onClick = { recipientMenu = false; changeMode(ComposeMode.ReplyAll) }
                            )
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.forward)) },
                                leadingIcon = { ReplyActionIcon(all = false, mirrored = true) },
                                onClick = { recipientMenu = false; changeMode(ComposeMode.Forward) }
                            )
                        }
                    }
                }
                Row(
                    Modifier.weight(1f).padding(start = if (currentMode == ComposeMode.New) 0.dp else 12.dp)
                        .horizontalScroll(rememberScrollState()),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    selectedRecipients.forEachIndexed { index, recipient ->
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            modifier = Modifier.padding(end = 6.dp).clickable {
                                selectedRecipients.removeAt(index)
                            }
                        ) {
                            Text(
                                "${recipient.second.ifBlank { recipient.first }}  ×",
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 7.dp),
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        }
                    }
                    BasicTextField(
                        value = recipientQuery,
                        onValueChange = {
                            recipientQuery = it
                            recipientPicking = it.isNotBlank()
                        },
                        modifier = Modifier.widthIn(min = 100.dp).defaultMinSize(minHeight = 40.dp)
                            .onFocusChanged { focusState ->
                                recipientPicking = focusState.isFocused || recipientQuery.isNotBlank()
                            },
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(
                            color = MaterialTheme.colorScheme.onSurface,
                            textAlign = TextAlign.Start
                        ),
                        decorationBox = { inner ->
                            Box(contentAlignment = Alignment.CenterStart) {
                                if (recipientQuery.isEmpty()) {
                                    Text("Add recipient", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                inner()
                            }
                        }
                    )
                }
                if (currentMode == ComposeMode.New) {
                    Box {
                        IconButton(onClick = { recipientMenu = true }) {
                            Icon(Icons.Default.ExpandMore, contentDescription = "Cc and Bcc options")
                        }
                        DropdownMenu(expanded = recipientMenu, onDismissRequest = { recipientMenu = false }) {
                            DropdownMenuItem(text = { Text(if (showCc) "Hide Cc" else "Add Cc") },
                                onClick = { showCc = !showCc; recipientMenu = false })
                            DropdownMenuItem(text = { Text(if (showBcc) "Hide Bcc" else "Add Bcc") },
                                onClick = { showBcc = !showBcc; recipientMenu = false })
                        }
                    }
                }
            }
            if (recipientPicking) {
                Column(Modifier.fillMaxWidth().padding(start = 68.dp, end = 16.dp, bottom = 8.dp)) {
                    if (canAddTypedAddress) {
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    if (queryIsEmail) {
                                        val email = recipientQuery.trim().lowercase()
                                        if (!selectedRecipients.any { it.first.equals(email, true) }) {
                                            selectedRecipients.add(email to email)
                                            composeScope.launch {
                                                runCatching {
                                                    withContext(Dispatchers.IO) { MailApi.saveContact(context, email, email) }
                                                }
                                            }
                                        }
                                    }
                                    recipientQuery = ""
                                    recipientPicking = false
                                }.padding(horizontal = 10.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(20.dp),
                                tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Column(Modifier.padding(start = 12.dp)) {
                                Text("Add contact", fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurface)
                                Text(recipientQuery, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    matchingContacts.forEach { contact ->
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    if (!selectedRecipients.any { it.first.equals(contact.email, true) }) {
                                        selectedRecipients.add(contact.email to contact.name)
                                    }
                                    recipientQuery = ""
                                    recipientPicking = false
                                }.padding(horizontal = 10.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Avatar(contact.name, Color(0xFF756D18), 36, email = contact.email)
                            Column(Modifier.padding(start = 12.dp)) {
                                Text(contact.name, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurface)
                                Text(contact.email, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            } else {
                if (showCc) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                    RecipientField("Cc:", cc, { cc = it })
                }
                if (showBcc) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                    RecipientField("Bcc:", bcc, { bcc = it })
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                Row(Modifier.fillMaxWidth().height(72.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    BasicTextField(
                        value = subject,
                        onValueChange = { subject = it },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface, textAlign = TextAlign.Start),
                        decorationBox = { inner ->
                            Box(contentAlignment = Alignment.CenterStart) {
                                if (subject.isEmpty()) Text("Subject", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                inner()
                            }
                        }
                    )
                }
            }
        }
        if (!recipientPicking) {
        HorizontalDivider(modifier = Modifier.fillMaxWidth().height(1.dp), thickness = 1.dp, color = MaterialTheme.colorScheme.outlineVariant)
        // Message content follows the address fields and scrolls beneath the pinned header.
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
            if (uploadedAttachments.isNotEmpty()) {
                uploadedAttachments.forEach { attachment ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.AttachFile, contentDescription = null, modifier = Modifier.size(18.dp),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(attachment.second, Modifier.weight(1f).padding(start = 8.dp), fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        IconButton(onClick = { uploadedAttachments = uploadedAttachments.filterNot { it.first == attachment.first } },
                            modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Remove attachment", modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
            BasicTextField(
                value = body,
                onValueChange = { body = it },
                modifier = Modifier.fillMaxWidth().heightIn(min = 40.dp)
                    .padding(top = 12.dp)
                    .bringIntoViewRequester(bodyBringIntoViewRequester)
                    .onFocusChanged { bodyFocused = it.isFocused },
                onTextLayout = { bodyTextLayout = it },
                textStyle = MaterialTheme.typography.bodyLarge.copy(
                    color = MaterialTheme.colorScheme.onSurface, lineHeight = 24.sp
                ),
                decorationBox = { inner ->
                    Box(Modifier.fillMaxSize()) {
                        if (body.isEmpty() && !bodyFocused) {
                            Text("Compose email", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        inner()
                    }
                }
            )
            if (!signatureHtml.isNullOrBlank()) {
                Spacer(Modifier.height(12.dp))
                EmailHtmlBody(
                    signatureHtml!!,
                    MaterialTheme.colorScheme.background == Color.Black,
                    compose = true,
                    quoteControls = false
                )
            }
            if (quote != null) {
                Row(
                    Modifier.fillMaxWidth().height(32.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = { showQuote = !showQuote },
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            Icons.Default.MoreHoriz,
                            contentDescription = if (showQuote) "Hide quoted text" else "Show quoted text",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(22.dp)
                        )
                    }
                }
                if (showQuote) {
                    Box(Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
                        if (currentMode == ComposeMode.Forward) {
                            Column(Modifier.fillMaxWidth()) {
                                Text("---------- Forwarded message ---------",
                                    fontSize = 12.sp, fontWeight = FontWeight.Medium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("From: ${quote.message.sender} <${quote.message.email}>",
                                    fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("Date: ${quote.message.attributionDate}",
                                    fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("Subject: $initialSubject",
                                    fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.height(10.dp))
                                if (!quote.message.bodyHtml.isNullOrBlank()) {
                                    EmailHtmlBody(quote.message.bodyHtml, MaterialTheme.colorScheme.background == Color.Black,
                                        compose = true, quoteControls = false)
                                } else {
                                    PlainMessageBody(quote.message.body, compose = true, quoteControls = false)
                                }
                            }
                        } else {
                            EmailHtmlBody(nestedQuoteChainAsHtml(quote), MaterialTheme.colorScheme.background == Color.Black, compose = true, quoteControls = false)
                        }
                    }
                }
            }
        }
        }
        }

        // Centered formatting pill, aligned with the thread reply/forward controls.
        if (!recipientPicking) Row(
            Modifier.fillMaxWidth()
                .background(composeTint)
                .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
                .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 0.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                Modifier.height(48.dp)
                    .clip(RoundedCornerShape(28.dp))
                    .background(MaterialTheme.colorScheme.surface)
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(28.dp)),
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = { boldActive = !boldActive }, modifier = Modifier.size(40.dp)) {
                    Icon(Icons.Default.FormatBold, contentDescription = "Bold",
                        tint = if (boldActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { italicActive = !italicActive }, modifier = Modifier.size(40.dp)) {
                    Icon(Icons.Default.FormatItalic, contentDescription = "Italic",
                        tint = if (italicActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { underlineActive = !underlineActive }, modifier = Modifier.size(40.dp)) {
                    Icon(Icons.Default.FormatUnderlined, contentDescription = "Underline",
                        tint = if (underlineActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { strikeActive = !strikeActive }, modifier = Modifier.size(40.dp)) {
                    Icon(Icons.Default.FormatStrikethrough, contentDescription = "Strikethrough",
                        tint = if (strikeActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { listActive = !listActive }, modifier = Modifier.size(40.dp)) {
                    Icon(Icons.Default.FormatListBulleted, contentDescription = "Bulleted list",
                        tint = if (listActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { body += "https://" }, modifier = Modifier.size(40.dp)) {
                    Icon(Icons.Default.Link, contentDescription = "Insert link",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }

}

@Composable
private fun RecipientField(label: String, value: String, onValueChange: (String) -> Unit) {
    Row(Modifier.fillMaxWidth().height(72.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.width(52.dp), fontSize = 14.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        androidx.compose.foundation.text.BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.weight(1f),
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurface)
        )
    }
}

@Composable
private fun PlainMessageBody(
    value: String,
    color: Color = MaterialTheme.colorScheme.onSurface,
    compose: Boolean = false,
    quoteControls: Boolean = true
) {
    val (main, quoted) = remember(value) { splitQuotedPlainText(value) }
    var showQuoted by remember(value) { mutableStateOf(false) }
    MailPlainText(main.ifBlank { if (quoted.isBlank()) value else "" },
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = if (compose) 0.dp else 14.dp), 14.sp, color)
    if (quoted.isNotBlank() && quoteControls) {
        if (!compose) {
            TextButton(
                onClick = { showQuoted = !showQuoted },
                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 2.dp),
                modifier = Modifier.padding(start = 4.dp)
            ) {
                Text(if (showQuoted) "Hide quoted text" else "Show quoted text",
                    color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
            }
        }
        if (compose || !quoteControls || showQuoted) MailPlainText(quoted, Modifier.fillMaxWidth().padding(start = 8.dp), 12.sp,
            color.copy(alpha = 0.82f))
    }
}

@Composable
private fun MailPlainText(
    value: String,
    modifier: Modifier = Modifier,
    fontSize: androidx.compose.ui.unit.TextUnit = 14.sp,
    color: Color = MaterialTheme.colorScheme.onSurface
) {
    val linkColor = MaterialTheme.colorScheme.primary
    AndroidView(
        modifier = modifier,
        factory = { context ->
            android.widget.TextView(context).apply {
                textSize = fontSize.value
                setTextColor(color.toArgb())
                setLinkTextColor(linkColor.toArgb())
                autoLinkMask = android.text.util.Linkify.WEB_URLS or android.text.util.Linkify.EMAIL_ADDRESSES
                movementMethod = android.text.method.LinkMovementMethod.getInstance()
                text = value
            }
        },
        update = { view ->
            view.textSize = fontSize.value
            view.setTextColor(color.toArgb())
            view.setLinkTextColor(linkColor.toArgb())
            if (view.text.toString() != value) view.text = value
            android.text.util.Linkify.addLinks(
                view,
                android.text.util.Linkify.WEB_URLS or android.text.util.Linkify.EMAIL_ADDRESSES
            )
        }
    )
}


private fun gravatarUrl(email: String?, size: Int = 96): String? {
    val clean = email?.trim()?.lowercase().orEmpty()
    if (clean.isBlank() || !clean.contains("@")) return null
    val digest = runCatching {
        java.security.MessageDigest.getInstance("MD5").digest(clean.toByteArray(Charsets.UTF_8))
    }.getOrNull() ?: return null
    val hash = digest.joinToString("") { "%02x".format(it) }
    return "https://www.gravatar.com/avatar/$hash?s=$size&d=404"
}

@Composable
private fun Avatar(name: String, color: Color, size: Int, selected: Boolean = false, email: String? = null) {
    val rotation by animateFloatAsState(
        targetValue = if (selected) 180f else 0f,
        label = "avatarSelectionFlip"
    )
    Box(
        Modifier.size(size.dp).graphicsLayer {
            rotationY = if (rotation > 90f) rotation - 180f else rotation
        }.clip(CircleShape)
            .background(if (rotation > 90f) MaterialTheme.colorScheme.background else color),
        contentAlignment = Alignment.Center
    ) {
        if (rotation > 90f) {
            Icon(Icons.Default.Check, contentDescription = "Selected",
                tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size((size * 0.55f).dp))
        } else {
            val avatarLuminance = color.red * 0.299f + color.green * 0.587f + color.blue * 0.114f
            val avatarTextColor = if (avatarLuminance > 0.5f) Color.Black else Color.White
            Text(name.take(1).uppercase(), color = avatarTextColor,
                fontSize = (size * 0.4f).sp, fontWeight = FontWeight.Medium)
            val photo = remember(email) { gravatarUrl(email, size * 2) }
            if (photo != null) {
                coil.compose.AsyncImage(
                    model = photo,
                    contentDescription = null,
                    contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
        }
    }
}
