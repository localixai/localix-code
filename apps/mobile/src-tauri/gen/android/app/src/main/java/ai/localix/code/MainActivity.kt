package ai.localix.code

import android.graphics.Color
import android.os.Bundle
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * The app's one window. Drawn edge to edge, which Android 15 and later require, the window is no
 * longer made smaller for the on-screen keyboard and the page goes on under the status bar, the
 * navigation bar and the camera's cutout. The content view is padded by all of them and by the
 * keyboard, so the WebView is sized to the part a person sees: the page is a plain full-height
 * layout, with no safe-area padding and no keyboard handling of its own, and nothing pans or jumps
 * when the keyboard comes up. The padding shows the page's own dark ground.
 */
class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // The page is always dark, so the bars' icons are always light.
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

  private companion object {
    /** The chat's ground, `--lx-bg` on the phone: true black, no light on an OLED screen. */
    const val GROUND = 0xFF000000.toInt()
  }
}
