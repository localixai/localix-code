/**
 * Coming back to the app (from the browser after a sign-in, from another app): the page is laid
 * out again. The phone's web view may keep the sizes it had while hidden and show a sheet cut
 * short until something moves; a resize makes every sheet measure itself. Painting it anew is
 * the window's part (MainActivity's onResume): a change made from the page to force a repaint
 * left a whole white page on a phone.
 */
export function watchResume(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    window.dispatchEvent(new Event('resize'))
  })
}
