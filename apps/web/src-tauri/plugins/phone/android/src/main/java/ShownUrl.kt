package ai.localix.code.phone

/**
 * The address a page is told by: `viewUrl`, the one its view has loaded, and before the first, the
 * one it is `going` to. A `small` window is never told by the latter: the page that opened it may
 * write into it before anything loads, and its words would stand under another site's name.
 */
internal fun shownUrl(viewUrl: String?, going: String?, small: Boolean): String {
  if (viewUrl != null) return viewUrl
  return if (small) "about:blank" else going.orEmpty()
}
