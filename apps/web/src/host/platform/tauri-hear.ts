/**
 * An event of the shell heard until stopped: the shell answers how to stop only once it listens,
 * so a stop asked before then ends the listening as it begins, and nothing is heard after a stop.
 */
export function hearUntil<T>(
  listen: (heard: (payload: T) => void) => Promise<() => void>,
  heard: (payload: T) => void,
  failed?: (error: unknown) => void,
): () => void {
  let stopped = false
  let stop: (() => void) | null = null
  void listen((payload) => {
    if (!stopped) heard(payload)
  }).then((unlisten) => {
    if (stopped) unlisten()
    else stop = unlisten
  }, failed)
  return () => {
    stopped = true
    stop?.()
  }
}
