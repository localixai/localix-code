package ai.localix.code.phone

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Message
import android.view.View
import android.webkit.HttpAuthHandler
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.tauri.plugin.JSObject
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

/**
 * One web page inside the window (TERM-136): a `WebView` of its own in a slot laid over the
 * page's place (`show`), above the app's web view, and what it says told to the shell as it goes
 * (`say`, each word naming the page): a load started and committed, its facts (address, title,
 * loading, Back, Forward), why its main frame failed, a file it came to, an address it asked a
 * new window for, and the pick's post. What it asks the person (files, a name and password) is
 * `PageAsks`', and its video over the whole screen `FullScreen`'s.
 *
 * A page reaches nothing of the app: no interface of the app's is added to it, it has no file or
 * content access, no mixed content, its cookies and storage are a profile of their own where the
 * phone's web view has profiles, and it loads only the schemes the shell names (anything else,
 * such as `intent:` or `file:`, is refused). A new window is never made: its address goes to the
 * shell, which opens it as a page tab, and only when a person's tap asked for it. One the page's
 * script opens as a small window (a site's sign-in) is a view over the page in its own place, held
 * to the same rules and tied to the page as the web ties them, so the sign-in comes back to it:
 * while it stands it is the page (`top`), and it goes as it closes itself or by Back. The app's
 * scripts (find, pick) run in the page's own world, since Android has no world of their own, so
 * the page's own scripts share it and can post a pick of their own. The pick answers through a
 * listener (`localixPages`) heard from the main frame alone, once, while a pick of the app's is
 * under way, and never past 64 KiB; the shell holds a post to the pick's ask and the page's
 * origin, and names the chip by the page it shows.
 */
