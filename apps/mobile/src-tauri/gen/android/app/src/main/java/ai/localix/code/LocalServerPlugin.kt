package ai.localix.code

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/** The app's update to hand to Android's installer. */
@InvokeArg
class ApkArgs {
  var path: String = ""
}

/** What the foreground service shows; no text stops it. */
@InvokeArg
class KeepArgs {
  var text: String? = null
}

/**
 * The phone's side of the servers this app runs for itself, asked by the Rust side
 * (`src/local/bridge.rs`), never by the page: where the app's folders are (proot runs from the
 * native library folder, the one place Android lets an app start a program from), the resolvers
 * of the network the phone is on, the foreground service that keeps the servers alive while the
 * app is in the background, the notifications' permission its notification needs, and Android's
 * installer for the app's own update (`AppInstaller`).
 */
@TauriPlugin
class LocalServerPlugin(private val activity: Activity) : Plugin(activity) {
  private val installer by lazy { AppInstaller(activity) }

  @Command
  fun installApk(invoke: Invoke) {
    val path = invoke.parseArgs(ApkArgs::class.java).path
    // Writing a large APK into the session takes a moment: never on the main thread.
    Thread { installer.install(path, invoke) }.start()
  }

  @Command
  fun paths(invoke: Invoke) {
    val answer = JSObject()
    answer.put("files", activity.filesDir.absolutePath)
    answer.put("cache", activity.cacheDir.absolutePath)
    answer.put("native", activity.applicationInfo.nativeLibraryDir)
    invoke.resolve(answer)
  }

  @Command
  fun resolvers(invoke: Invoke) {
    val servers = JSArray()
    val connectivity = activity.getSystemService(ConnectivityManager::class.java)
    connectivity?.getLinkProperties(connectivity.activeNetwork)?.dnsServers?.forEach { address ->
      address.hostAddress?.substringBefore('%')?.let { servers.put(it) }
    }
    val answer = JSObject()
    answer.put("servers", servers)
    invoke.resolve(answer)
  }

  @Command
  fun keep(invoke: Invoke) {
    val text = invoke.parseArgs(KeepArgs::class.java).text
    LocalServerService.hold(activity, LocalServerService.SERVERS, text)
    invoke.resolve()
  }

  @Command
  fun notifications(invoke: Invoke) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7)
    }
    invoke.resolve()
  }

  /** Answered when the person presses Stop in the service's notification. */
  @Command
  fun waitStop(invoke: Invoke) {
    LocalServerService.stopWaiter = invoke
  }
}
