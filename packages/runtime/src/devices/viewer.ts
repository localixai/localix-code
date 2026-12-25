/**
 * One viewer of a device's live screen (TERM-183), with no platform: the screen's bytes in, pictures
 * to a decoder and what the person does out. The device sends the present and never a queue: at most
 * two pictures are on their way until it hears `drawn`, so every picture that comes is answered,
 * drawn or not, or the next would never come. A picture that needs others is let go until a whole one
 * comes: after the pictures change shape, after a pause, and after the decoder lost its place, when a
 * whole one is asked for. Paused, the decoder is let go of too: a hidden screen holds no video memory.
 */
import type { FromScreen, ScreenConfig, ToScreen } from './wire.ts'
import { Messages, messageOf, NotAScreen } from './wire.ts'

/** What decodes the pictures, as the platform has it (WebCodecs). */
export interface PictureDecoder {
  readonly decode: (picture: {
    readonly whole: boolean
    readonly number: number
    readonly data: Uint8Array
  }) => void
  readonly close: () => void
}

/** A decoder for pictures of `config`: `drawn` as each is on the screen, `lost` when it cannot go
 *  on; throws where the platform has none for them. */
export type MakeDecoder = (
  config: ScreenConfig,
  told: { readonly drawn: (number: number) => void; readonly lost: () => void },
) => PictureDecoder

export interface ViewerParts {
  readonly send: (bytes: Uint8Array) => void
  readonly decoder: MakeDecoder
  readonly told: (
    said:
      | { readonly kind: 'shape'; readonly config: ScreenConfig }
      | { readonly kind: 'shown'; readonly number: number; readonly made: number }
      /** The device ended the screen, or it cannot be shown here: why. */
      | { readonly kind: 'ended'; readonly why: string }
      | { readonly kind: 'refused'; readonly why: string },
  ) => void
}

/** Said where the platform decodes none of the device's pictures. */
const NO_DECODER = 'This device’s pictures cannot be shown here.'

/** How many decoders in a row may be lost with nothing drawn between, before it is said. */
const LOSSES = 3

/** The pictures' codec takes even lengths alone. */
const even = (length: number): number => Math.max(2, Math.floor(length / 2) * 2)

export class Viewer {
  private readonly messages = new Messages()
  private config: ScreenConfig | null = null
  private decoder: PictureDecoder | null = null
  private paused = false
  private over = false
  /** The next picture must need no other. */
  private blind = true
  private losses = 0
  /** When each picture on its way was made, by its number. */
  private readonly made = new Map<number, number>()
  /** The most pixels asked for; none asked, none. */
  private asked: { readonly width: number; readonly height: number } | null = null

  constructor(private readonly parts: ViewerParts) {}

  /** The screen's next bytes. */
  take(bytes: Uint8Array): void {
    if (this.over) return
    try {
      for (const said of this.messages.read(bytes)) this.hear(said)
    } catch (error) {
      if (!(error instanceof NotAScreen)) throw error
      this.end('The device sent something that is not its screen.')
    }
  }

  /** The most pixels shown, in even numbers; said once for each size. */
  size(width: number, height: number): void {
    const [wide, high] = [even(width), even(height)]
    if (this.asked?.width === wide && this.asked.height === high) return
    this.asked = { width: wide, height: high }
    this.say({ kind: 'size', width: wide, height: high })
  }

  act(act: ToScreen): void {
    this.say(act)
  }

  /** Out of sight: nothing is captured, sent or held until `resume`. */
  pause(): void {
    if (this.paused) return
    this.paused = true
    this.forget()
    this.say({ kind: 'pause' })
  }

  /** In sight again: a whole picture comes at once. */
  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.say({ kind: 'resume' })
  }

  /** What was drawn is gone from the screen: a whole picture is asked for, while anyone looks. */
  redraw(): void {
    if (this.paused || this.over) return
    this.forget()
    this.say({ kind: 'whole' })
  }

  /** The way to the device is gone, or nobody looks any more. */
  close(): void {
    this.over = true
    this.forget()
  }

  private readonly hears: {
    readonly [K in FromScreen['kind']]: (said: Extract<FromScreen, { kind: K }>) => void
  } = {
    config: ({ config }) => {
      this.forget()
      this.config = config
      this.parts.told({ kind: 'shape', config })
    },
    picture: (picture) => {
      if (this.paused || this.tooLarge() || (this.blind && !picture.whole) || !this.ready()) {
        return this.say({ kind: 'drawn', number: picture.number })
      }
      this.blind = false
      this.made.set(picture.number, picture.made)
      return this.decoder?.decode(picture)
    },
    ended: ({ why }) => this.end(why),
    refused: (said) => this.parts.told(said),
  }

  /** Pictures made before the device heard the size asked for: those of the size are on their way,
   *  and a decoder for these would be made for one picture. */
  private tooLarge(): boolean {
    const { asked, config } = this
    if (asked === null || config === null) return false
    return config.width > asked.width || config.height > asked.height
  }

  private hear(said: FromScreen): void {
    ;(this.hears[said.kind] as (said: FromScreen) => void)(said)
  }

  private say(said: ToScreen): void {
    if (!this.over) this.parts.send(messageOf(said))
  }

  /** Whether there is a decoder for the pictures as they are now; one is made when there is none. */
  private ready(): boolean {
    if (this.decoder !== null) return true
    if (this.config === null || this.over) return false
    // A decoder let go of may still speak: only the one in use is heard.
    const made: { now: PictureDecoder | null } = { now: null }
    const current = (then: () => void) => {
      if (made.now !== null && made.now === this.decoder) then()
    }
    try {
      made.now = this.parts.decoder(this.config, {
        drawn: (number) => current(() => this.drew(number)),
        lost: () => current(() => this.lose()),
      })
    } catch {
      this.end(NO_DECODER)
      return false
    }
    this.decoder = made.now
    return true
  }

  private drew(number: number): void {
    this.losses = 0
    const made = this.made.get(number) ?? 0
    for (const each of this.made.keys()) if (each <= number) this.made.delete(each)
    this.say({ kind: 'drawn', number })
    this.parts.told({ kind: 'shown', number, made })
  }

  /** The decoder lost its place: what was on its way is answered, and a whole picture asked for. */
  private lose(): void {
    this.forget()
    this.losses += 1
    if (this.losses >= LOSSES) return this.end(NO_DECODER)
    return this.say({ kind: 'whole' })
  }

  /** Lets the decoder go with what was on its way, which is answered: the device waits for it. */
  private forget(): void {
    this.decoder?.close()
    this.decoder = null
    this.blind = true
    const last = Math.max(0, ...this.made.keys())
    this.made.clear()
    if (last > 0) this.say({ kind: 'drawn', number: last })
  }

  private end(why: string): void {
    if (this.over) return
    this.close()
    this.parts.told({ kind: 'ended', why })
  }
}
