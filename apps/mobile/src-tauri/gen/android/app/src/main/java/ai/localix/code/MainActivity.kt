package ai.localix.code

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/**
 * The app's one window. Drawn edge to edge, which Android 15 and later require, the window is no
 * longer made smaller for the on-screen keyboard and the page goes on under the status bar, the
 * navigation bar and the camera's cutout. The content view is padded by all of them and by the
 * keyboard, so the WebView is sized to the part a person sees: the page is a plain full-height
 * layout, with no safe-area padding and no keyboard handling of its own, and nothing pans or jumps
 * when the keyboard comes up. The padding shows the page's ground, black or white as the person's
 * colour mode is (Settings): the page tells it through `LocalixWindow.setLight`, and the bars'
 * icons turn dark on the light ground.
 */
class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // The page starts dark, its bars' icons light; the page says when it is light.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(GROUND)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val edges = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }

  /** The page's view, painted anew when the app comes back to the front. */
  private var web: WebView? = null

  /**
   * Back from another app (the browser, after a sign-in), the web view may show what it drew
   * before or nothing at all until a touch moves something: it is asked to lay itself out and
   * draw again once the window is back.
   */
  override fun onResume() {
    super.onResume()
    web?.post {
      web?.requestLayout()
      web?.invalidate()
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    web = webView
    // The web view's own ground until the page paints: the page's, so nothing grey flashes
    // between the splash and the first screen.
    webView.setBackgroundColor(GROUND)
    webView.addJavascriptInterface(Bars(), "LocalixWindow")
  }

  /**
   * What the page may tell the window: whether its ground is light, to step behind the other apps
   * when Back has nothing left to close (the app is not closed: its server keeps running), and a
   * touch to play (`Haptics`). Nothing else is exposed.
   */
  private inner class Bars {
    /** Plays one of the page's touches by its name; called straight from the page, so it is felt
     * with the tap and not a round trip later. */
    @JavascriptInterface
    fun feel(touch: String) {
      runOnUiThread { Haptics.play(web ?: window.decorView, touch) }
    }

    @JavascriptInterface
    fun toBack() {
      runOnUiThread { moveTaskToBack(true) }
    }

    @JavascriptInterface
    fun setLight(light: Boolean) {
      runOnUiThread {
        findViewById<View>(android.R.id.content).setBackgroundColor(if (light) LIGHT else GROUND)
        WindowCompat.getInsetsController(window, window.decorView).apply {
          isAppearanceLightStatusBars = light
          isAppearanceLightNavigationBars = light
        }
      }
    }
  }

  private companion object {
    /** The chat's ground, `--lx-bg` on the phone: true black, no light on an OLED screen. */
    const val GROUND = 0xFF000000.toInt()
    /** The light ground, `--lx-bg` when the person's colour mode is light. */
    const val LIGHT = 0xFFFFFFFF.toInt()
  }
}
