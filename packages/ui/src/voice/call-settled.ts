/** What becomes of a call that has changed in two windows at once, as it went from the one to the other (`call.ts`). Pure. */

/** What may change there, as the source of it tells it. */
interface Changing {
  readonly held: boolean
  readonly since: number
  readonly spent: number
  readonly silent?: boolean
  readonly speech?: string | null
  readonly last?: string | null | undefined
  readonly said?: string
}

/** The call as it is here, with what its source did after it was `granted`. What the person has done here since is the later. */
export function settledOf<C extends Changing>(here: C, latest: C, granted: C): C {
  const own = <K extends keyof Changing>(key: K): C[K] =>
    (here[key] === granted[key] ? latest : here)[key]
  const { held, since, spent } =
    here.held === granted.held && here.since === granted.since ? latest : here
  const sound = { silent: own('silent') === true, speech: own('speech') ?? null, last: own('last') }
  // The last words were heard where it came from.
  const said = own('said') ?? ''
  return { ...here, held, since, spent, ...sound, said }
}
