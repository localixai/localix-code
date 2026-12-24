package ai.localix.code.phone

import android.app.Activity
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/** The APK of the app's own update, downloaded and checked by the Rust side. */
@InvokeArg
class ApkArgs {
  lateinit var path: String
}

/** A text for the keystore to seal or open (`KeptSeal`). */
@InvokeArg
class SealArgs {
  lateinit var text: String
}

/** Arguments to start a streaming save into Android Downloads (`Downloads`). */
@InvokeArg
class DownloadBeginArgs {
  lateinit var name: String
  var mime: String = "application/octet-stream"
}

/** Arguments to append one Base64 chunk to an active download session. */
@InvokeArg
class DownloadWriteArgs {
  lateinit var id: String
  lateinit var data: String
}

/** Arguments naming an active download session to finish or abort. */
@InvokeArg
class DownloadIdArgs {
  lateinit var id: String
}

/** Arguments to open or share a saved download URI. */
@InvokeArg
class DownloadOpenArgs {
  lateinit var uri: String
  var mime: String = "*/*"
  var name: String = ""
}

/** What the foreground service shows; no text stops it. */
@InvokeArg
class KeepArgs {
  var now: KeptWords? = null
}

/** The channel Kotlin tells Rust on: the notices tapped (`Notices`), or the presses of Stop. */
@InvokeArg
class ListenArgs {
  lateinit var events: Channel
}

/** One waiting notice from the page (`WaitingNotice`). */
@InvokeArg
class NoticeArg {
  lateinit var key: String
  lateinit var title: String
  lateinit var body: String
  var category: String? = null
  var group: String? = null
  /** What the person may answer on the notice itself (`NoticeAnswers`). */
  var answers: List<String> = emptyList()
  /** A question's choices, a button each. */
  var picks: List<PickArg> = emptyList()
  var ask: String? = null
}

/** One choice of a question (`NoticePick`). */
@InvokeArg
class PickArg {
  lateinit var value: String
  lateinit var label: String
}

/** What the agents do now (`WorkNow`); no title: nothing. */
@InvokeArg
class WorkArgs {
  var title: String? = null
  var detail: String = ""
  var done: Int = 0
  var all: Int = 0
}

/** One of the last chats, for the icon's menu (`Shortcuts`). */
@InvokeArg
class RecentArg {
  lateinit var id: String
  lateinit var title: String
  lateinit var link: String
}

@InvokeArg
class RecentsArgs {
  var now: List<RecentArg> = emptyList()
}

/** The active waiting notices list synced from the page (`Notices`). */
@InvokeArg
class NoticesArgs {
  var now: List<NoticeArg> = emptyList()
}

/**
 * The app's one window, as the plugin finds it when its page is made. Drawn edge to edge, which
 * Android 15 and later require, the window is no longer made smaller for the on-screen keyboard
 * and the page goes on under the status bar, the navigation bar and the camera's cutout. The
 * content view is padded by all of them and by the keyboard, so the WebView is sized to the part
 * a person sees: the page is a plain full-height layout with no safe-area padding and no keyboard
 * handling of its own, and nothing pans or jumps when the keyboard comes up. The padding shows the
 * page's own ground, the very colour the page paints (`LocalixWindow.setGround`, kept once told),
 * so no strip of a near colour shows at the screen's foot or top; `setLight` turns the bars'
 * icons dark on a light ground.
 *
 * The strips at the screen's edges where the system's Back gesture starts (its gesture insets,
 * which follow the person's Back sensitivity and are none with the three buttons) are measured in
 * the page's pixels and told to it (`localix-edges`), so the page's own swipes leave them to the
 * system rather than fight it. None is taken from the system: an exclusion would take the
 * person's Back away along that edge, and Android allows it only along a part of the edge.
 * The page takes Back through `BackFollow`, which tells it the gesture as it goes.
 *
 * Its commands are the Rust side's: the servers this phone runs (`LocalServers`), the app's own
 * update (`AppInstaller`), the Keystore that seals the page's kept secrets (`KeptSeal`), the saved
 * files (`Downloads`), the notices and what the agents do (`Notices`), what other apps share
 * (`SharedIn`) and the last chats in the icon's menu (`Shortcuts`). The page has no permission for
 * any of them.
 */
