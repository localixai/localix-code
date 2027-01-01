/**
 * An agent's programs in the apps of one chat, one at a time: begun, waited for, and told in as few words as say it. A
 * call that has waited long enough comes back while its program goes on (it waits for the person's yes, or has much to do), and
 * the next one waits for the same. What it prints is its answer; one that prints nothing is answered with the window it ended in.
 */
import { Refused, Session, Stop, toldOf } from '@localix-code/program'
import type { Fault } from '@localix-code/program'

import { wordsAsked } from '../asks.ts'
import type { Acts, Commands } from '../commands/app.ts'
import { Applications } from '../commands/applications.ts'
import { Denied, filePath } from '../commands/refused.ts'
import { NOTHING_READ } from '../known.ts'
import type { Reads } from '../known.ts'
import type { Done, PagePort } from '../page.ts'
import type { KeyedTab, Shot } from '../tab.ts'
import { joined, lineOf, nothingDone, notesOf, printedOf, prints, still } from './going.ts'
import type { Going, Over } from './going.ts'
import { actsOf, watchOf } from './runs.ts'
import { handleOf, namesOf } from './names.ts'
import { Told } from './window.ts'
import type { Place, Watch } from './watch.ts'

/** Puts a question to the person, with the word of the button that says yes, and waits for as long as it takes. */
type Asks = (question: string, yes: string) => Promise<boolean>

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
  /** Its window. `asks`: how the person is asked before something is done there. */
  readonly page: (tab: T, asks: Asks) => PagePort
  readonly shoot: (tab: T) => Promise<Shot>
  readonly reads: Reads
  /** Something was done: another app may have come in front by it. */
  readonly did?: () => Promise<void>
  /** A program begins. The answer throws, with why, once nothing more may be done for it. */
  readonly begins?: () => () => void
  /** Which word of the person's a program is begun by: a no of theirs to an app holds until the next one; absent, it holds for good. */
  readonly turn?: () => unknown
  readonly asks: Asks
  /** Takes back the question that stands before them. */
  readonly unasks?: () => void
  /** `now` counts how long a thing takes; `date` is what day and hour it is. */
  readonly clock: {
    readonly now: () => number
    readonly date: () => number
    readonly rest: (ms: number) => Promise<unknown>
  }
}

type Input = Readonly<Record<string, unknown>>

/** So long a program may take in all. */
const MOST_MS = 15 * 60_000
/** One call waits for it so long: clients of the tool give a call up after a minute, and would hear nothing of what was done. What the person
 *  is asked before it (`app-leave.ts`) takes its part of that minute. */
const PATIENCE_MS = 40_000
/** So long a call waits for the one before it. */
const QUEUE_MS = 12_000
/** So long one that was stopped is waited for. */
const ENDS_MS = 5000
/** The longest one sleep of a program. */
const MOST_SLEEP = 30

const BUSY =
  'another program is still at work here: nothing was done. Wait for it by a call with no `program`, or end it with `stop`'
const NONE =
  'give a `program`. With none, a call waits for one that is still running, and none is: nothing was done'

export class Programs<T extends KeyedTab> {
  private readonly session: Session
  private readonly windows: Told
  private going: Going | null = null
  /** The window is read for the next call, now that this one is answered. */
  private keeping: Promise<void> = Promise.resolve()
  /** Until the calls before have been answered: they are carried out one after another. */
  private calls: Promise<void> = Promise.resolve()
  /** The apps the person has said no to since they last wrote, in small letters. */
  private readonly refused = new Set<string>()
  private turn: unknown

