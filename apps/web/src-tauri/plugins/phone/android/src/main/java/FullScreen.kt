package ai.localix.code.phone

import android.app.Activity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/**
 * A page's video over the whole screen, the system's bars away, which Back brings back into the page:
 * the app's own page's (`FullChrome`) and a web page's in a tab (`PageView`).
 */
internal class FullScreen(private val activity: Activity) {
  private var shown: View? = null
  private var shownDone: WebChromeClient.CustomViewCallback? = null
  private var back: OnBackPressedCallback? = null

  /** Shows `view` over the whole screen; `done` tells the page that it is back. */
  fun show(view: View, done: WebChromeClient.CustomViewCallback) {
    val screen = activity.window.decorView as? FrameLayout
    if (shown != null || screen == null) return done.onCustomViewHidden()
    shown = view
    shownDone = done
    screen.addView(
      view,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      ),
    )
    WindowCompat.getInsetsController(activity.window, view)
      .hide(WindowInsetsCompat.Type.systemBars())
    back = object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() = end()
    }.also { (activity as? ComponentActivity)?.onBackPressedDispatcher?.addCallback(it) }
  }

  /** Brings the video back into its page. */
  fun end() {
    val view = shown ?: return
    shown = null
    back?.remove()
    back = null
    WindowCompat.getInsetsController(activity.window, activity.window.decorView)
      .show(WindowInsetsCompat.Type.systemBars())
    (view.parent as? ViewGroup)?.removeView(view)
    shownDone?.onCustomViewHidden()
    shownDone = null
  }
}
