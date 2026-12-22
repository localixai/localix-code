package ai.localix.code.phone

import android.annotation.SuppressLint
import android.content.Context
import app.tauri.plugin.JSObject
import java.util.UUID

/**
 * The answers given on a notice that no window could take (`Notices.keepUnsent`), kept in the app's
 * own storage until a tap on the notice opens the app. The activity that opens is one any app may
 * start, so its intent carries only the notice's key and the answer's id, a random one: the answer
 * itself is read from here, and once.
 */
internal object KeptAnswers {
  private const val FILE = "localix-kept-answers"
  private const val ID = "id"
  private const val TOLD = "told"

  private fun store(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  /** Keeps `told` as the one answer of the notice `key`, as it was given; the id that takes it. */
  @SuppressLint("ApplySharedPref")
  fun keep(context: Context, key: String, told: JSObject): String {
    val id = UUID.randomUUID().toString()
    val entry = JSObject().put(ID, id).put(TOLD, told)
    // Written before the tap can come: Android may end the process right after the press.
    store(context).edit().putString(key, entry.toString()).commit()
    return id
  }

  /** The answer kept for the notice `key` under `id`, the caller's from now on; null for no such. */
  @SuppressLint("ApplySharedPref")
  fun take(context: Context, key: String, id: String): JSObject? {
    val kept = store(context).getString(key, null) ?: return null
    val entry = runCatching { JSObject(kept) }.getOrNull() ?: return null
    if (entry.optString(ID) != id) return null
    store(context).edit().remove(key).commit()
    return entry.optJSONObject(TOLD)?.let { JSObject(it.toString()) }
  }

  /** Lets go of every answer: their notices are gone. */
  fun forget(context: Context) = store(context).edit().clear().apply()
}
