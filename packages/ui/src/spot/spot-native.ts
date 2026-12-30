/**
 * What the app under the window can do by its own menu: read as the window comes over it, and done at once as the
 * person asks for it by name, with no agent. It is read from the app each time, so there is no list of ours, and it stays
 * on this computer: a menu holds pages that were visited and files that were open.
 */
import { nativeLike, pathOf } from './native.ts'
import type { MenuCommand, SpotPort } from './spot-port.ts'
import type { SpotState } from './spot-state.ts'

interface Window {
  readonly state: () => SpotState
  readonly set: (next: Partial<SpotState>) => void
}

export class SpotNative {
  /** The app whose menu is known, by the hold on it: one hold may go on to another app. */
  private of = ''
  private known: readonly MenuCommand[] = []
  private reading = ''

  constructor(
    private readonly port: Pick<SpotPort, 'commands' | 'choose' | 'warn'>,
    private readonly window: Window,
  ) {}

  /** The window stands over that app now, or something was done in it: what can be chosen may be another; null, over none. */
  readonly over = (desk: number | null, app: string | null): void => {
    const of = desk === null || app === null ? '' : `${desk} ${app}`
    if (of !== this.of) this.known = []
    this.of = of
    this.shows()
    if (desk === null || of === '' || of === this.reading) return
    this.reading = of
    void this.port
      .commands(desk)
      .then(
        (commands) => {
          if (this.of === of) this.known = commands
        },
        (error: unknown) => this.port.warn(`the app's menu could not be read: ${String(error)}`),
      )
      .then(() => {
        if (this.reading === of) this.reading = ''
        this.shows()
      })
  }

  private shows(): void {
    if (this.window.state().native !== this.known) this.window.set({ native: this.known })
  }

  /** Chooses the one command that is meant by other words than its name; false, there is none for sure. */
  readonly near = (text: string): boolean => {
    const command = nativeLike(text, this.known)
    if (command !== null) void this.choose(command)
    return command !== null
  }

  /** Done as if it was picked in the app's menu. */
  readonly choose = async (command: MenuCommand): Promise<void> => {
    const { desk } = this.window.state()
    if (desk === null) return
    const note = await this.port.choose(desk, command.path).then(
      () => `Chose “${pathOf(command)}”`,
      (error: unknown) => `Not done: ${error instanceof Error ? error.message : String(error)}`,
    )
    if (this.window.state().desk === desk) this.window.set({ asked: 'own', note })
  }
}
