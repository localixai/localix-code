/**
 * The time a page's core lives by (ms since the epoch): it goes on through a device's sleep, as the
 * wall clock does, and never goes back when that clock is set back, as it does after some sleeps.
 * With the wall's own time a moment waited for would then be hours away and the connection never
 * made again. A clock set forward only makes a wait end early, which is what a return does anyway.
 */
export function steadyClock(
  wall: () => number = Date.now,
  running: () => number = () => performance.now(),
): () => number {
  let [at, seen, ran] = [wall(), wall(), running()]
  return () => {
    const [nowWall, nowRan] = [wall(), running()]
    at += Math.max(nowWall - seen, nowRan - ran, 0)
    seen = nowWall
    ran = nowRan
    return Math.round(at)
  }
}