@TauriPlugin
class PhonePlugin(private val activity: Activity) : Plugin(activity) {
  /** The page's view, painted anew when the app comes back to the front. */
  private var web: WebView? = null
  private val servers = LocalServers(activity)
  private val installer = AppInstaller(activity)
  private val downloads = Downloads(activity)
  private val notices = Notices(activity)
  private val shortcuts = Shortcuts(activity.applicationContext)
  private val shared = SharedIn(activity) {
    // The page may not be there yet: it asks once by itself as it opens.
    web?.evaluateJavascript("window.dispatchEvent(new Event('localix-shared'))", null)
  }
  private val back = (activity as? ComponentActivity)?.let { BackFollow(it) { web } }
  /** Single background worker so download chunks and APK installs run strictly in order. */
  private val io: ExecutorService = Executors.newSingleThreadExecutor()
  /** The edges' strips, as JSON in the page's pixels, as last measured; empty before the first. */
  @Volatile private var edges = ""
  /** The page's own ground as it last told it; none before it does. */
  @Volatile private var ground: Int? = null

  override fun load(webView: WebView) {
    web = webView
    // Until the page tells its own, the phone's ground of the system's scheme: the window's theme
    // paints the same behind the splash, so one colour stands from the splash to the first frame.
    val night = (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
      Configuration.UI_MODE_NIGHT_YES
    val barStyle = if (night) {
      SystemBarStyle.dark(Color.TRANSPARENT)
    } else {
      SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
    }
    (activity as? ComponentActivity)?.enableEdgeToEdge(
      statusBarStyle = barStyle,
      navigationBarStyle = barStyle,
    )
    val first = if (night) GROUND else LIGHT
    val content = activity.findViewById<View>(android.R.id.content)
    content.setBackgroundColor(first)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val edges = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
      tellEdges(insets.getInsets(WindowInsetsCompat.Type.systemGestures()), edges)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
    // The web view's own ground until the page paints: the page's, so nothing grey flashes
    // between the splash and the first screen.
    webView.setBackgroundColor(first)
    webView.addJavascriptInterface(Bridge(), "LocalixWindow")
    notices.handleIntent(activity.intent)
    shared.handleIntent(activity.intent)
    shortcuts.begin()
  }

  /**
   * The gesture strips inside the page: what of each lies past the padding already kept for the
   * bars, in the page's pixels (the density's), told when they change.
   */
  private fun tellEdges(gestures: androidx.core.graphics.Insets, padded: androidx.core.graphics.Insets) {
    val density = activity.resources.displayMetrics.density
    val left = maxOf(0, gestures.left - padded.left) / density
    val right = maxOf(0, gestures.right - padded.right) / density
    val next = JSONObject().put("left", left.toDouble()).put("right", right.toDouble()).toString()
    if (next == edges) return
    edges = next
    web?.evaluateJavascript(
      "window.dispatchEvent(new CustomEvent('localix-edges',{detail:${JSONObject.quote(next)}}))",
      null,
    )
  }

  override fun onPause(activity: AppCompatActivity) {
    if (activity !== this.activity) return
    notices.setForeground(false)
  }

  /**
   * Back from another app (the browser, after a sign-in), the web view may show what it drew
   * before or nothing at all until a touch moves something: it is asked to lay itself out and
   * draw again once the window is back.
   */
  override fun onResume(activity: AppCompatActivity) {
    notices.setForeground(true)
    web?.post {
      web?.requestLayout()
      web?.invalidate()
    }
  }

  override fun onNewIntent(intent: Intent) {
    notices.handleIntent(intent)
    shared.handleIntent(intent)
  }

  /**
   * Android tells every window's end to the plugins of the window that stands now: opened anew
   * while the last one still closes, the app hears that one's end, which is not its own.
   */
  override fun onDestroy(activity: AppCompatActivity) {
    if (activity !== this.activity) return
    web?.removeJavascriptInterface("LocalixWindow")
    activity.findViewById<View>(android.R.id.content)?.let { content ->
      ViewCompat.setOnApplyWindowInsetsListener(content, null)
    }
    io.shutdownNow()
    installer.close()
    downloads.closeAll()
    notices.detach()
    web = null
  }

  @Command
  fun paths(invoke: Invoke) {
    invoke.resolve(servers.paths())
  }

  @Command
  fun resolvers(invoke: Invoke) {
    invoke.resolve(servers.resolvers())
  }

  @Command
  fun keep(invoke: Invoke) {
    servers.keep(invoke.parseArgs(KeepArgs::class.java).now)
    invoke.resolve()
  }

  @Command
  fun notifications(invoke: Invoke) {
    servers.askNotifications()
    invoke.resolve()
  }

  /** Registers the channel used to report tapped Android notifications back to Rust. */
  @Command
  fun noticeListen(invoke: Invoke) {
    notices.listen(invoke.parseArgs(ListenArgs::class.java).events)
    invoke.resolve()
  }

  /** Syncs the page's waiting notices with Android's NotificationManager (`Notices`). */
  @Command
  fun notices(invoke: Invoke) {
    val items = invoke.parseArgs(NoticesArgs::class.java).now
    val listening = notices.sync(items)
    invoke.resolve(JSObject().put("listening", listening))
  }

  /** Takes what the agents do now, shown while the person is away (`KeepAliveService`). */
  @Command
  fun working(invoke: Invoke) {
    val now = invoke.parseArgs(WorkArgs::class.java)
    notices.working(now.title?.let { Work(it, now.detail, now.done, now.all) })
    invoke.resolve()
  }

  /** Shows the project's last chats in the menu of the app's icon (`Shortcuts`). */
  @Command
  fun recents(invoke: Invoke) {
    shortcuts.show(invoke.parseArgs(RecentsArgs::class.java).now)
    invoke.resolve()
  }

  /** Gives the page what other apps shared into this one (`SharedIn`). */
  @Command
  fun takeShared(invoke: Invoke) {
    runInTurn(invoke) { shared.take() }
  }

  /** Hands the app's checked update to Android's installer (`AppInstaller`). */
  @Command
  fun installApk(invoke: Invoke) {
    val path = invoke.parseArgs(ApkArgs::class.java).path
    // Writing a large APK into the session takes a moment: never on the main thread.
    inTurn(invoke) { installer.install(path, invoke) }
  }

  /** Answered with what came of an update the installer asked the person about. */
  @Command
  fun waitInstall(invoke: Invoke) {
    installer.waitAfter(invoke)
  }

  /** The page's kept secrets sealed by the app's Keystore key, for the Rust side's file. */
  @Command
  fun seal(invoke: Invoke) {
    val text = invoke.parseArgs(SealArgs::class.java).text
    invoke.answer { JSObject().put("text", KeptSeal.seal(text)) }
  }

  /** A sealed text opened by the same key; rejected when this phone's key does not open it. */
  @Command
  fun open(invoke: Invoke) {
    val text = invoke.parseArgs(SealArgs::class.java).text
    invoke.answer { JSObject().put("text", KeptSeal.open(text)) }
  }

  /** Tells Rust each press of Stop in the service's notification from now on. */
  @Command
  fun stopListen(invoke: Invoke) {
    KeepAliveService.stops = invoke.parseArgs(ListenArgs::class.java).events
    invoke.resolve()
  }

  /** Starts a streaming save into `Downloads/Localix Code` (`Downloads`). */
  @Command
  fun downloadBegin(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadBeginArgs::class.java)
    runInTurn(invoke) { JSObject().put("id", downloads.begin(args.name, args.mime)) }
  }

