package ai.localix.code.phone

import android.app.Activity
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/** The channel every page's words go back to the shell by. */
@InvokeArg
class PageListenArgs {
  lateinit var events: Channel
}

/** A page to make: its id, what it loads first (none when the shell refused it), and the
 * schemes it may load. */
@InvokeArg
class PageOpenArgs {
  lateinit var id: String
  var url: String? = null
  var schemes: List<String> = emptyList()
}

@InvokeArg
class PageIdArgs {
  lateinit var id: String
}

@InvokeArg
class PageLoadArgs {
  lateinit var id: String
  lateinit var url: String
}

@InvokeArg
class PageGoArgs {
  lateinit var id: String
  lateinit var step: String
}

@InvokeArg
class PageRunArgs {
  lateinit var id: String
  lateinit var script: String
  /** Whether the script starts a pick, whose post the page then hears. */
  var pick = false
}

/** A rectangle in pixels of the pages' container (`laid.rs`, `Rect`). */
@InvokeArg
class PageFrame {
  var x = 0.0
  var y = 0.0
  var width = 0.0
  var height = 0.0
}

/** Where a page is laid, as the shell worked it out (`laid.rs`, `Laid`). */
@InvokeArg
class PageShown {
  var slot = PageFrame()
  var view = PageFrame()
  var layout = DoubleArray(2)
  var scale = 1.0
}

@InvokeArg
class PageShowArgs {
  lateinit var id: String
  var shown: PageShown? = null
}

/**
 * Web pages inside the window (TERM-136), as the shell asks them (`src/platform/android/pages`,
 * through the phone plugin's `pages`): each page a `WebView` of its own (`PageView`), laid in the
 * container the app's web view is the content of (the activity's content view), above it, over
 * the page's slot. The shell decides what a page may load and where it stands, and reads where
 * the app's web view is (`pageScreen`) to lay it; every word of a page's view goes back on the
 * one channel the shell gave (`pageListen`), each naming its page. The pages are made, laid and
 * ended on the main thread; a call is answered once that is done. The page has no permission for
 * any of these: they are the shell's.
 */
@TauriPlugin
class PagesPlugin(private val activity: Activity) : Plugin(activity) {
  /** The app's own web view, whose container the pages go into. */
  private var web: WebView? = null
  private var events: Channel? = null
  private val pages = HashMap<String, PageView>()

  override fun load(webView: WebView) {
    web = webView
  }

  override fun onPause(activity: AppCompatActivity) {
    if (activity !== this.activity) return
    pages.values.forEach { it.pause() }
  }

  override fun onResume(activity: AppCompatActivity) {
    pages.values.forEach { it.resume() }
  }

  /**
   * Android tells every window's end to the plugins of the window that stands now: opened anew
   * while the last one still closes, the app hears that one's end, which is not its own.
   */
  override fun onDestroy(activity: AppCompatActivity) {
    if (activity !== this.activity) return
    pages.keys.toList().forEach { forget(it) }
    web = null
    events = null
  }

  /** Runs `work` on the main thread and answers `invoke` with what it gave, or with why not. */
  private fun onMain(invoke: Invoke, work: () -> JSObject) {
    activity.runOnUiThread { invoke.answer(work) }
  }

  private fun page(id: String): PageView =
    pages[id] ?: throw IllegalStateException("no page $id")

  @Command
  fun pageListen(invoke: Invoke) {
    events = invoke.parseArgs(PageListenArgs::class.java).events
    invoke.resolve()
  }

  @Command
  fun pageOpen(invoke: Invoke) {
    val args = invoke.parseArgs(PageOpenArgs::class.java)
    onMain(invoke) {
      val container = web?.parent as? FrameLayout
        ?: throw IllegalStateException("the app's web view has no container for pages")
      val page = pages[args.id]
        ?: PageView(activity, args.id, args.schemes.toSet(), { said -> events?.send(said) }) {
          forget(args.id)
        }
      if (pages.put(args.id, page) == null) container.addView(page.slot)
      args.url?.let { page.load(it) }
      JSObject().put("messages", page.messages)
    }
  }

  /** The app's web view in its container's padded part, where the pages are laid, in pixels,
   * and the screen's pixels per CSS pixel. */
  @Command
  fun pageScreen(invoke: Invoke) {
    onMain(invoke) {
      val view = web ?: throw IllegalStateException("no web view yet")
      val container = view.parent as? ViewGroup
        ?: throw IllegalStateException("the app's web view has no container for pages")
      JSObject()
        .put("x", (view.left - container.paddingLeft).toDouble())
        .put("y", (view.top - container.paddingTop).toDouble())
        .put("width", view.width.toDouble())
        .put("height", view.height.toDouble())
        .put("density", activity.resources.displayMetrics.density.toDouble())
    }
  }

  @Command
  fun pageShow(invoke: Invoke) {
    val args = invoke.parseArgs(PageShowArgs::class.java)
    onMain(invoke) {
      page(args.id).show(args.shown)
      JSObject()
    }
  }

  @Command
  fun pageLoad(invoke: Invoke) {
    val args = invoke.parseArgs(PageLoadArgs::class.java)
    onMain(invoke) {
      page(args.id).load(args.url)
      JSObject()
    }
  }

  @Command
  fun pageGo(invoke: Invoke) {
    val args = invoke.parseArgs(PageGoArgs::class.java)
    onMain(invoke) {
      page(args.id).go(args.step)
      JSObject()
    }
  }

  /** Runs a script of the shell's (find, the pick) in a page: answered with its value as the web
   * view gives it, JSON, once it has run. */
  @Command
  fun pageRun(invoke: Invoke) {
    val args = invoke.parseArgs(PageRunArgs::class.java)
    activity.runOnUiThread {
      val page = pages[args.id]
      if (page == null) {
        invoke.reject("no page ${args.id}")
        return@runOnUiThread
      }
      page.run(args.script, args.pick) { value -> invoke.resolve(JSObject().put("value", value)) }
    }
  }

  @Command
  fun pageClose(invoke: Invoke) {
    val id = invoke.parseArgs(PageIdArgs::class.java).id
    onMain(invoke) {
      forget(id)
      JSObject()
    }
  }

  /** Page `id` goes: out of the container and the pages, its view ended. */
  private fun forget(id: String) {
    pages.remove(id)?.let { page ->
      (page.slot.parent as? ViewGroup)?.removeView(page.slot)
      page.end()
    }
  }
}
