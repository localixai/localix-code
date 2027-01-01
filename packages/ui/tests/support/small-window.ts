/** A shell with the small window in it (`small-window/port.ts`) that keeps what it is asked, for a test. */
import type {
  SmallWindowPort,
  SmallWindowThere,
  SmallWindowTold,
} from '../../src/small-window/port.ts'

type Called = readonly [string, ...(readonly unknown[])]

/** `there`: how it stood as the app was started; null, this app has none. */
export function fakeSmallWindow(there: SmallWindowThere | null = { before: false }) {
  const called: Called[] = []
  const hearers = new Set<(told: SmallWindowTold) => void>()
  const call =
    (name: string) =>
    (...given: readonly unknown[]) =>
      void called.push([name, ...given])
  const tells = (told: SmallWindowTold) => {
    for (const hearer of hearers) hearer(told)
  }
  const port: SmallWindowPort = {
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
    now: call('now'),
  }
  return {
    port,
    called,
    tells,
    /** The calls of `name`, in order. */
    of: (name: string) => called.filter(([each]) => each === name).map(([, ...given]) => given),
  }
}
