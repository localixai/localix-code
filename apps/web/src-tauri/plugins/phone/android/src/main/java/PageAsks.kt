package ai.localix.code.phone

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.net.Uri
import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.webkit.HttpAuthHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.roundToInt

/**
 * What a web page (`PageView`) asks the person, put by the system's own means: the files its field
 * wants (the system's picker, which hands the page those files alone, never this app's own:
 * `anothersFile`), a name and password a server wants, and a video over the whole screen, which
 * Back brings back into the page. The page's `alert`, `confirm` and `prompt` are the web view's own
 * dialogs, which name the site.
 */
internal class PageAsks(private val activity: Activity) {
  private var picking: ActivityResultLauncher<android.content.Intent>? = null
  private var picked: ValueCallback<Array<Uri>>? = null
  private var shown: View? = null
  private var shownDone: WebChromeClient.CustomViewCallback? = null
  private var back: OnBackPressedCallback? = null
  private var dialog: AlertDialog? = null

  /** Opens the system's picker for `wanted`; false where the phone has none. */
  fun files(
    wanted: WebChromeClient.FileChooserParams,
    done: ValueCallback<Array<Uri>>,
  ): Boolean {
    val host = activity as? ComponentActivity ?: return false
    // One picker at a time: a page that asked again gave up on the first.
    picked?.onReceiveValue(null)
    picked = done
    val launcher = picking ?: host.activityResultRegistry.register(
      "localix-page-files-${NEXT.incrementAndGet()}",
      ActivityResultContracts.StartActivityForResult(),
    ) { result ->
      val files = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        // The web view opens them as this app: one of the app's own files would leave with the page.
        ?.filter { anothersFile(it.scheme, it.authority, activity.packageName) }
        ?.ifEmpty { null }
      picked?.onReceiveValue(files?.toTypedArray())
      picked = null
    }.also { picking = it }
    return try {
      launcher.launch(wanted.createIntent())
      true
    } catch (_: ActivityNotFoundException) {
      picked = null
      false
    }
  }

  /** Asks the name and password `host` wants. */
  fun signIn(host: String, handler: HttpAuthHandler) {
    val name = EditText(activity).apply {
      hint = "Name"
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
    }
    val word = EditText(activity).apply {
      hint = "Password"
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
    }
    val edge = (activity.resources.displayMetrics.density * EDGE_DP).roundToInt()
    val fields = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(edge, 0, edge, 0)
      addView(name)
      addView(word)
    }
    dialog?.cancel()
    dialog = AlertDialog.Builder(activity)
      .setTitle("Sign in to $host")
      .setView(fields)
      .setPositiveButton("Sign In") { _, _ ->
        handler.proceed(name.text.toString(), word.text.toString())
      }
      .setNegativeButton("Cancel") { asked, _ -> asked.cancel() }
      .setOnCancelListener { handler.cancel() }
      .show()
  }

  /** Puts the page's video over the whole screen, the system's bars away. */
  fun full(view: View, done: WebChromeClient.CustomViewCallback) {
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
      override fun handleOnBackPressed() = windowed()
    }.also { (activity as? ComponentActivity)?.onBackPressedDispatcher?.addCallback(it) }
  }

  /** Brings the video back into its page. */
  fun windowed() {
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

  /** The page ends: what it asked is given up. */
  fun end() {
    windowed()
    dialog?.cancel()
    dialog = null
    picked?.onReceiveValue(null)
    picked = null
    picking?.unregister()
    picking = null
  }

  private companion object {
    /** A dialog's own side padding, as the system's dialogs have it. */
    const val EDGE_DP = 20f
    val NEXT = AtomicInteger()
  }
}
