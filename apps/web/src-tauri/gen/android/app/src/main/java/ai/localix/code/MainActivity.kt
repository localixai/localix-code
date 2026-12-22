package ai.localix.code

import android.content.Intent
import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  /**
   * What the app was opened by is kept as its intent. Android may have ended the app and kept its
   * window: it then makes the window by the old intent and hands over the new one before any
   * plugin is there to hear it, and the plugins read this one as they load.
   */
  override fun onNewIntent(intent: Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }
}
