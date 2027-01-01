/**
 * A control of the window under this one, a page's button too, pressed as the person says its name: whatever the site and its
 * language, what stands there is the list. It is looked for at once and pressed with no agent and no question, since they
 * have said it themself. A bare yes or no is an answer to the agent, and no name.
 */
import type { PageStore } from '../page/store.ts'
import { answerIn, namesIn } from '../voice/spoken-words.ts'
import { givesBack } from './spot-fresh.ts'
import type { SpotPlaces } from './spot-places.ts'
import type { SaidName, SpotPort } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'

/** More words than a control's name has. */
const NAME_WORDS = 6
/** The mark a question ends in, in any language that has one. */
const QUESTION = /[?？؟;՞⸮]\s*$/u

/** What came of a name: what was pressed by it; `none`, nothing there has it; `failed`, that is not known, or what has it
 *  could not be pressed. */
type Came = { readonly is: 'pressed'; readonly of: string } | { readonly is: 'none' | 'failed' }

interface Window {
  readonly state: () => SpotState
  readonly set: (next: Partial<SpotState>) => void
  readonly places: Pick<SpotPlaces, 'moved'>
  /** A command of the app's menu by other words than its name, where nothing in the window has the name. */
  readonly near: (text: string) => boolean
}

export class SpotControls {
  constructor(
    private readonly store: PageStore,
    private readonly port: SpotPort,
    private readonly window: Window,
  ) {}

  /** Presses what is called so: true, it is done with; false, there is none, and the words are the agent's. Null, they are
   *  no name to look for. */
  readonly named = (text: string): Promise<boolean> | null => {
    const { session, desk, look } = this.window.state()
    const names = namesIn(text).filter((name) => name.split(' ').length <= NAME_WORDS)
    if (this.port.press === undefined || names.length === 0 || answerIn(text) !== null) return null
    if (session === null || desk === null || look === null) return null
    return this.presses(text, { names, asks: QUESTION.test(text) })
  }

  private async presses(text: string, said: SaidName): Promise<boolean> {
    const { session, desk, look, turn } = this.window.state()
    if (session === null || desk === null || look === null) return false
    const came = await this.pressed(desk, look.spot.app, said)
    const now = this.window.state()
    // Another opening is another turn, though the same chat stands in it.
    const isHere = now.session === session && now.turn === turn
    if (came.is !== 'pressed') {
      // Another thing is never done in the place of one that could not be pressed: then the words are the agent's.
      if (isHere) return came.is === 'none' && this.window.near(text)
      // They have gone elsewhere meanwhile: no word is lost, and none is asked in another chat.
      givesBack(this.store.host, session, text)
      return true
    }
    if (isHere)
      this.window.set({ asked: 'own', note: `Pressed “${came.of}” in ${look.spot.app.name}` })
    // It may have brought another window or app in front.
    void this.window.places.moved(session, desk).catch((error: unknown) => {
      this.port.warn(`what the press brought was not looked at: ${String(error)}`)
    })
    return true
  }

  /** The first of the names that one control has, pressed. All go in one question, since the window is read once for them; and
   *  one that was not pressed ends it: "Buy now" under something else is no "Buy". */
  private async pressed(
    desk: number,
    app: Parameters<NonNullable<SpotPort['press']>>[1],
    said: SaidName,
  ): Promise<Came> {
    try {
      const of = (await this.port.press?.(desk, app, said)) ?? null
      return of === null ? { is: 'none' } : { is: 'pressed', of }
    } catch (error) {
      this.port.warn(`what was named was not pressed: ${String(error)}`)
      return { is: 'failed' }
    }
  }
}
