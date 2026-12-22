package ai.localix.code.phone

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.core.content.IntentCompat
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import java.io.ByteArrayOutputStream

/**
 * What other apps share into this one (Android's Share): kept as it came until the page takes it
 * (`takeShared`), told by `localix-shared`, and read then, words and files whole. The page puts it
 * into a new chat's field; nothing is sent from here.
 *
 * Only a file another app offers by its own provider is read (`content:`, never this app's): an
 * address of a file of this app's own, slipped in by another, would otherwise carry the app's
 * private files into a chat.
 */
class SharedIn(private val activity: Activity, private val told: () -> Unit) {
  private val waiting = ArrayDeque<Intent>()

  /** Keeps what `intent` shares, if it is a share. One reopened from the recent apps is old. */
  fun handleIntent(intent: Intent?) {
    if (intent?.action !in SHARES) return
    if (intent!!.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    synchronized(waiting) { waiting.addLast(Intent(intent)) }
    // The window made anew by the same intent does not share it twice.
    intent.action = Intent.ACTION_MAIN
    told()
  }

  /** All that was shared and not taken yet, read whole; it is the page's from now on. */
  fun take(): JSObject {
    val taken = synchronized(waiting) { waiting.toList().also { waiting.clear() } }
    val items = JSArray()
    taken.forEach { items.put(read(it)) }
    return JSObject().put("items", items)
  }

  private fun read(intent: Intent): JSObject {
    val files = JSArray()
    val missed = JSArray()
    for (uri in streams(intent)) {
      val name = nameOf(uri)
      try {
        files.put(JSObject().put("name", name).put("data", whole(uri)))
      } catch (error: Exception) {
        val why = if (error is TooLarge) "it is over $MOST_MB MB" else "it could not be read"
        missed.put(JSObject().put("name", name).put("why", why))
      }
    }
    return JSObject()
      .put("subject", intent.getStringExtra(Intent.EXTRA_SUBJECT))
      .put("text", intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString())
      .put("files", files)
      .put("missed", missed)
  }

  private fun streams(intent: Intent): List<Uri> {
    val several = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
      .takeIf { intent.action == Intent.ACTION_SEND_MULTIPLE }
    return several
      ?: listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
  }

  private fun whole(uri: Uri): String {
    val own = uri.authority?.startsWith(activity.packageName) == true
    require(uri.scheme == ContentResolver.SCHEME_CONTENT && !own) { "not another app's file" }
    val out = ByteArrayOutputStream()
    val input = requireNotNull(activity.contentResolver.openInputStream(uri))
    input.use {
      val piece = ByteArray(64 * 1024)
      while (true) {
        val read = it.read(piece)
        if (read < 0) break
        out.write(piece, 0, read)
        if (out.size() > MOST_MB * 1024 * 1024) throw TooLarge()
      }
    }
    return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
  }

  /** The file's own name, with its kind's ending where the other app gave none: the page knows an
   *  image by it. */
  private fun nameOf(uri: Uri): String {
    val shown = runCatching {
      activity.contentResolver
        .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { if (it.moveToFirst()) it.getString(0) else null }
    }.getOrNull()
    val name = shown?.takeIf { it.isNotBlank() } ?: "Shared file"
    if ('.' in name) return name
    val kind = runCatching { activity.contentResolver.getType(uri) }.getOrNull()
    val ending = kind?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }
    return if (ending == null) name else "$name.$ending"
  }

  private class TooLarge : Exception()

  private companion object {
    val SHARES = setOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)
    /** The largest file the page attaches (`MAX_FILE_BYTES` of its `attach.ts`). */
    const val MOST_MB = 20
  }
}
