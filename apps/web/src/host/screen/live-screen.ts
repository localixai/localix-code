/**
 * A device's live screen for the ui (`LiveScreen`, TERM-183): its canvas, how it stands, and the way
 * to the device found and found again. The bytes go to the runtime's viewer as they come and its
 * pictures to the browser's decoder, which works outside the page's thread: the page only hands them
 * on and draws, which costs it less memory and less work than a worker of its own did (measured). A
 * way that goes (localixd started again, a phone's link dropped) is made anew; a screen that ended is
 * opened again only when asked.
 */
import type { ScreenAct, ScreenStanding, ScreenState } from '@localix-code/contracts'
import type { DeviceCalls, MakeDecoder, WayEnd } from '@localix-code/runtime'
import { sentence, Viewer } from '@localix-code/runtime'
import type { DevicesPort, LiveScreen } from '@localix-code/ui'

import { atAddress } from './address.ts'
import { decoderOn } from './decoder.ts'
import { painter } from './painter.ts'

type Told = Parameters<ConstructorParameters<typeof Viewer>[0]['told']>[0]

/** What draws: a canvas, the decoder of its pictures, and how both are let go of. */
interface Drawing {
  readonly canvas: HTMLCanvasElement
  readonly decoder: MakeDecoder
  readonly end: () => void
}

function drawing(lost: () => void): Drawing {
  const paints = painter(lost)
  return { canvas: paints.canvas, decoder: decoderOn(paints), end: paints.end }
}

interface Parts {
  readonly way: () => ReturnType<DeviceCalls['way']>
  /** Hears the computer reached anew. */
  readonly reached: (again: () => void) => () => void
  readonly drawing?: typeof drawing
  readonly address?: typeof atAddress
}

type Standings = { readonly [K in ScreenStanding['kind']]: boolean }
const LIVE: Standings = { live: true, opening: false, lost: false, ended: false }
const LOST: Standings = { lost: true, live: false, opening: false, ended: false }
const ENDED: Standings = { ended: true, live: false, opening: false, lost: false }

/** Said of an address of this computer that could not be opened. */
const NOT_OPENED: WayEnd = { over: 'The way to this device could not be opened.' }

class Screen implements LiveScreen {
  readonly canvas: HTMLCanvasElement
  private state: ScreenState = { standing: { kind: 'opening' }, shape: null }
  private readonly listeners = new Set<() => void>()
  private readonly drawing: Drawing
  private readonly stopHearing: () => void
  /** The way in use, by its turn: an older one's words are nothing. */
  private turn = 0
  private viewer: Viewer | null = null
  private link: { readonly close: () => void } | null = null
  /** The pixels shown; null while nobody sees it. */
  private shown: { readonly width: number; readonly height: number } | null = null

  constructor(private readonly parts: Parts) {
    this.drawing = (parts.drawing ?? drawing)(() => this.viewer?.redraw())
    this.canvas = this.drawing.canvas
    this.stopHearing = parts.reached(() => {
      if (LOST[this.state.standing.kind]) void this.open()
    })
    void this.open()
  }

  readonly now = (): ScreenState => this.state

  readonly follow = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  readonly show = (width: number, height: number): void => {
    this.shown = { width, height }
    this.viewer?.size(width, height)
    this.viewer?.resume()
  }

  readonly hide = (): void => {
    this.shown = null
    this.viewer?.pause()
  }

  readonly act = (act: ScreenAct): void => this.viewer?.act(act)

  readonly again = (): void => {
    if (!ENDED[this.state.standing.kind]) return
    this.set({ standing: { kind: 'opening' } })
    void this.open()
  }

  readonly close = (): void => {
    this.stopHearing()
    this.drop()
    this.drawing.end()
    this.listeners.clear()
  }

  private set(next: Partial<ScreenState>): void {
    this.state = { ...this.state, ...next }
    for (const listener of this.listeners) listener()
  }

  /** Lets the way in use go: nothing it still says is heard. */
  private drop(): void {
    this.turn += 1
    this.viewer?.close()
    this.viewer = null
    const gone = this.link
    this.link = null
    gone?.close()
  }

  private ended(end: WayEnd): void {
    this.drop()
    this.set({ standing: 'lost' in end ? { kind: 'lost' } : { kind: 'ended', why: end.over } })
  }

  /** The way went. One whose screen was live is made anew: a stream's waits for its connection. An
   *  address that never showed anything is said, not asked for again and again. */
  private went(end: WayEnd, address: boolean): void {
    if (!('lost' in end)) return this.ended(end)
    if (address && !LIVE[this.state.standing.kind]) return this.ended(NOT_OPENED)
    this.ended(end)
    return void this.open()
  }

  private async open(): Promise<void> {
    this.drop()
    const mine = this.turn
    const found = await this.parts.way()
    if (mine !== this.turn) return
    if ('none' in found) return this.ended(found.none)
    const address = 'address' in found
    const open = address ? (this.parts.address ?? atAddress)(found.address) : found.stream
    const link = open({
      bytes: (bytes, taken) => {
        if (mine !== this.turn) return
        this.viewer?.take(bytes)
        taken()
      },
      ended: (end) => {
        if (mine === this.turn) this.went(end, address)
      },
    })
    this.link = link
    const viewer = new Viewer({
      send: link.send,
      decoder: this.drawing.decoder,
      told: (told) => (this.hears[told.kind] as (told: Told) => void)(told),
    })
    this.viewer = viewer
    if (this.shown === null) viewer.pause()
    else viewer.size(this.shown.width, this.shown.height)
    return undefined
  }

  private readonly hears: {
    readonly [K in Told['kind']]: (told: Extract<Told, { kind: K }>) => void
  } = {
    shape: ({ config: { screen, os } }) => {
      const was = this.state.shape
      if (was?.width === screen.width && was.height === screen.height && was.os === os) return
      this.set({ shape: { ...screen, os } })
    },
    shown: () => {
      if (!LIVE[this.state.standing.kind]) this.set({ standing: { kind: 'live' } })
    },
    ended: ({ why }) => this.ended({ over: why === '' ? null : sentence(why) }),
    // An input the device has no use for (a button it lacks) is nothing to the person.
    refused: () => undefined,
  }
}

/** A device's screen, its way looked for at once. */
export const liveScreen = (parts: Parts): LiveScreen => new Screen(parts)

/** The computer's devices for the ui, each screen by the way its connection has. */
export const devicesPort = (calls: DeviceCalls): DevicesPort => ({
  list: calls.list,
  start: calls.start,
  create: calls.create,
  stop: calls.stop,
  remove: calls.remove,
  install: calls.install,
  watch: calls.watch,
  screen: (id) =>
    liveScreen({
      way: () => calls.way(id),
      reached: (again) => calls.watch(() => undefined, again),
    }),
})
