package ai.localix.code.phone

import android.app.Activity
import android.content.pm.PackageManager
import android.net.InetAddresses
import android.net.Uri
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import java.net.Inet6Address
import java.util.concurrent.atomic.AtomicInteger

/**
 * The devices on the person's own network, which Android 17 keeps from an app until the person
 * allows it ("Nearby devices"): a page of one (`http://192.168.1.20:3000`) is asked for as it is
 * opened, at the moment its reason is on the screen, and nowhere else. A refusal is the person's:
 * the page then says why it did not come.
 */
internal class LocalNetwork(private val activity: Activity) {
  private var asking: ActivityResultLauncher<String>? = null
  private var answered: (() -> Unit)? = null

  /** Whether the phone keeps `url`, a device's on this network, from the app. */
  fun closed(url: String?): Boolean =
    Build.VERSION.SDK_INT >= ANDROID_17 &&
      ContextCompat.checkSelfPermission(activity, PERMISSION) !=
      PackageManager.PERMISSION_GRANTED &&
      near(Uri.parse(url ?: "").host ?: "")

  /** Runs `then`, once the person has answered where `url` needs their word, whatever it was. */
  fun before(url: String?, then: () -> Unit) {
    val host = activity as? ComponentActivity
    if (host == null || !closed(url)) return then()
    val launcher = asking ?: host.activityResultRegistry.register(
      "localix-local-network-${NEXT.incrementAndGet()}",
      ActivityResultContracts.RequestPermission(),
    ) {
      val next = answered
      answered = null
      next?.invoke()
    }.also { asking = it }
    // One question at a time: the address asked for last is the one that opens.
    val waits = answered != null
    answered = then
    if (!waits) launcher.launch(PERMISSION)
  }

  /** The page ends: what waited for an answer is given up. */
  fun end() {
    answered = null
    asking?.unregister()
    asking = null
  }

  private companion object {
    const val ANDROID_17 = 37

    /** By its name: the plugin is built against the system before the one that has it. */
    const val PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK"

    val NEXT = AtomicInteger()

    /** The names a home's router or a device itself gives; any other name is the internet's. */
    val NAMES = listOf(".local", ".lan", ".home", ".home.arpa", ".internal", "fritz.box")

    @RequiresApi(Build.VERSION_CODES.Q)
    fun near(host: String): Boolean {
      val bare = host.removeSurrounding("[", "]").lowercase()
      if (bare.isEmpty() || bare == "localhost") return false
      if (!InetAddresses.isNumericAddress(bare)) {
        return !bare.contains('.') || NAMES.any { bare.endsWith(it) }
      }
      val address = InetAddresses.parseNumericAddress(bare)
      // IPv6's own private range (fc00::/7), which Java's words for site addresses leave out.
      val private6 = address is Inet6Address && address.address[0].toInt() and 0xfe == 0xfc
      return address.isSiteLocalAddress || address.isLinkLocalAddress || private6
    }
  }
}
