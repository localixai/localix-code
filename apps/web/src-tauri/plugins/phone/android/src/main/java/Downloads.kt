package ai.localix.code.phone

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import app.tauri.plugin.JSObject
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.Locale
import java.util.UUID

/**
 * Saves downloaded remote files straight into Android's shared Downloads folder
 * (`Downloads/Localix Code`) so they show up immediately in Files / My Files and survive app
 * restarts. On Android 10+ uses `MediaStore.Downloads` with `IS_PENDING` (zero storage
 * permissions); on Android 7–9 falls back to the public Downloads directory (or app-external
 * Downloads when public storage is unavailable) and scans it into MediaStore.
 */
class Downloads(private val activity: Activity) {
  private sealed class Target {
    class Media(val uri: Uri) : Target()
    class Legacy(val file: File) : Target()
  }

  private class Active(
    val name: String,
    val mime: String,
    val place: String,
    val target: Target,
    val stream: OutputStream,
    var written: Long = 0L,
  )

  private val active = LinkedHashMap<String, Active>()
  @Volatile private var channelReady = false

  /** Starts a streaming save session and returns its opaque id. */
  fun begin(rawName: String, rawMime: String): String {
    val clean = sanitizeName(rawName)
    val mime = resolveMime(clean, rawMime)
    val id = UUID.randomUUID().toString()
    val entry = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      openMediaStore(clean, mime)
    } else {
      openLegacy(clean, mime)
    }
    val evicted = ArrayList<Active>()
    synchronized(active) {
      while (active.size >= MAX_ACTIVE) {
        val oldest = active.keys.firstOrNull() ?: break
        active.remove(oldest)?.let(evicted::add)
      }
      active[id] = entry
    }
    evicted.forEach(::cleanup)
    return id
  }

  /** Appends one Base64-encoded chunk to an open save session. */
  fun write(id: String, chunkBase64: String) {
    val entry = synchronized(active) { active[id] } ?: error("Download session not found")
    val bytes = Base64.decode(chunkBase64, Base64.DEFAULT)
    if (bytes.isEmpty()) return
    synchronized(entry) {
      entry.stream.write(bytes)
      entry.written += bytes.size.toLong()
    }
  }

  /** Flushes, publishes the file into Downloads, notifies the user, and returns saved details. */
  fun finish(id: String): JSObject {
    val entry = synchronized(active) { active.remove(id) } ?: error("Download session not found")
    val appContext = activity.applicationContext
    val uri: Uri
    synchronized(entry) {
      var published = false
      try {
        try {
          entry.stream.flush()
        } finally {
          entry.stream.close()
        }
        uri = when (val target = entry.target) {
          is Target.Media -> {
            val values = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
            appContext.contentResolver.update(target.uri, values, null, null)
            target.uri
          }
          is Target.Legacy -> {
            MediaScannerConnection.scanFile(
              appContext,
              arrayOf(target.file.absolutePath),
              arrayOf(entry.mime),
              null,
            )
            Uri.fromFile(target.file)
          }
        }
        published = true
      } finally {
        if (!published) cleanup(entry)
      }
    }
    if (entry.target is Target.Media) {
      postSavedNotification(entry.name, uri, entry.mime, entry.place)
    }
    return JSObject()
      .put("name", entry.name)
      .put("uri", uri.toString())
      .put("mime", entry.mime)
      .put("place", entry.place)
  }

  /** Cancels an open save session and removes its pending row or partial file. */
  fun abort(id: String) {
    val entry = synchronized(active) { active.remove(id) } ?: return
    cleanup(entry)
  }

  /** Releases any unfinished downloads when the plugin's activity is destroyed. */
  fun closeAll() {
    val entries = synchronized(active) {
      active.values.toList().also { active.clear() }
    }
    entries.forEach(::cleanup)
  }

  /** Opens a saved file with Android's registered viewer or installer. */
  fun open(uriString: String, rawMime: String) {
    val uri = Uri.parse(uriString)
    val mime = resolveOpenMime(uri, rawMime, "")
    val intent = viewIntent(uri, mime)
    if (
      mime.equals(APK_MIME, ignoreCase = true) &&
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      !activity.packageManager.canRequestPackageInstalls()
    ) {
      if (runCatching { activity.startActivity(intent) }.isSuccess) return
      val manage = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${activity.packageName}"),
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      runCatching { activity.startActivity(manage) }.onFailure {
        error("Allow Localix Code to install apps in Settings, then tap Open again.")
      }
      return
    }
    try {
      activity.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
      error("No app on this device can open this file.")
    }
  }

  /** Hands a saved file to Android's Share sheet. */
  fun share(uriString: String, rawMime: String, name: String) {
    val uri = Uri.parse(uriString)
    val mime = resolveOpenMime(uri, rawMime, name)
    val send = Intent(Intent.ACTION_SEND).apply {
      type = mime
      putExtra(Intent.EXTRA_STREAM, uri)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    val chooser = Intent.createChooser(send, name.ifBlank { "Share" }).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    activity.startActivity(chooser)
  }

  private fun viewIntent(uri: Uri, mime: String): Intent = Intent(Intent.ACTION_VIEW).apply {
    setDataAndType(uri, mime)
    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
  }

  private fun resolveOpenMime(uri: Uri, rawMime: String, fallbackName: String): String {
    val name = fallbackName.ifBlank { displayNameOf(uri) }
    if (extensionOf(name) == "apk") return APK_MIME
    val resolverMime = if (uri.scheme == "content") {
      runCatching { activity.contentResolver.getType(uri) }.getOrNull().orEmpty().trim()
    } else {
      ""
    }
    val explicit = rawMime.trim()
    if (explicit.equals(APK_MIME, ignoreCase = true) || resolverMime.equals(APK_MIME, ignoreCase = true)) {
      return APK_MIME
    }
    if (!isGenericMime(explicit)) return explicit
    if (!isGenericMime(resolverMime)) return resolverMime
    return mimeFromExtension(extensionOf(name)) ?: "*/*"
  }

  private fun displayNameOf(uri: Uri): String {
    if (uri.scheme == "content") {
      val found = runCatching {
        activity.contentResolver.query(
          uri,
          arrayOf(OpenableColumns.DISPLAY_NAME),
          null,
          null,
          null,
        )?.use { cursor ->
          val col = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (col >= 0 && cursor.moveToFirst()) cursor.getString(col) else null
        }
      }.getOrNull()
      if (!found.isNullOrBlank()) return found
    }
    return uri.lastPathSegment.orEmpty()
  }

  private fun cleanup(entry: Active) {
    synchronized(entry) {
      runCatching { entry.stream.close() }
      when (val target = entry.target) {
        is Target.Media -> runCatching {
          activity.applicationContext.contentResolver.delete(target.uri, null, null)
        }
        is Target.Legacy -> runCatching { target.file.delete() }
      }
    }
  }

  private fun openMediaStore(cleanName: String, mime: String): Active {
    val resolver = activity.applicationContext.contentResolver
    val relative = "${Environment.DIRECTORY_DOWNLOADS}/$SUBDIR"
    val unique = uniqueMediaName(cleanName, relative)
    val values = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, unique)
      put(MediaStore.Downloads.MIME_TYPE, mime)
      put(MediaStore.Downloads.RELATIVE_PATH, "$relative/")
      put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
      ?: error("Could not create file in Downloads.")
    val stream = try {
      resolver.openOutputStream(uri)
    } catch (error: Exception) {
      runCatching { resolver.delete(uri, null, null) }
      throw error
    } ?: run {
      runCatching { resolver.delete(uri, null, null) }
      error("Could not open Downloads stream.")
    }
    return Active(
      name = unique,
      mime = mime,
      place = "Downloads/$SUBDIR",
      target = Target.Media(uri),
      stream = stream,
    )
  }

  private fun uniqueMediaName(name: String, relative: String): String {
    val resolver = activity.contentResolver
    val taken = HashSet<String>()
    val projection = arrayOf(MediaStore.Downloads.DISPLAY_NAME)
    val selection = "${MediaStore.Downloads.RELATIVE_PATH} LIKE ?"
    val args = arrayOf("$relative%")
    resolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, projection, selection, args, null)
      ?.use { cursor ->
        val col = cursor.getColumnIndex(MediaStore.Downloads.DISPLAY_NAME)
        if (col >= 0) {
          while (cursor.moveToNext()) {
            cursor.getString(col)?.let(taken::add)
          }
        }
      }
    return uniqueName(name) { taken.contains(it) }
  }

  private fun openLegacy(cleanName: String, mime: String): Active {
    val publicRoot = File(
      Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
      SUBDIR,
    )
    val (dir, place) = if (publicRoot.mkdirs() || publicRoot.isDirectory && publicRoot.canWrite()) {
      publicRoot to "Downloads/$SUBDIR"
    } else {
      val fallback = File(
        activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: activity.filesDir,
        SUBDIR,
      )
      fallback.mkdirs()
      fallback to "App Downloads/$SUBDIR"
    }
    val file = File(dir, uniqueName(cleanName) { File(dir, it).exists() })
    return Active(file.name, mime, place, Target.Legacy(file), FileOutputStream(file))
  }

  private fun postSavedNotification(name: String, uri: Uri, mime: String, place: String) {
    val appContext = activity.applicationContext
    if (
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(appContext, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) return
    val manager = appContext.getSystemService(NotificationManager::class.java) ?: return
    if (!channelReady && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Downloads", NotificationManager.IMPORTANCE_LOW),
      )
      channelReady = true
    }
    val view = viewIntent(uri, resolveOpenMime(uri, mime, name))
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val noticeId = noticeIdOf(uri.toString())
    val pending = PendingIntent.getActivity(appContext, noticeId, view, flags)
    val notice = NotificationCompat.Builder(appContext, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_stat_server)
      .setContentTitle(name)
      .setContentText("Saved to $place")
      .setAutoCancel(true)
      .setContentIntent(pending)
      .build()
    manager.notify(noticeId, notice)
  }

  private companion object {
    const val SUBDIR = "Localix Code"
    const val CHANNEL_ID = "downloads"
    const val APK_MIME = "application/vnd.android.package-archive"
    const val OCTET_MIME = "application/octet-stream"
    const val MAX_ACTIVE = 16
    const val NOTICE_BASE = 4000
    const val NOTICE_SLOTS = 64

    fun noticeIdOf(seed: String): Int = NOTICE_BASE + ((seed.hashCode() and 0x7fffffff) % NOTICE_SLOTS)

    fun isGenericMime(mime: String): Boolean =
      mime.isEmpty() || mime.equals(OCTET_MIME, ignoreCase = true) || mime == "*/*"

    fun extensionOf(name: String): String {
      val dot = name.lastIndexOf('.')
      if (dot <= 0 || dot == name.lastIndex) return ""
      return name.substring(dot + 1).lowercase(Locale.ROOT)
    }

    fun mimeFromExtension(ext: String): String? {
      if (ext.isEmpty()) return null
      if (ext == "apk") return APK_MIME
      return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)?.takeIf { it.isNotBlank() }
    }

    fun resolveMime(name: String, rawMime: String): String {
      val ext = extensionOf(name)
      if (ext == "apk") return APK_MIME
      val trimmed = rawMime.trim()
      if (!isGenericMime(trimmed)) return trimmed
      return mimeFromExtension(ext) ?: OCTET_MIME
    }

    fun sanitizeName(raw: String): String {
      val base = raw.substringAfterLast('/').substringAfterLast('\\')
        .replace(Regex("[\\x00-\\x1f\\x7f<>:\"/\\\\|?*]"), "_")
        .trim()
        .trimStart('.')
      return if (base.isEmpty()) "download" else base.take(180)
    }

    fun uniqueName(name: String, exists: (String) -> Boolean): String {
      if (!exists(name)) return name
      val (stem, ext) = splitName(name)
      for (index in 1 until 1000) {
        val candidate = "$stem ($index)$ext"
        if (!exists(candidate)) return candidate
      }
      return "$stem-${System.currentTimeMillis()}$ext"
    }

    fun splitName(name: String): Pair<String, String> {
      val dot = name.lastIndexOf('.')
      if (dot <= 0) return name to ""
      return name.substring(0, dot) to name.substring(dot)
    }
  }
}
