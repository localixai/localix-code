/**
 * An agent's programs in the apps of one chat, one at a time: begun, waited for, and told in as few words as say it. A
 * call that has waited long enough comes back while its program goes on (it waits for the person's yes, or has much to do), and
 * the next one waits for the same. What it prints is its answer; one that prints nothing is answered with the window it ended in.
 */
import { Refused, Session, Stop, toldOf } from '@localix-code/program'

import type { Acts, Commands } from '../commands/app.ts'
import { Applications } from '../commands/applications.ts'
import { filePath } from '../commands/refused.ts'
import { NOTHING_READ } from '../known.ts'
import type { Reads } from '../known.ts'
import type { Done, PagePort } from '../page.ts'
import type { KeyedTab, Shot } from '../tab.ts'
import { joined, lineOf, nothingDone, notesOf, printedOf, still } from './going.ts'
import type { Going, Look, Over } from './going.ts'
import { handleOf, namesOf } from './names.ts'
import { Told } from './window.ts'
import type { Place, Watch } from './work.ts'

/** What a program reaches the apps through. */
export interface ProgramPorts<T extends KeyedTab> {
  /** The app the chat is in now. */
  readonly now: () => T
  /** Opens an app by its name, and the chat is in it from then on. */
  readonly open: (app: string) => Promise<T>
  /** What gives apps commands in their own words; absent where nobody can. */
  readonly commands?: Commands
  /** What the system shows over every app; null, there is no such place. */
  readonly system: T | null
  readonly page: (tab: T) => PagePort
  readonly shoot: (tab: T) => Promise<Shot>
  readonly reads: Reads
  /** Something was done: another app may have come in front by it. */
  readonly did?: () => Promise<void>
  /** A program begins. The answer throws, with why, once nothing more may be done for it. */
  readonly begins?: () => () => void
  /** Puts a question to the person, and waits for as long as it takes. */
  readonly asks: (question: string) => Promise<boolean>
  /** Takes back the question that stands before them. */
  readonly unasks?: () => void
  readonly clock: { readonly now: () => number; readonly rest: (ms: number) => Promise<unknown> }
}

type Input = Readonly<Record<string, unknown>>

/** So long a program may take in all, and one call waits for it. */
const MOST_MS = 15 * 60_000
const PATIENCE_MS = 95_000
/** So long a call waits for the one before it. */
const QUEUE_MS = 12_000
/** So long one that was stopped is waited for. */
const ENDS_MS = 5000
/** The longest one sleep of a program. */
const MOST_SLEEP = 30
/** So long what a press leads to is waited for where nothing has come of it: a page that is asked something answers by then. */
const LANDS_MS = 1000

const BUSY =
  'another program is still at work here: nothing was done. Wait for it by a call with no `program`, or end it with `stop`'
const NONE =
  'give a `program`. With none, a call waits for one that is still running, and none is: nothing was done'

const SAID_NO = 'the person said no: leave it, and tell them what is left for them to do'

export class Programs<T extends KeyedTab> {
  private readonly session: Session
  private readonly windows: Told
  private going: Going | null = null
  /** The window is read for the next call, now that this one is answered. */
  private keeping: Promise<void> = Promise.resolve()
  /** Until the calls before have been answered: they are carried out one after another. */
  private calls: Promise<unknown> = Promise.resolve()

  constructor(private readonly ports: ProgramPorts<T>) {
    const { clock } = ports
    this.windows = new Told(() => ports.reads.known)
    this.session = new Session(this.given(), {
      now: clock.now,
      rest: () => clock.rest(0),
    })
  }

  /** One call after another, but for `stop`, which waits for none. One that would wait long is refused, since whoever asked may be gone by then. */
  async call(input: Input): Promise<Done> {
    if (input['stop'] === true) return this.cut()
    const before = this.calls
    const mine = (async () => {
      const isFree = await Promise.race([
        before.then(() => true),
        this.ports.clock.rest(QUEUE_MS).then(() => false),
      ])
      if (!isFree) throw new Error(BUSY)
      return this.next(input)
    })()
    this.calls = Promise.allSettled([before, mine])
    return mine
  }

