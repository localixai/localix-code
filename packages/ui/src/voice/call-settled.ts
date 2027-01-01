/** What becomes of a call that has changed in two windows at once, as it went from the one to the other (`call.ts`). Pure. */
import type { Call } from './call.ts'

/** The call as it is here, with what its source did after it was `granted`. What the person has done here since is the later. */
export function settledOf(here: Call, latest: Call, granted: Call): Call {
  const own = <K extends keyof Call>(key: K): Call[K] =>
    (here[key] === granted[key] ? latest : here)[key]
  const { held, since, spent } =
    here.held === granted.held && here.since === granted.since ? latest : here
  const sound = { silent: own('silent') === true, speech: own('speech') ?? null, last: own('last') }
  return { ...here, held, since, spent, ...sound }
}
