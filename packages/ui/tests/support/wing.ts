/** A shell with the small window in it (`wing-port.ts`) that keeps what it is asked, for a test. */
import type { WingPort, WingThere, WingTold } from '../../src/wing/wing-port.ts'

type Called = readonly [string, ...(readonly unknown[])]

/** `there`: how it stood as the app was started; null, this app has none. */
export function fakeWing(there: WingThere | null = { before: false }) {
  const called: Called[] = []
  const hearers = new Set<(told: WingTold) => void>()
  const call =
    (name: string) =>
    (...given: readonly unknown[]) =>
      void called.push([name, ...given])
  const tells = (told: WingTold) => {
    for (const hearer of hearers) hearer(told)
  }
  let hears = true
  const port: WingPort = {
    there: () => Promise.resolve(there),
    hear: (hearer) => {
      hearers.add(hearer)
      return () => void hearers.delete(hearer)
    },
    on: call('on'),
    full: call('full'),
    open: call('open'),
    from: call('from'),
    lands: call('lands'),
    allow: call('allow'),
    mayHear: () => Promise.resolve(hears),
    now: call('now'),
  }
  return {
    port,
    called,
    tells,
    /** The calls of `name`, in order. */
    of: (name: string) => called.filter(([each]) => each === name).map(([, ...given]) => given),
    /** Whether the system lets it hear the microphone from now on. */
    hearing: (may: boolean) => void (hears = may),
  }
}
