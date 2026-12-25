package ai.localix.code.servers

import android.app.Activity
import android.net.ConnectivityManager
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/** One of the app's assets, by its name. */
@InvokeArg
class AssetArgs {
  lateinit var name: String
}

/** What the foreground service says; none ends it. */
@InvokeArg
class KeepArgs {
  var now: KeptWords? = null
}

/** The channel each press of Stop is told on. */
@InvokeArg
class ListenArgs {
  lateinit var events: Channel
}

/**
 * What the Rust side of the servers asks of Android (`src/bridge.rs`), never the page: where the
 * app's folders are (proot runs from the native library folder, the one place Android lets an app
 * start a program from), where in the APK a thing it carries lies, the resolvers of the network the
 * phone is on, and the foreground service that keeps the servers alive.
 */
@TauriPlugin
class ServersPlugin(private val activity: Activity) : Plugin(activity) {
  /** Whether the app may show notifications, as last looked at. */
  private var shows = mayShow()

  /** The window is back, from the permission's question among others: once it is given, the service's
   *  notice, which Android kept back, is shown. The question is the phone plugin's, asked as an agent
   *  first works, never over a setup a person watches. */
  override fun onResume(activity: AppCompatActivity) {
    val now = mayShow()
    if (now && !shows) ServerService.again(activity.applicationContext)
    shows = now
  }

  private fun mayShow(): Boolean = NotificationManagerCompat.from(activity).areNotificationsEnabled()

  @Command
  fun paths(invoke: Invoke) {
    val answer = JSObject()
    answer.put("files", activity.filesDir.absolutePath)
    answer.put("cache", activity.cacheDir.absolutePath)
    answer.put("native", activity.applicationInfo.nativeLibraryDir)
    invoke.resolve(answer)
  }

  /** The asset lies in the APK as it is (`noCompress`), so the Rust side reads it there itself. */
  @Command
  fun asset(invoke: Invoke) {
    val name = invoke.parseArgs(AssetArgs::class.java).name
    try {
      activity.assets.openFd(name).use { found ->
        val answer = JSObject()
        answer.put("path", activity.applicationInfo.sourceDir)
        answer.put("offset", found.startOffset)
        answer.put("length", found.declaredLength)
        invoke.resolve(answer)
      }
    } catch (error: java.io.IOException) {
      invoke.reject("the app does not carry $name: ${error.message}")
    }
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

  /** Keeps the foreground service on with the words `now`, or lets it go with none. */
  @Command
  fun keep(invoke: Invoke) {
    ServerService.keep(activity.applicationContext, invoke.parseArgs(KeepArgs::class.java).now)
    invoke.resolve()
  }

  /** Tells Rust each press of Stop in the service's notification from now on. */
  @Command
  fun stopListen(invoke: Invoke) {
    ServerService.stops = invoke.parseArgs(ListenArgs::class.java).events
    invoke.resolve()
  }
}
