/**
 * The tabs the hands hold by Chrome's debugger. A held page takes real presses and keys, and
 * lives on when its tab is out of sight: Chrome is told it is in view and in focus, so it draws,
 * its timers run and its pictures can be taken, while what the person looks at stays as it is. A
 * tab is taken when an act or a page out of sight needs it, never to read one in view, since
 * Chrome shows a bar in every window meanwhile; it is let go a while after the agent's last call
 * in it, though not while its page waits on a dialog, which Chrome tells of once: taken anew, the
 * tab would say nothing of it, and an agent told to answer it could not. Cancel on that bar is the person's word, and Stop in the chat is too: whether the agent may
 * still do anything in a tab is asked of `allowed` before each address, read, picture and act, held
 * or not. Beside a chat Cancel ends the agent's work in the whole browser until the person says
 * otherwise (`cancelEndsAll`, `resume`); with none it keeps the agent out of that tab.
 */
import type { DialogAnswer } from '@localix-code/hands'

import type { Debug, Send } from './debug.ts'
import { heardInput } from './heard-input.ts'
import type { Dialog } from './page-watch.ts'
import { isLocal, PageWatch } from './page-watch.ts'

/** How long a tab is kept after the last call in it: the agent's next step is seconds away, and a
 *  bar that comes and goes with each would shake the page. */
const LINGER_MS = 30_000

/** Does `work` once a tab was idle long enough; the call it returns takes it back. */
type Linger = (work: () => void) => () => void

const lingering: Linger = (work) => {
  const timer = setTimeout(work, LINGER_MS)
  return () => clearTimeout(timer)
}

/** What an agent whose work the person ended is told: by Cancel on Chrome's bar, or by Stop in the
 *  chat. */
export const ENDED =
  "the person pressed Cancel on Chrome's bar, which ends your work in their browser: ask them before anything else there"
export const STOPPED = 'the person stopped this turn: nothing more is done in their browser'

/** A tab held: its commands, and what its page does. */
export interface Held {
  readonly send: Send
  readonly watch: PageWatch
  /** The next event `method` of the tab, or null when none came within `ms`. */
  readonly next: (method: string, ms: number) => Promise<unknown>
}

interface Kept extends Held {
  /** The calls running in the tab now. */
  running: number
  /** How a dialog of the page's is answered for them. */
  armed: DialogAnswer | null
  /** Takes back the letting go that waits, when one does. */
  stay: () => void
  readonly awaited: Map<string, (params: unknown) => void>
}

const REFUSE: DialogAnswer = { accept: false, text: null }

/** Whether a dialog asks something of whoever reads it: one that does not is closed as read. */
const ASKS: Readonly<Record<Dialog['kind'], boolean>> = {
  alert: false,
  beforeunload: false,
  confirm: true,
  prompt: true,
}

