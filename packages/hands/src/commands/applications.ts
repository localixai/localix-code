/**
 * The apps a program gives commands to by their names, each with its own words: `Application('Mail')`. What an app calls its things is read from it once,
 * and kept for the programs after.
 */
import type { Live } from '@localix-code/program'

import type { Acts, App, Commands } from './app.ts'
import { DENIED, whyOf } from './refused.ts'
import { Terms } from './terms.ts'
import { appOf } from './things.ts'

const saidOf = (error: unknown, app: string): unknown =>
  whyOf(error) === 'denied' ? new Error(DENIED(app), { cause: error }) : error

export class Applications {
  private readonly apps = new Map<string, Promise<App>>()

  constructor(
    private readonly port: Commands,
    private readonly acting: () => Acts,
  ) {}

  readonly of = async (name: unknown): Promise<Live> => {
    if (typeof name !== 'string' || name.trim() === '')
      throw new Error("`Application` is told an app's name: Application('Mail')")
    const acts = this.acting()
    acts.goesOn()
    const key = name.trim().toLowerCase()
    const app = this.apps.get(key) ?? this.read(name.trim(), acts)
    this.apps.set(key, app)
    // One that could not be read is asked for again.
    app.catch(() => void this.apps.delete(key))
    return appOf(await app)
  }

  private async read(name: string, acts: Acts): Promise<App> {
    const { terms, ...app } = await this.words(name, acts)
    const read = { ...app, terms: new Terms(terms), port: this.port }
    const now = (): App => ({ ...read, acts: this.acting(), now })
    return { ...read, acts, now }
  }

  private async words(name: string, acts: Acts): ReturnType<Commands['terms']> {
    try {
      return await this.port.terms(name)
    } catch (error) {
      if (whyOf(error) !== 'asks') throw saidOf(error, name)
      acts.does(`the system asks the person whether ${name} may be given commands`)
      return this.port.terms(name, true).catch((said: unknown) => {
        throw saidOf(said, name)
      })
    }
  }
}