  /** Runs the call's program, or waits on for the one that runs. */
  private async next(input: Input): Promise<Done> {
    const { program } = input
    if (typeof program !== 'string' || program.trim() === '') {
      if (this.going === null) throw new Error(NONE)
      return this.waited(this.going)
    }
    const was = await this.ended('another program has taken its place')
    await this.keeping
    const done = await this.waited(this.begun(program))
    return was === null ? done : { ...done, report: joined([was, done.report]) }
  }

  /** What every program has besides the language's own names. */
  private given(): Readonly<Record<string, unknown>> {
    const { ports } = this
    const print = (...all: readonly unknown[]): void =>
      void this.going?.printed.push(lineOf(all.map(toldOf)))
    const rest = async (seconds: unknown): Promise<void> => {
      const ms = Math.min(MOST_SLEEP, Math.max(0, Number(seconds) || 0)) * 1000
      await ports.clock.rest(ms)
    }
    return {
      ...namesOf(this.place(ports.now), this.watch),
      open: this.open,
      ...(ports.commands === undefined
        ? {}
        : { Application: new Applications(ports.commands, this.acts).of, Path: filePath }),
      ...(ports.system === null
        ? {}
        : {
            system: handleOf(
              this.place(() => ports.system ?? ports.now()),
              this.watch,
            ),
          }),
      print,
      console: Object.freeze({ log: print, info: print, warn: print, error: print }),
      ask: async (question: unknown) => {
        if (typeof question !== 'string' || question.trim() === '')
          throw new Error('`ask` is told the question, in words')
        this.goesOn()
        this.watch.does('ask')
        const is = await ports.asks(question.replaceAll(/\s+/g, ' ').trim())
        if (this.going !== null && is) this.going.isGranted = true
        return is
      },
      sleep: rest,
      // As the system's own scripts call it.
      delay: rest,
    }
  }

  private readonly open = async (app: unknown): Promise<object> => {
    if (typeof app !== 'string' || app.trim() === '')
      throw new Error("`open` is told an app's name, a file's path or an address: open('Safari')")
    this.goesOn()
    this.watch.does(`open ${app}`)
    const { key } = await this.ports.open(app.trim())
    if (this.going !== null) {
      this.going.acts += 1
      this.going.isInWindow = true
    }
    // By its own name from then on, whichever the chat is in.
    return handleOf(
      this.place(() => ({ ...this.ports.now(), key })),
      this.watch,
    )
  }

  /** How commands of an app's own are given: as acts of any other kind, of no window. */
  private get acts(): Acts {
    return {
      goesOn: () => this.goesOn(),
      does: this.watch.does,
      isGranted: () => this.going?.isGranted === true,
      doing: async (what, asks, work) => {
        this.goesOn()
        this.watch.does(what)
        if (asks !== null && !(await this.ports.asks(`${asks}\n${what}`))) throw new Error(SAID_NO)
        // They may have stopped it with the question before them.
        this.goesOn()
        const came = await work()
        if (this.going !== null) this.going.acts += 1
        return came
      },
      shows: this.open,
    }
  }

  private readonly goesOn = (): void => {
    const { going } = this
    if (going === null) throw new Stop('its program has ended')
    if (going.stop !== null) throw new Stop(going.stop)
    if (this.ports.clock.now() > going.end)
      throw new Stop(`its ${MOST_MS / 60_000} minutes ran out`)
    try {
      going.goesOn?.()
    } catch (error) {
      throw new Stop(error instanceof Error ? error.message : String(error))
    }
  }

  private readonly watch: Watch & {
    readonly looked: (look: Look) => void
  } = {
    goesOn: () => this.goesOn(),
    does: (what) => {
      if (this.going !== null) this.going.does = what
    },
    did: async ({ page, isDone, ref, isAgreed }) => {
      const { going } = this
      if (going !== null) going.isInWindow = true
      if (going !== null && isDone) {
        going.acts += 1
        going.last = ref ?? going.last
        going.idle = page.idle?.() === true ? page : null
        going.isAgreed ||= isAgreed
      }
      await this.ports.did?.()
    },
    cuts: () => {
      if (this.going !== null) this.going.isCut = true
    },
    lands: async (page) => {
      if (this.going === null) return
      this.going.isAgreed = false
      if (this.going.idle === null) return
      this.going.idle = null
      await page.changed?.(LANDS_MS)
    },
    took: (words, control) => void this.going?.took.set(words, control),
    adds: (words) => void this.going?.adds.add(words),
    now: () => this.ports.clock.now(),
    rest: (ms) => this.ports.clock.rest(ms),
    looked: (look) => void this.going?.looks.push(look),
  }