  /** Appends one Base64 chunk to an open save session. */
  @Command
  fun downloadWrite(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadWriteArgs::class.java)
    runInTurn(invoke) {
      downloads.write(args.id, args.data)
      JSObject()
    }
  }

  /** Finalizes a download session so it becomes visible in Files and posts a quiet notice. */
  @Command
  fun downloadFinish(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadIdArgs::class.java)
    runInTurn(invoke) { downloads.finish(args.id) }
  }

  /** Aborts an open download session and deletes its pending row or partial file. */
  @Command
  fun downloadAbort(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadIdArgs::class.java)
    runInTurn(invoke) {
      downloads.abort(args.id)
      JSObject()
    }
  }

  /** Opens a saved download URI with the device's viewer or installer. */
  @Command
  fun downloadOpen(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadOpenArgs::class.java)
    invoke.answer {
      downloads.open(args.uri, args.mime)
      JSObject()
    }
  }

  /** Shares a saved download URI through Android's Share sheet. */
  @Command
  fun downloadShare(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadOpenArgs::class.java)
    invoke.answer {
      downloads.share(args.uri, args.mime, args.name)
      JSObject()
    }
  }

  /** Answers with what `work` gives, done on the background worker in turn. */
  private fun runInTurn(invoke: Invoke, work: () -> JSObject) = inTurn(invoke) { invoke.answer(work) }

  /** Hands `work` to the background worker, or says that the app is closing. */
  private fun inTurn(invoke: Invoke, work: () -> Unit) {
    try {
      io.execute(work)
    } catch (_: RejectedExecutionException) {
      invoke.reject("the app is closing")
    }
  }

  /**
   * What the page may tell the window: a touch to play (`Haptics`), whether its ground is light,
   * to step behind the other apps when Back has nothing left to close (the app is not closed:
   * the phone's server runs in it), that it takes Back, and what the edges' strips are. Nothing
   * else is exposed.
   */
  inner class Bridge {
    /** Plays one of the page's touches by its name; called straight from the page, so it is felt
     * with the tap and not a round trip later. */
    @JavascriptInterface
    fun feel(touch: String) {
      activity.runOnUiThread { Haptics.play(web ?: activity.window.decorView, touch) }
    }

    /** The page takes the system's Back from now on, told as it goes (`BackFollow`). */
    @JavascriptInterface
    fun takeBack() {
      back?.take()
    }

    /** Whether Back would leave the app now (`BackFollow.leaves`). */
    @JavascriptInterface
    fun backLeaves(leaves: Boolean) {
      back?.leaves(leaves)
    }

    /** The edges' strips the system keeps for its Back gesture, in the page's pixels. */
    @JavascriptInterface
    fun edges(): String = edges

    /**
     * The page's own field took the caret while a web page over it had the keys: the app's view
     * takes them, and the keyboard rises for it.
     */
    @JavascriptInterface
    fun keys() {
      activity.runOnUiThread {
        val view = web ?: return@runOnUiThread
        view.requestFocus()
        WindowCompat.getInsetsController(activity.window, view).show(WindowInsetsCompat.Type.ime())
      }
    }

    @JavascriptInterface
    fun toBack() {
      activity.runOnUiThread { activity.moveTaskToBack(true) }
    }

    /** The page's own ground, `#rrggbb`, under the bars and behind the web view, so no strip of
     *  a near colour shows at the screen's foot or top. */
    @JavascriptInterface
    fun setGround(hex: String) {
      val colour = runCatching { Color.parseColor(hex) }.getOrNull() ?: return
      ground = colour
      activity.runOnUiThread {
        activity.findViewById<View>(android.R.id.content).setBackgroundColor(colour)
        web?.setBackgroundColor(colour)
      }
    }

    @JavascriptInterface
    fun setLight(light: Boolean) {
      activity.runOnUiThread {
        // The page's own ground once it told it (`setGround`), so a scheme told again never
        // paints the shell's near one over it.
        activity.findViewById<View>(android.R.id.content)
          .setBackgroundColor(ground ?: if (light) LIGHT else GROUND)
        WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
          isAppearanceLightStatusBars = light
          isAppearanceLightNavigationBars = light
        }
      }
    }
  }

  private companion object {
    /** The phone's dark ground (`--lx-ground` of the token sheet's phone block), so the bars,
     *  the splash and the page read as one; the theme's `values-night` paints the same. */
    const val GROUND = 0xFF000000.toInt()
    /** The phone's light ground, when the person's colour mode is light (`values`). */
    const val LIGHT = 0xFFF7F7F7.toInt()
  }
}
