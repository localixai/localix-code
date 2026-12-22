/**
 * How long a page waits for an answer of its relay or of its session service, so a request a
 * frozen tab left behind never hangs forever: one short wait for every ask that is answered at
 * once, and a longer one for a watch the server holds (`?wait=`).
 */

/** The most a short ask waits. */
export const HTTP_TIMEOUT_MS = 10_000
/** The most a watch of the computers waits (`?wait=`): well past the relay's own hold, which is
 *  25 seconds unless its deployment says otherwise. */
export const WATCH_TIMEOUT_MS = 75_000

/** A short ask's deadline; undefined where the browser gives none, and the ask waits as it may. */
export const timeoutSignal = (): AbortSignal | undefined =>
  typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
    : undefined

/** A caller's signal with a deadline of its own, with no need of `AbortSignal.any`; `clear` once
 *  the ask is over. */
export function combineSignal(
  signal: AbortSignal,
  timeoutMs: number,
): { readonly signal: AbortSignal; readonly clear: () => void } {
  const controller = new AbortController()
  if (signal.aborted) {
    controller.abort(signal.reason)
    return { signal: controller.signal, clear: () => undefined }
  }
  const onAbort = (): void => controller.abort(signal.reason)
  signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('timed out')), timeoutMs)
  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    },
  }
}
