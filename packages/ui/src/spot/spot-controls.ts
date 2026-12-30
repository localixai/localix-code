/**
 * A control of the window under this one, a page's button too, pressed as the person says its name: whatever the site and its
 * language, what stands there is the list. It is looked for at once and pressed with no agent and no question, since they
 * have said it themself. A bare yes or no is an answer to the agent, and no name.
 */
import type { PageStore } from '../page/store.ts'
import { answerIn, namesIn } from '../voice/spoken-words.ts'
import { givesBack } from './spot-fresh.ts'
import type { SpotPlaces } from './spot-places.ts'
import type { SpotPort } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'

/** More words than a control's name has. */
const NAME_WORDS = 6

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
    return this.presses(text, names)
  }

  private async presses(text: string, names: readonly string[]): Promise<boolean> {
    const { session, desk, look, turn } = this.window.state()
    if (session === null || desk === null || look === null) return false
    const of = await this.first(desk, look.spot.app, names)
    const now = this.window.state()
    // Another opening is another turn, though the same chat stands in it.
    const isHere = now.session === session && now.turn === turn
    if (of === null) {
      if (isHere) return this.window.near(text)
      // They have gone elsewhere meanwhile: no word is lost, and none is asked in another chat.
      givesBack(this.store.host, session, text)
      return true
    }
    if (isHere) this.window.set({ asked: 'own', note: `Pressed “${of}” in ${look.spot.app.name}` })
    // It may have brought another window or app in front.
    void this.window.places.moved(session, desk).catch((error: unknown) => {
      this.port.warn(`what the press brought was not looked at: ${String(error)}`)
    })
    return true
  }

  /** The first of `names` that one control has, pressed. */
  private async first(
    desk: number,
    app: Parameters<NonNullable<SpotPort['press']>>[1],
    names: readonly string[],
  ): Promise<string | null> {
    for (const name of names) {
      const of = await this.port.press?.(desk, app, name).catch((error: unknown) => {
        this.port.warn(`what was named was not pressed: ${String(error)}`)
        return null
      })
      if (of !== null && of !== undefined) return of
    }
    return null
  }
}
