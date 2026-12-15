package ai.localix.code.phone

import android.webkit.WebView
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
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
