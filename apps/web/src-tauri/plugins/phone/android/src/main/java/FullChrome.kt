package ai.localix.code.phone

import android.graphics.Bitmap
import android.net.Uri
import android.os.Message
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * The window client of the app's own page: a film's full screen is the app's (`FullScreen`), and all
 * the rest the shell's own client's, handed on as it came. The web view offers full screen only to a
 * client with both of its methods, and the shell's sends the video back at once; in a release its
 * second method, which does nothing of its own, is taken out by the build and the button is grey.
 */
internal class FullChrome(
  private val inner: WebChromeClient,
  private val full: FullScreen,
) : WebChromeClient() {
  override fun onShowCustomView(view: View, callback: CustomViewCallback) = full.show(view, callback)

  override fun onHideCustomView() = full.end()

  override fun onProgressChanged(view: WebView?, progress: Int) =
    inner.onProgressChanged(view, progress)

  override fun onReceivedTitle(view: WebView?, title: String?) = inner.onReceivedTitle(view, title)

  override fun onReceivedIcon(view: WebView?, icon: Bitmap?) = inner.onReceivedIcon(view, icon)

  override fun onReceivedTouchIconUrl(view: WebView?, url: String?, precomposed: Boolean) =
    inner.onReceivedTouchIconUrl(view, url, precomposed)

  override fun onCreateWindow(view: WebView?, dialog: Boolean, gesture: Boolean, made: Message?) =
    inner.onCreateWindow(view, dialog, gesture, made)

  override fun onRequestFocus(view: WebView?) = inner.onRequestFocus(view)

  override fun onCloseWindow(window: WebView?) = inner.onCloseWindow(window)

  override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?) =
    inner.onJsAlert(view, url, message, result)

  override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?) =
    inner.onJsConfirm(view, url, message, result)

  override fun onJsPrompt(
    view: WebView?,
    url: String?,
    message: String?,
    first: String?,
    result: JsPromptResult?,
  ) = inner.onJsPrompt(view, url, message, first, result)

  override fun onJsBeforeUnload(view: WebView?, url: String?, message: String?, result: JsResult?) =
    inner.onJsBeforeUnload(view, url, message, result)

  override fun onGeolocationPermissionsShowPrompt(
    origin: String?,
    callback: GeolocationPermissions.Callback?,
  ) = inner.onGeolocationPermissionsShowPrompt(origin, callback)

  override fun onGeolocationPermissionsHidePrompt() = inner.onGeolocationPermissionsHidePrompt()

  override fun onPermissionRequest(request: PermissionRequest?) = inner.onPermissionRequest(request)

  override fun onPermissionRequestCanceled(request: PermissionRequest?) =
    inner.onPermissionRequestCanceled(request)

  override fun onConsoleMessage(message: ConsoleMessage?) = inner.onConsoleMessage(message)

  override fun getDefaultVideoPoster(): Bitmap? = inner.getDefaultVideoPoster()

  override fun getVideoLoadingProgressView(): View? = inner.getVideoLoadingProgressView()

  override fun getVisitedHistory(callback: ValueCallback<Array<String>>?) =
    inner.getVisitedHistory(callback)

  override fun onShowFileChooser(
    view: WebView?,
    done: ValueCallback<Array<Uri>>?,
    wanted: FileChooserParams?,
  ) = inner.onShowFileChooser(view, done, wanted)

  companion object {
    /** Puts one over `web`'s own client. Where the phone's web view does not say which that is, the
     *  page goes on without full screen: a client in the dark would lose the shell's file picker. */
    fun over(web: WebView, full: FullScreen) {
      if (!WebViewFeature.isFeatureSupported(WebViewFeature.GET_WEB_CHROME_CLIENT)) return
      val inner = WebViewCompat.getWebChromeClient(web) ?: return
      web.webChromeClient = FullChrome(inner, full)
    }
  }
}