/** What is switched on in a tab just taken: its events, and the page told it is in view. */
async function enabled(send: Send, url: string): Promise<void> {
  await Promise.all([
    send('Page.enable'),
    // No body of an answer is kept: only that it came.
    send('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }),
    send('Emulation.setFocusEmulationEnabled', { enabled: true }),
    // The console is a developer's: on this computer's own addresses alone.
    ...(isLocal(url) ? [send('Runtime.enable')] : []),
  ])
}

export class HeldTabs {
  private readonly kept = new Map<number, Promise<Kept | null>>()
  private readonly live = new Map<number, Kept>()
  /** The tabs the person ended the agent's work in, and whether they stopped it everywhere. */
  private readonly ended = new Set<number>()
  private stopped = false
  /** Whether Cancel in one tab is for every tab, and whether the person pressed it so. */
  private endsAll = false
  private endedAll = false
  /** The person's last end of the agent's work, one of its own each time. */
  private lastEnd: Error | null = null
  /** Why Chrome gave a tab to no debugger, told to its agent once. */
  private readonly refused = new Map<number, string>()
  private changed: (tabs: readonly number[]) => void = () => undefined

  constructor(
    private readonly debug: Debug,
    private readonly addressOf: (tab: number) => Promise<string>,
    private readonly linger: Linger = lingering,
  ) {
    debug.listen({
      event: (tab, method, params) => this.heard(tab, method, params),
      ended: (tab, byPerson) => {
        const was = this.live.has(tab)
        this.forget(tab)
        if (!was || !byPerson) return
        this.ended.add(tab)
        this.lastEnd = new Error(ENDED)
        this.endedAll = this.endsAll
      },
    })
  }

  private heard(tab: number, method: string, params: unknown): void {
    const kept = this.live.get(tab)
    if (kept === undefined) return
    kept.watch.heard(method, params)
    kept.awaited.get(method)?.(params)
    if (method === 'Page.javascriptDialogOpening' && kept.running > 0) this.answer(kept)
    if (method.startsWith('Page.javascriptDialog')) this.idle(tab, kept)
  }

  /** The dialog up now answered as the running call said, or refused; one a call did not open is
   *  the person's. */
  private answer(kept: Kept): void {
    const { dialog } = kept.watch
    if (dialog === null) return
    const said = ASKS[dialog.kind] ? (kept.armed ?? REFUSE) : { accept: true, text: null }
    const promptText = said.text ?? dialog.offers
    // Answered once: its end is told by an event that may come after the next call began.
    kept.watch.dialog = null
    kept.watch.answeredDialog(dialog, said)
    kept
      .send('Page.handleJavaScriptDialog', { accept: said.accept, promptText })
      .catch(() => undefined)
  }

  /** Tells `heard` the tabs held, now and as they change. */
  follow(heard: (tabs: readonly number[]) => void): void {
    this.changed = heard
    heard([...this.live.keys()])
  }

  /** Whether the tab is held now. */
  has(tab: number): boolean {
    return this.live.has(tab)
  }

  /** The tab as it is held now, or null. */
  now(tab: number): Held | null {
    return this.live.get(tab) ?? null
  }

  /** Throws once the person has ended the agent's work in `tab`, or in the browser (`null`). */
  allowed(tab: number | null): void {
    if (this.stopped) throw new Error(STOPPED)
    if (this.endedAll || (tab !== null && this.ended.has(tab))) throw new Error(ENDED)
  }

  /** A call begins: what throws once the person has ended the agent's work since, in whatever tab,
   *  even when they have said to go on by then, which is for the calls after it. */
  callBegins(): () => void {
    const before = this.lastEnd
    return () => {
      if (this.lastEnd !== null && this.lastEnd !== before) throw this.lastEnd
    }
  }

  /** From now Cancel in one tab ends the agent's work in every tab: for hands beside a chat, where
   *  the person's next message takes it back (`resume`). */
  cancelEndsAll(): void {
    this.endsAll = true
  }

  /** The tab held, taken now if it was not; null where Chrome gives it to no debugger (its policy,
   *  another extension's). Throws while the person has ended the agent's work, also when they did as
   *  Chrome was giving the tab: it is let go again. A tab no call then acts in, one only read, is let
   *  go a while after it was last asked for. */
  async hold(tab: number): Promise<Held | null> {
    this.allowed(tab)
    const taking = this.kept.get(tab) ?? this.take(tab)
    this.kept.set(tab, taking)
    const kept = await taking
    if (kept === null) this.kept.delete(tab)
    try {
      this.allowed(tab)
    } catch (ended) {
      await this.release(tab)
      throw ended
    }
    if (kept !== null && this.live.get(tab) === kept) this.idle(tab, kept)
    return kept
  }

  private async take(tab: number): Promise<Kept | null> {
    try {
      await this.debug.attach(tab)
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      if (!this.refused.has(tab)) this.refused.set(tab, why)
      return null
    }
    const url = await this.addressOf(tab)
    const awaited = new Map<string, (params: unknown) => void>()
    const kept: Kept = {
      send: heardInput(this.sender(tab, url)),
      watch: new PageWatch(),
      running: 0,
      armed: null,
      stay: () => undefined,
      awaited,
      next: (method, ms) =>
        new Promise((done) => {
          const end = (params: unknown): void => {
            clearTimeout(timer)
            awaited.delete(method)
            done(params)
          }
          const timer = setTimeout(() => end(null), ms)
          awaited.set(method, end)
        }),
    }
    kept.watch.url = url
    this.live.set(tab, kept)
    this.changed([...this.live.keys()])
    await enabled(kept.send, url)
    return kept
  }

  /** The tab's commands. What one page of the extension holds another may let go of (a chat's panel
   *  beside a tab the app's agent works in): it is taken again then, and the command, which
   *  reached nobody, sent once more. */
  private sender(tab: number, url: string): Send {
    const send = this.debug.send(tab)
    return async (method, ...params) => {
      try {
        return await send(method, ...params)
      } catch (error) {
        if (!/not attached/i.test(String(error)) || !this.live.has(tab)) throw error
        await this.debug.attach(tab)
        // Let go of meanwhile, by the person's Stop above all: nothing is sent there any more.
        if (!this.live.has(tab)) {
          await this.debug.detach(tab).catch(() => undefined)
          this.allowed(tab)
          throw error
        }
        await enabled(send, url)
        return send(method, ...params)
      }
    }
  }

  /** A call begins in the tab: while it runs the page's dialogs are answered by `armed`. A dialog
   *  that was up already is answered only when the call says how. */
  begin(tab: number, armed: DialogAnswer | null): void {
    const kept = this.live.get(tab)
    if (kept === undefined) return
    kept.armed = armed
    const { dialog } = kept.watch
    if (dialog !== null && kept.running === 0) {
      if (armed === null)
        throw new Error(
          `the page shows a ${dialog.kind}, "${dialog.text.slice(0, 200)}", and waits: it is the person's to answer, or yours with \`dialog\` ("accept", "dismiss") when they asked for this`,
        )
      this.answer(kept)
    }
    kept.stay()
    kept.running += 1
  }

  /** The call ended: the tab is let go once no other came for a while. */
  end(tab: number): void {
    const kept = this.live.get(tab)
    if (kept === undefined) return
    kept.running = Math.max(0, kept.running - 1)
    this.idle(tab, kept)
  }

  /** The wait before the tab is let go begins anew, unless a call runs in it or a dialog is up. */
  private idle(tab: number, kept: Kept): void {
    if (kept.running > 0) return
    kept.stay()
    if (kept.watch.dialog !== null) return
    kept.stay = this.linger(() => void this.release(tab))
  }

  /** Why the tab is driven without the debugger, the first time it is asked. */
  whyNot(tab: number): string | null {
    const why = this.refused.get(tab)
    if (why === undefined || why === '') return null
    this.refused.set(tab, '')
    return why
  }

  /** Lets go of the tab: Chrome's bar goes with the last one. */
  async release(tab: number): Promise<void> {
    if (!this.live.has(tab)) return
    this.forget(tab)
    await this.debug.detach(tab).catch(() => undefined)
  }

  /** Lets go of every tab no call runs in and no dialog waits in: the agent's turn is over, and
   *  Chrome's bar with it. */
  rest(): void {
    for (const [tab, { running, watch }] of this.live)
      if (running === 0 && watch.dialog === null) void this.release(tab)
  }

  /** Lets go of every tab at once, and takes none until the person goes on (`resume`). */
  stop(): void {
    this.stopped = true
    this.lastEnd = new Error(STOPPED)
    this.releaseAll()
  }

  /** Lets go of every tab, at once: the page these hands live in is closing. */
  releaseAll(): void {
    for (const tab of this.live.keys()) void this.release(tab)
  }

  /** The person said to go on. */
  resume(): void {
    this.stopped = false
    this.endedAll = false
    this.ended.clear()
  }

  /** The tab closed, or left its debugger: nothing is kept of it. */
  forget(tab: number): void {
    this.live.get(tab)?.stay()
    this.kept.delete(tab)
    if (this.live.delete(tab)) this.changed([...this.live.keys()])
  }
}