@SuppressLint("SetJavaScriptEnabled")
class PageView(
  private val activity: Activity,
  private val id: String,
  private val schemes: Set<String>,
  private val tell: (JSObject) -> Unit,
  /** Takes the page away once its renderer ended (`PagesPlugin`), as a closed page goes. */
  private val gone: () -> Unit,
) {
  /** The page's place: it clips the view, which may be laid out larger and scaled down. */
  val slot = FrameLayout(activity)
  private val web = WebView(activity)
  /** The small window the page's script opened, over the page; none most of the time. */
  private var small: WebView? = null
  /** What the person sees and acts on: the small window while there is one, else the page. */
  private val top get() = small ?: web
  /** Whether the pick's post can come back: the phone's web view has the listener. */
  val messages: Boolean
  private var loading = false
  /** The address whose load failed: its error page commits with no new load started. */
  private var failed: String? = null
  /** The address the main frame goes to now, which a certificate's refusal is held to. */
  private var going: String? = null
  private var ended = false
  /** Whether a pick of the app's is under way: a post is heard only then, once. */
  private var picking = false
  private val asks = PageAsks(activity)
  private val full = FullScreen(activity)
  private val network = LocalNetwork(activity)

  init {
    messages = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
    ownProfile(web)
    dress(web)
    slot.clipChildren = true
    slot.visibility = View.GONE
    slot.addView(web, FrameLayout.LayoutParams(0, 0))
  }

  /** The rules every view of the page is held to, the page's own and its small window's. */
  private fun dress(view: WebView) {
    view.settings.apply {
      javaScriptEnabled = true
      // Named as the phone's own browser is: by the web view's mark some sites refuse a sign-in.
      userAgentString = userAgentString.replace("; wv)", ")").replace(VERSION_MARK, "")
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      setGeolocationEnabled(false)
      setSupportMultipleWindows(true)
      javaScriptCanOpenWindowsAutomatically = true
      useWideViewPort = true
      loadWithOverviewMode = true
      builtInZoomControls = true
      displayZoomControls = false
    }
    if (messages) {
      // Every origin gets the object, since a page goes anywhere; what it carries is held to the
      // page's own origin by the shell, and a frame's post is never heard.
      WebViewCompat.addWebMessageListener(view, "localixPages", setOf("*")) {
          from, message, origin, main, _ ->
        val body = message.data
        // Only one post of the main frame while a pick is under way, never one too long to read:
        // the rest is no flood the shell hears. The shell holds what comes to the pick's ask.
        if (from === top && main && picking && body != null && body.length <= MOST_POSTED) {
          picking = false
          say("posted", JSObject().put("body", body).put("origin", origin.toString()))
        }
      }
    }
    view.webViewClient = Client()
    view.webChromeClient = Chrome()
    view.setDownloadListener { url, _, disposition, mime, _ ->
      val name = URLUtil.guessFileName(url, disposition, mime)
      say("download", JSObject().put("url", url).put("name", name))
    }
  }

  /** The page's script opens a small window: a view over the page, laid as the page is. */
  private fun openSmall(result: Message) {
    val view = WebView(activity)
    ownProfile(view)
    dress(view)
    small = view
    slot.addView(view, web.layoutParams)
    like(view)
    (result.obj as? WebView.WebViewTransport)?.webView = view
    result.sendToTarget()
  }

  /** The small window goes, and the page under it is told as it is now. */
  private fun closeSmall() {
    val view = small ?: return
    small = null
    slot.removeView(view)
    undress(view)
    // Not under the view's own call, which may be what closed it.
    slot.post { view.destroy() }
    failed = null
    loading = false
    picking = false
    say("started")
    say("committed")
    facts()
  }

  /** Lets go of what the view tells. */
  private fun undress(view: WebView) {
    view.stopLoading()
    if (messages) WebViewCompat.removeWebMessageListener(view, "localixPages")
    view.webViewClient = WebViewClient()
    view.webChromeClient = null
    view.setDownloadListener(null)
  }

  /** Draws the small window at the page's own scale. */
  private fun like(view: WebView) {
    view.pivotX = 0f
    view.pivotY = 0f
    view.scaleX = web.scaleX
    view.scaleY = web.scaleY
  }

  /** Loads `url`, which the shell let through. */
  fun load(url: String) {
    closeSmall()
    starting(url)
    network.before(url) { if (!ended) web.loadUrl(url) }
  }

  /** Back, Forward, Reload or Stop. */
  fun go(step: String) {
    when (step) {
      "back" -> when {
        top.canGoBack() -> { starting(null); top.goBack() }
        else -> closeSmall()
      }
      "forward" -> if (top.canGoForward()) { starting(null); top.goForward() }
      "reload" -> {
        // The page that did not come is at the address that failed, not at the view's.
        val url = failed ?: top.url
        starting(url)
        network.before(url) { if (!ended) top.reload() }
      }
      "stop" -> { top.stopLoading(); loading = false; facts() }
    }
  }

  /** Runs one of the app's scripts in the page, a pick's when `pick`; `done` gets its value as
   * JSON. */
  fun run(script: String, pick: Boolean, done: (String?) -> Unit) {
    if (ended) return done(null)
    if (pick) picking = true
    top.evaluateJavascript(script, done)
  }

  /** Lays the page as the shell worked it out, or hides it with nothing. */
  fun show(shown: PageShown?) {
    if (shown == null) {
      slot.visibility = View.GONE
      return
    }
    val (width, height) = px(shown.slot.width) to px(shown.slot.height)
    slot.layoutParams = FrameLayout.LayoutParams(width, height).apply {
      leftMargin = px(shown.slot.x)
      topMargin = px(shown.slot.y)
    }
    web.layoutParams = FrameLayout.LayoutParams(px(shown.layout[0]), px(shown.layout[1])).apply {
      leftMargin = px(shown.view.x)
      topMargin = px(shown.view.y)
    }
    web.pivotX = 0f
    web.pivotY = 0f
    web.scaleX = shown.scale.toFloat()
    web.scaleY = shown.scale.toFloat()
    small?.let { it.layoutParams = web.layoutParams; like(it) }
    slot.visibility = View.VISIBLE
  }

  /** Pauses this page's WebView while the hosting activity is backgrounded. */
  fun pause() {
    if (ended) return
    web.onPause()
    small?.onPause()
  }

  /** Resumes this page's WebView when the hosting activity returns to the foreground. */
  fun resume() {
    if (ended) return
    web.onResume()
    small?.onResume()
  }

  /** The page ends: its view and what it holds go. */
  fun end() {
    if (ended) return
    ended = true
    full.end()
    asks.end()
    network.end()
    slot.removeAllViews()
    listOfNotNull(small, web).forEach { undress(it); it.destroy() }
    small = null
  }

  private fun px(value: Double): Int = value.roundToInt().coerceAtLeast(0)

  /** A load the app asked starts: what kept the last one from coming is said no more. */
  private fun starting(url: String?) {
    failed = null
    going = url
    loading = true
    say("started")
    facts()
  }

  private fun allowed(url: Uri): Boolean = url.scheme?.lowercase() in schemes

  private fun say(kind: String, words: JSObject = JSObject()) {
    if (ended) return
    tell(words.put("id", id).put("kind", kind))
  }

  private fun facts() {
    if (ended) return
    say(
      "changed",
      JSObject()
        .put("url", shownUrl(top.url, going, small != null))
        .put("title", top.title ?: "")
        .put("loading", loading)
        .put("back", small != null || web.canGoBack())
        .put("forward", top.canGoForward()),
    )
  }

  private inner class Client : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      if (!allowed(request.url)) return true
      if (view === top && request.isForMainFrame) {
        failed = null
        going = request.url.toString()
      }
      return false
    }

    /** The main frame's navigation committed: a document of its own. An error page commits too,
     * at the address that failed, with no new load started. */
    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
      if (!allowed(Uri.parse(url))) return view.stopLoading()
      if (view !== top) return
      loading = true
      // The pick went with the document it ran in.
      picking = false
      if (url != failed) {
        failed = null
        say("started")
      }
      say("committed")
      facts()
    }

    override fun onPageFinished(view: WebView, url: String) {
      if (view !== top) return
      loading = false
      facts()
    }

    /** A step in the history, a same-document one too (a hash, `history.pushState`): the
     * address, Back and Forward as they are now. */
    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
      if (view === top) facts()
    }

    override fun onReceivedError(
      view: WebView,
      request: WebResourceRequest,
      error: WebResourceError,
    ) {
      if (view !== top || !request.isForMainFrame) return
      failed = request.url.toString()
      loading = false
      val said = error.description.toString()
      // The phone kept the address from the app: its own word, as the web view's says nothing of it.
      val code = if (network.closed(failed)) LOCAL_CLOSED else error.errorCode
      say("failed", JSObject().put("code", code).put("said", said))
      facts()
    }

    override fun onReceivedHttpAuthRequest(
      view: WebView,
      handler: HttpAuthHandler,
      host: String,
      realm: String,
    ) = if (slot.visibility == View.VISIBLE) asks.signIn(host, handler) else handler.cancel()

    /** A certificate the system does not trust is refused, never passed over. */
    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
      handler.cancel()
      if (view !== top || (error.url != going && error.url != view.url)) return
      failed = error.url
      loading = false
      val words = JSObject().put("code", ERROR_FAILED_SSL_HANDSHAKE)
      say("failed", words.put("said", "net::ERR_CERT_INVALID"))
      facts()
    }

    /** The page's renderer ended: the shell is told the page is gone, and it is taken away as a
     * closed page is; the app goes on. */
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      // The small window's alone: the page under it goes on.
      if (view === small) {
        closeSmall()
        return true
      }
      say("gone")
      gone()
      return true
    }
  }

  private inner class Chrome : WebChromeClient() {
    /** The small window closed itself, its work done. */
    override fun onCloseWindow(window: WebView) {
      if (window === small) closeSmall()
    }

    override fun onShowFileChooser(
      view: WebView,
      done: ValueCallback<Array<Uri>>,
      wanted: FileChooserParams,
    ): Boolean = asks.files(wanted, done)

    override fun onShowCustomView(view: View, done: CustomViewCallback) = full.show(view, done)

    override fun onHideCustomView() = full.end()

    override fun onReceivedTitle(view: WebView, title: String?) {
      if (view === top) facts()
    }

    /** The main frame's load is whole at 100: the backstop for an `onPageFinished` that does not
     * come (a load the view ends on its own). */
    override fun onProgressChanged(view: WebView, progress: Int) {
      if (view !== top || progress < 100 || !loading) return
      loading = false
      facts()
    }

    /**
     * A link or a script asks for a new window. A small one of the page's script (`dialog`, a
     * site's sign-in) is a view over the page, one at a time. For any other none is made: a view of
     * no window's takes the first address the new window would load, which the shell opens as a
     * page tab, and ends.
     */
    override fun onCreateWindow(
      view: WebView,
      dialog: Boolean,
      gesture: Boolean,
      result: Message,
    ): Boolean {
      if (!gesture) return false
      if (dialog && small == null) {
        openSmall(result)
        return true
      }
      val catcher = WebView(activity)
      ownProfile(catcher)
      val done = AtomicBoolean(false)
      fun destroyCatcher() {
        catcher.stopLoading()
        catcher.webViewClient = WebViewClient()
        catcher.destroy()
      }
      val timeout = Runnable {
        if (done.compareAndSet(false, true)) destroyCatcher()
      }
      fun catchUrl(url: String) {
        if (!done.compareAndSet(false, true)) return
        catcher.removeCallbacks(timeout)
        say("window", JSObject().put("url", url))
        catcher.post { destroyCatcher() }
      }
      catcher.webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
          catchUrl(request.url.toString())
          return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
          view.stopLoading()
          catchUrl(url)
        }
      }
      catcher.postDelayed(timeout, POPUP_TIMEOUT_MS)
      (result.obj as? WebView.WebViewTransport)?.webView = catcher
      result.sendToTarget()
      return true
    }
  }

  private companion object {
    /** A device's address the phone keeps from the app, as the shell reads it (`state.rs`). */
    const val LOCAL_CLOSED = -1001

    /** The longest pick's post heard, as the shell's own bound (`watch.rs`, `MOST_POSTED`). */
    const val MOST_POSTED = 64 * 1024

    /** What the web view adds to its name and the phone's browser does not. */
    val VERSION_MARK = Regex("Version/[\\d.]+ ")

    /** The profile every page shares, apart from the app's own. */
    const val PROFILE = "localix-pages"

    /** How long a popup catcher WebView waits for its first navigation before self-destructing. */
    const val POPUP_TIMEOUT_MS = 10_000L

    /** Puts `view` in the pages' profile, where the phone's web view has profiles; it must come
     * before anything else is done with the view. */
    fun ownProfile(view: WebView) {
      if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return
      ProfileStore.getInstance().getOrCreateProfile(PROFILE)
      WebViewCompat.setProfile(view, PROFILE)
    }
  }
}
