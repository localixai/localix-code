package ai.localix.code

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.core.content.ContextCompat
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.File

/**
 * The app's own update handed to Android's installer: the APK the Rust side downloaded and
 * checked against the signed manifest is written into an installer session, which Android shows
 * to the person to confirm (and, the first time, to let this app install apps). Nothing installs
 * without the person: the session asks for their action on every Android that lets it. Android
 * installs it only over an app signed with the same key. The Rust side hears `asked` once the
 * prompt is shown, or `failed` with the installer's words.
 */
class AppInstaller(private val activity: Activity) {
  /** The call waiting for the installer's first answer. */
  @Volatile private var waiting: Invoke? = null

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
      val answer = JSObject()
      when (status) {
        PackageInstaller.STATUS_PENDING_USER_ACTION -> {
          val confirm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
          } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_INTENT)
          }
          if (confirm == null) {
            answer.put("status", "failed")
            answer.put("message", "Android's installer gave no prompt")
          } else {
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(confirm)
            answer.put("status", "asked")
          }
        }
        PackageInstaller.STATUS_SUCCESS -> answer.put("status", "installed")
        else -> {
          answer.put("status", "failed")
          answer.put(
            "message",
            intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "the update was not installed",
          )
        }
      }
      waiting?.resolve(answer)
      waiting = null
    }
  }

  init {
    ContextCompat.registerReceiver(
      activity,
      receiver,
      IntentFilter(ACTION),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  /** Writes the APK at `path` into a new installer session and commits it. */
  fun install(path: String, invoke: Invoke) {
    val apk = File(path)
    val installer = activity.packageManager.packageInstaller
    try {
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
      params.setAppPackageName(activity.packageName)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
      }
      val id = installer.createSession(params)
      installer.openSession(id).use { session ->
        apk.inputStream().use { input ->
          session.openWrite("base.apk", 0, apk.length()).use { output ->
            input.copyTo(output)
            session.fsync(output)
          }
        }
        val status = Intent(ACTION).setPackage(activity.packageName)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        val pending = PendingIntent.getBroadcast(activity, id, status, flags)
        waiting?.reject("another update was handed to the installer")
        waiting = invoke
        session.commit(pending.intentSender)
      }
    } catch (error: Exception) {
      invoke.reject(error.message ?: "Android's installer refused the update")
    }
  }

  private companion object {
    const val ACTION = "ai.localix.code.INSTALL_STATUS"
  }
}
