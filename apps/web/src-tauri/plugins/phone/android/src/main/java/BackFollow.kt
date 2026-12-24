package ai.localix.code.phone

import android.os.Build
import android.webkit.WebView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import android.window.SystemOnBackInvokedCallbacks
import androidx.annotation.RequiresApi
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

/**
 * The system's Back, told to the page as it goes. On Android 13 and later the Back gesture is
 * predictive: the app hears it start, follow the finger and end let go (the commit) or taken back
 * (the cancel), so what Back would shut can follow the finger (`followBack` in the page). On older
 * Android, and for the key, only the commit comes. Each moment is a `localix-back` event of the
 * page's window with its phase, its progress from 0 to 1 and whether the page has history.
 *
 * It is added once the page says it takes Back (`LocalixWindow.takeBack`), after the callback
 * Tauri's own app plugin adds at its start, so it is the one the system asks: until then Back
 * goes the way it went (Tauri's event), so a page still loading is never left without one.
 *
 * With nothing left to go back to (`leaves`), Android 16 and later is given Back itself: the
 * system's own callback steps the app behind the others and shows the home screen from under it as
 * the finger goes, as it does for every app. Before Android 16 there is no such callback, and the
 * page asks for the same at the commit.
 */
class BackFollow(private val activity: ComponentActivity, private val web: () -> WebView?) {
  private var added = false

  private val callback =
    object : OnBackPressedCallback(true) {
      override fun handleOnBackStarted(backEvent: BackEventCompat) = tell("start", backEvent.progress)

      override fun handleOnBackProgressed(backEvent: BackEventCompat) =
        tell("progress", backEvent.progress)

      override fun handleOnBackCancelled() = tell("cancel", 0f)

      override fun handleOnBackPressed() = tell("commit", 1f)
    }

  /** Takes Back for the page from now on; a second call changes nothing. */
  fun take() {
    activity.runOnUiThread {
      if (added) return@runOnUiThread
      added = true
      activity.onBackPressedDispatcher.addCallback(activity, callback)
    }
  }

  /** The system's own way out, asked for once and held: the system keeps it only while someone
   *  else does, and a second ask then answers with nothing. */
  private var wayOut: OnBackInvokedCallback? = null
  private var handed = false

  /** Whether Back would leave the app now, as the page says each time that changes. */
  fun leaves(leaves: Boolean) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA) return
    activity.runOnUiThread { if (leaves) handOver() else takeAgain() }
  }

  @RequiresApi(Build.VERSION_CODES.BAKLAVA)
  private fun handOver() {
    // The keyboard takes Back first, by its own callback at the same priority: the one added last
    // is asked, so with the keyboard up the page keeps Back.
    if (handed || keyboardUp()) return
    val system: OnBackInvokedCallback? =
      wayOut ?: SystemOnBackInvokedCallbacks.moveTaskToBackCallback(activity)
    // None given: Back stays the page's, which steps the app behind at the commit.
    if (system == null) return
    wayOut = system
    handed = true
    activity.onBackInvokedDispatcher.registerOnBackInvokedCallback(
      OnBackInvokedDispatcher.PRIORITY_DEFAULT,
      system,
    )
  }

  private fun keyboardUp(): Boolean =
    ViewCompat.getRootWindowInsets(activity.window.decorView)
      ?.isVisible(WindowInsetsCompat.Type.ime()) == true

  @RequiresApi(Build.VERSION_CODES.BAKLAVA)
  private fun takeAgain() {
    if (!handed) return
    handed = false
    wayOut?.let { activity.onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
  }

  private fun tell(phase: String, progress: Float) {
    val view = web() ?: return
    val detail =
      JSONObject()
        .put("phase", phase)
        .put("progress", progress.toDouble())
        .put("canGoBack", view.canGoBack())
    view.evaluateJavascript(
      "window.dispatchEvent(new CustomEvent('localix-back',{detail:$detail}))",
      null,
    )
  }
}
