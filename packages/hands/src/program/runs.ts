/**
 * What a run is told of what its program does, in a window and by commands: each function a program calls has the run that called it, and tells that one alone, though it is over only
 * when another has begun.
 */
import type { Acts } from '../commands/app.ts'
import type { PagePort } from '../page.ts'
import type { Going } from './going.ts'
import type { Watch } from './watch.ts'

/** So long what a press leads to is waited for where nothing has come of it: a page that is asked something answers by then. */
const LANDS_MS = 1000
const SAID_NO = 'the person said no: leave it, and tell them what is left for them to do'

/** So long a thing is waited for that the lines before may still bring; and where nothing was done yet: the window is as the agent was told it, and a name that is not there is
 *  most likely none. */
const LATE_MS = 1500
const AT_FIRST_MS = 400
/** A window takes longer to be gone through than its next page to be drawn. */
const SOON_MS = 600

interface Ports {
  readonly did?: () => Promise<void>
  readonly clock: { readonly now: () => number; readonly rest: (ms: number) => Promise<unknown> }
}
type GoesOn = (going: Going) => void

async function lands(going: Going, page: PagePort): Promise<void> {
  going.isAgreed = false
  going.hasLooked = true
  if (going.idle === null) return
  going.idle = null
  await page.changed?.(LANDS_MS)
}

export const watchOf = (going: Going, { did, clock }: Ports, goesOn: GoesOn): Watch => ({
  goesOn: () => goesOn(going),
  does: (what) => void (going.does = what),
  did: async ({ page, isDone, ref, isAgreed }) => {
    going.isInWindow = true
    going.moves += 1
    if (isDone) {
      going.acts += 1
      going.last = ref ?? going.last
      going.idle = page.idle?.() === true ? page : null
      going.isAgreed ||= isAgreed
    }
    await did?.()
  },
  cuts: () => void (going.isCut = true),
  lands: (page) => lands(going, page),
  took: (words, control) => void going.took.set(words, control),
  adds: (words) => void going.adds.add(words),
  late: () => (going.acts > 0 ? LATE_MS : AT_FIRST_MS),
  soon: () => (going.acts > 0 ? SOON_MS : 0),
  stands: () => `${going.id}.${going.moves}`,
  now: clock.now,
  rest: clock.rest,
  looked: (look) => void going.looks.push(look),
  epochOf: (key, ref) =>
    going.looks.findLast((look) => look.key === key && look.shown.includes(`[${ref}]`))?.epoch ??
    null,
  pictured: (picture) => void (going.picture = picture),
})

interface Around {
  readonly watch: Watch
  readonly asks: (question: string) => Promise<boolean>
  readonly shows: Acts['shows']
  readonly denied: Acts['denied']
}

/** How commands of an app's own are given: as acts of any other kind, of no window. */
export const actsOf = (going: Going, { watch, asks, shows, denied }: Around): Acts => ({
  goesOn: watch.goesOn,
  does: watch.does,
  agreed: () => {
    const { agreed } = going
    going.agreed = null
    return agreed
  },
  denied,
  doing: async (what, question, work) => {
    watch.goesOn()
    watch.does(what)
    if (question !== null && !(await asks(`${question}\n${what}`))) throw new Error(SAID_NO)
    const had = going.acts
    const one = () => void (going.acts += 1)
    try {
      const came = await work(one)
      if (going.acts === had) one()
      return came
    } finally {
      // A window of the app's may show it.
      going.moves += 1
    }
  },
  shows,
})