  private place(tab: () => T): Place {
    const { reads } = this.ports
    const known = () => reads.known.get(tab().key) ?? NOTHING_READ
    return {
      name: () => tab().key,
      page: () => this.ports.page(tab()),
      known,
      looked: (whole, shown, epoch) => this.watch.looked({ key: tab().key, whole, shown, epoch }),
      shoot: async () => {
        const here = tab()
        const { picture, lies = null } = await this.ports.shoot(here)
        reads.known.set(here.key, { ...known(), lies })
        if (this.going !== null) this.going.picture = picture
      },
    }
  }

  private begun(program: string): Going {
    const { clock, begins } = this.ports
    const going = nothingDone(clock.now() + MOST_MS, begins?.())
    going.over.catch(() => undefined)
    this.going = going
    going.over = this.session.run(program, this.goesOn).then(
      (outcome): Over => ({ outcome }),
      (error: unknown): Over => {
        if (error instanceof Refused) return { refused: error }
        throw error
      },
    )
    return going
  }

  /** Waits for its end, for as long as one call may. */
  private async waited(going: Going): Promise<Done> {
    const late = Symbol('late')
    const over = await Promise.race([
      going.over,
      this.ports.clock.rest(PATIENCE_MS).then((): typeof late => late),
    ])
    if (over === late) return still(going)
    const done = await this.told(going, over)
    if (this.going === going) this.going = null
    // What was printed is no word of how the window stands now.
    if (done.state === null && going.isInWindow) this.keeping = this.kept()
    return done
  }

  private async kept(): Promise<void> {
    try {
      const here = this.ports.now()
      await this.windows.keep(here.key, this.ports.page(here))
    } catch {
      // The person has taken the app back, or it does not answer: the next call reads it anew.
    }
  }

  /** Ends the one that runs; what it had done; null, none ran. */
  private async ended(why: string): Promise<string | null> {
    const { going } = this
    if (going === null) return null
    going.stop = why
    // It may be waiting for the person, whose answer is of nothing now; or for an app that does not answer, and is left to that.
    this.ports.unasks?.()
    await Promise.race([going.over.catch(() => undefined), this.ports.clock.rest(ENDS_MS)])
    if (this.going === going) this.going = null
    return `The program before was stopped: ${going.acts} done, the last: ${going.does}.`
  }

  private async cut(): Promise<Done> {
    const was = await this.ended('it was stopped')
    if (was === null) throw new Error('no program runs: nothing was stopped')
    return { report: was, state: await this.window(false, null), missed: false }
  }

  private async told(going: Going, over: Over): Promise<Done> {
    if ('refused' in over) {
      const report = `Nothing was done.\n${over.refused.message}`
      return { report, state: null, missed: true }
    }
    const { fault, value } = over.outcome
    const said = printedOf([...going.printed, ...(value === undefined ? [] : [toldOf(value)])])
    for (const { key, whole, shown, epoch } of going.looks)
      if (said?.includes(shown) === true) this.windows.read(key, whole, epoch)
    const shot = going.picture === null ? {} : { shot: going.picture }
    if (fault === null) {
      const isTold = said !== null || going.picture !== null
      // What the person has said yes to is what they wait for: what came of it is told whatever else is.
      const isShown = going.isInWindow && (!isTold || going.isAgreed)
      const state = isShown ? await this.window(false, going.last) : null
      const report = joined([notesOf(going), said ?? `Done: ${going.acts}.`])
      return { report, state, missed: false, ...shot }
    }
    const before =
      going.acts === 0 ? 'Nothing was done before it.' : `${going.acts} done before it.`
    const why = `Line ${fault.line}: ${fault.said}\n${fault.why}`
    const report = joined([why, before, notesOf(going), said])
    return { report, state: await this.window(true, null), missed: true, ...shot }
  }

  /** The window it ended in, where there is one still. */
  private async window(missed: boolean, last: string | null): Promise<string | null> {
    try {
      const here = this.ports.now()
      const page = this.ports.page(here)
      await this.watch.lands(page)
      return await this.windows.now(here.key, page, { missed, last })
    } catch {
      // The person has taken the app back: there is no window to tell.
      return null
    }
  }
}
