package ai.localix.code.phone

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns

/**
 * Whether an address another app gave is one of another app's files: offered by a provider
 * (`content:`), and not by this app `packageName`'s own. The app opens what it is given as itself,
 * so an address of a file of its own would carry the app's private files to a chat or to a web page.
 *
 * Android lets an address name a user before the provider (`0@provider`) and takes it off as it
 * opens the file: the provider is what follows the last `@`.
 */
internal fun anothersFile(scheme: String?, authority: String?, packageName: String): Boolean {
  val provider = authority?.substringAfterLast('@') ?: return false
  return scheme == ContentResolver.SCHEME_CONTENT && !provider.startsWith(packageName)
}

/** The name its provider gives the file at `uri`; none where it gives none, or does not answer. */
internal fun displayName(resolver: ContentResolver, uri: Uri): String? = runCatching {
  resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
    val column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
    if (column >= 0 && cursor.moveToFirst()) cursor.getString(column) else null
  }
}.getOrNull()?.takeIf { it.isNotBlank() }
