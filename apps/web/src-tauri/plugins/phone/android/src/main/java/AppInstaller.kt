package ai.localix.code.phone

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
 * prompt is shown, or `failed` with the installer's words; then, waiting for it (`waitAfter`),
 * what came of the prompt: `installed` (the app restarts as the new one), or `failed` with why,
 * a person's Cancel or Android's refusal (Play Protect's, for one).
 */
class AppInstaller(private val activity: Activity) {
  /** The call waiting for the installer's first answer. */
  @Volatile private var waiting: Invoke? = null

  /** The call waiting for what follows `asked`: the person's choice, or Android's refusal. */
  private var after: Invoke? = null

  /** What followed `asked` before a call waited for it, kept until one does. */
  private var early: JSObject? = null

  /** Whether `receiver` is registered with `activity`. */
  @Volatile private var registered = false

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
          answer.put("message", wordsOf(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)))
        }
      }
      hand(answer)
    }
  }

  /** Gives an answer to the call waiting for the first one, else to the one waiting for what
   *  follows, else keeps it for the next such call. */
  @Synchronized
  private fun hand(answer: JSObject) {
    val first = waiting
    val next = after
    when {
      first != null -> {
        waiting = null
        first.resolve(answer)
      }
      next != null -> {
        after = null
        next.resolve(answer)
      }
      else -> early = answer
    }
  }

  /** Answers with what follows `asked`: at once when it came already, else when it comes. */
  @Synchronized
  fun waitAfter(invoke: Invoke) {
    val came = early
    if (came != null) {
      early = null
      invoke.resolve(came)
    } else if (!registered) {
      invoke.reject(CLOSED)
    } else {
      after = invoke
    }
  }

  init {
    ContextCompat.registerReceiver(
      activity,
      receiver,
      IntentFilter(ACTION),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
    registered = true
  }

  /**
   * Unregisters the installer receiver when the hosting activity is destroyed; nothing would answer
   * the calls that wait for it any more, so they are told.
   */
  fun close() {
    if (!registered) return
    registered = false
    runCatching { activity.unregisterReceiver(receiver) }
    synchronized(this) {
      waiting?.reject(CLOSED)
      waiting = null
      after?.reject(CLOSED)
      after = null
      early = null
    }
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
        synchronized(this) {
          waiting?.reject("another update was handed to the installer")
          waiting = invoke
          early = null
        }
        session.commit(pending.intentSender)
      }
    } catch (error: Exception) {
      invoke.reject(error.message ?: "Android's installer refused the update")
    }
  }

  /**
   * Why the installer did not take the update, in words a person can act on; the system's own
   * message only where its status names nothing more.
   */
  private fun wordsOf(status: Int, message: String?): String = when (status) {
    PackageInstaller.STATUS_FAILURE_ABORTED -> "the update was cancelled"
    PackageInstaller.STATUS_FAILURE_BLOCKED -> "Android blocked it (Play Protect or the phone's policy)"
    PackageInstaller.STATUS_FAILURE_CONFLICT -> "it is signed differently from the app installed"
    PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "this phone cannot run it"
    PackageInstaller.STATUS_FAILURE_INVALID -> "the download is not a whole app"
    PackageInstaller.STATUS_FAILURE_STORAGE -> "there is not enough room on the phone"
    else -> message ?: "the update was not installed"
  }

  private companion object {
    const val ACTION = "ai.localix.code.phone.INSTALL_STATUS"
    const val CLOSED = "the app was closed before Android's installer answered"
  }
}