  constructor(private readonly ports: ProgramPorts<T>) {
    const { clock } = ports
    this.windows = new Told(() => ports.reads.known)
    this.session = new Session(this.given(), {
      now: clock.now,
      date: clock.date,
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
    // It keeps none of what they came to: a picture in each would be held for as long as the chat is.
    this.calls = Promise.allSettled([before, mine]).then(() => undefined)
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
    const turn = this.ports.turn?.()
    if (turn !== this.turn) this.refused.clear()
    this.turn = turn
    const done = await this.waited(this.begun(program))
    return was === null ? done : { ...done, report: joined([was, done.report]) }
  }

  /** What every program has besides the language's own names. */
  private given(): Readonly<Record<string, unknown>> {
    const { ports } = this
    const print = (...all: readonly unknown[]): void => {
      if (this.going !== null) prints(this.going, lineOf(all.map(toldOf)))
    }
    const rest = async (seconds: unknown): Promise<void> => {
      const ms = Math.min(MOST_SLEEP, Math.max(0, Number(seconds) || 0)) * 1000
      await ports.clock.rest(ms)
    }
    return {
      ...namesOf(this.place(ports.now), this.calling),
      open: this.open,
      ...(ports.commands === undefined
        ? {}
        : { Application: new Applications(ports.commands, this.acting).of, Path: filePath }),
      ...(ports.system === null
        ? {}
        : {
            system: handleOf(
              this.place(() => ports.system ?? ports.now()),
              this.calling,
            ),
          }),
      print,
      console: Object.freeze({ log: print, info: print, warn: print, error: print }),
      ask: this.ask,
      sleep: rest,
      // As the system's own scripts call it.
      delay: rest,
    }
  }

  /** The run that calls something now. One that was ended calls nothing, and what it had begun stays its own. */
  private get caller(): Going {
    if (this.going === null) throw new Stop('its program has ended')
    return this.going
  }
  private readonly calling = (): Watch => watchOf(this.caller, this.ports, this.goesOn)
  private readonly acting = (): Acts =>
    actsOf(this.caller, {
      watch: this.calling(),
      asks: (question) => this.asking(question, 'Yes'),
      shows: this.open,
      denied: (app) => void this.refused.add(app.toLowerCase()),
    })

  /** Asks the person. However long they take, it is not the program's time; and what they say yes to is not done once the program has been ended. */
  private readonly asking: Asks = async (question, yes) => {
    const going = this.caller
    const since = this.ports.clock.now()
    const is = await this.ports.asks(question, yes)
    going.end += this.ports.clock.now() - since
    if (is) this.goesOn(going)
    return is
  }

  /** Whatever way there is to an app they have said no to, it is not gone. */
  private let(app: string): void {
    if (this.refused.has(app.trim().toLowerCase())) throw new Denied(app.trim(), null)
  }

  private pageOf(tab: T): PagePort {
    this.let(tab.key)
    return this.ports.page(tab, this.asking)
  }

  private readonly ask = async (question: unknown): Promise<boolean> => {
    if (typeof question !== 'string' || question.trim() === '')
      throw new Error('`ask` is told the question, in words')
    const going = this.caller
    this.goesOn(going)
    going.does = 'ask'
    const words = wordsAsked(question)
    const is = await this.asking(words, 'Yes')
    going.agreed = is ? words : null
    return is
  }

  private readonly open = async (app: unknown): Promise<object> => {
    if (typeof app !== 'string' || app.trim() === '')
      throw new Error("`open` is told an app's name, a file's path or an address: open('Safari')")
    const going = this.caller
    this.goesOn(going)
    going.does = `open ${app}`
    this.let(app)
    const { key } = await this.ports.open(app.trim())
    // Another name for it may have led there.
    this.let(key)
    going.acts += 1
    going.moves += 1
    going.isInWindow = true
    // By its own name from then on, whichever the chat is in.
    return handleOf(
      this.place(() => ({ ...this.ports.now(), key })),
      this.calling,
    )
  }

  /** Throws once nothing more may be done for that run. */
  private readonly goesOn = (going: Going): void => {
    if (going.stop !== null) throw new Stop(going.stop)
    if (this.ports.clock.now() > going.end)
      throw new Stop(`its ${MOST_MS / 60_000} minutes ran out`)
    try {
      going.goesOn?.()
    } catch (error) {
      throw new Stop(error instanceof Error ? error.message : String(error))
    }
  }

  private place(tab: () => T): Place {
    const { reads } = this.ports
    const known = () => reads.known.get(tab().key) ?? NOTHING_READ
    return {
      name: () => tab().key,
      page: () => this.pageOf(tab()),
      known,
      shoot: async () => {
        const here = tab()
        const { picture, lies = null } = await this.ports.shoot(here)
        reads.known.set(here.key, { ...known(), lies })
        return picture
      },
    }
  }

  private begun(program: string): Going {
    const { clock, begins } = this.ports
    const going = nothingDone(clock.now() + MOST_MS, begins?.())
    going.over.catch(() => undefined)
    this.going = going
    going.over = this.session
      .run(program, () => this.goesOn(going))
      .then(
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
      await this.windows.keep(here.key, this.pageOf(here))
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
    if (value !== undefined) prints(going, toldOf(value))
    const said = printedOf(going)
    for (const { key, whole, shown, epoch } of going.looks)
      if (whole !== null && said?.includes(shown) === true) this.windows.read(key, whole, epoch)
    const shot = going.picture === null ? {} : { shot: going.picture }
    if (fault === null) {
      const isTold = said !== null || going.picture !== null
      // What the person has said yes to is what they wait for: what came of it is told whatever else is.
      const isShown = going.isInWindow && (!isTold || going.isAgreed)
      const state = isShown ? await this.window(false, going.last) : null
      const report = joined([notesOf(going), said ?? `Done: ${going.acts}.`])
      return { report, state, missed: false, ...shot }
    }
    return { ...(await this.failed(going, fault, said)), ...shot }
  }

  /** What has gone wrong, where, and what was done before it. */
  private async failed(going: Going, fault: Fault, said: string | null): Promise<Done> {
    const before =
      going.acts === 0 ? 'Nothing was done before it.' : `${going.acts} done before it.`
    const why = `Line ${fault.line}: ${fault.said}\n${fault.why}`
    const report = joined([why, before, notesOf(going), said])
    // What has gone wrong between an app and its own words is seen in no window.
    const isShown = going.isInWindow || going.hasLooked
    return { report, state: isShown ? await this.window(true, null) : null, missed: true }
  }

  /** The window it ended in, where there is one still. */
  private async window(missed: boolean, last: string | null): Promise<string | null> {
    try {
      const here = this.ports.now()
      const page = this.pageOf(here)
      if (this.going !== null) await this.calling().lands(page)
      return await this.windows.now(here.key, page, { missed, last })
    } catch {
      // The person has taken the app back: there is no window to tell.
      return null
    }
  }
}
