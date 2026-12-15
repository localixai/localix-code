package ai.localix.code.phone

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject

/**
 * What the Rust side of the servers on this phone asks of Android (`src/local/bridge.rs`), never
 * the page: where the app's folders are (proot runs from the native library folder, the one place
 * Android lets an app start a program from), the resolvers of the network the phone is on, the
 * foreground service that keeps the servers alive, and the notifications' permission its
 * notification needs. `PhonePlugin` answers each as a command of the plugin.
 */
class LocalServers(private val activity: Activity) {
  fun paths(): JSObject {
    val answer = JSObject()
    answer.put("files", activity.filesDir.absolutePath)
    answer.put("cache", activity.cacheDir.absolutePath)
    answer.put("native", activity.applicationInfo.nativeLibraryDir)
    return answer
  }

  fun resolvers(): JSObject {
    val servers = JSArray()
    val connectivity = activity.getSystemService(ConnectivityManager::class.java)
    connectivity?.getLinkProperties(connectivity.activeNetwork)?.dnsServers?.forEach { address ->
      address.hostAddress?.substringBefore('%')?.let { servers.put(it) }
    }
    val answer = JSObject()
    answer.put("servers", servers)
    return answer
  }

  /** Keeps the foreground service on with `text`, or lets it go with none. */
  fun keep(text: String?) {
    LocalServerService.hold(activity, LocalServerService.SERVERS, text)
  }

  /** Asks for the notifications' permission once, where the phone asks for it (Android 13+). */
  fun askNotifications() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7)
    }
  }
}
