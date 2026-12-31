/** What an app says itself where it does not do as it was told: in words that say what to do instead. */
import type { App } from './app.ts'
import { FilePath } from './app.ts'
import { gate, LOOKS } from './gate.ts'
import type { Command, Wire } from './wire.ts'

const denied = (app: string): string =>
  `the person has said no to Localix Code giving ${app} commands: do nothing more in ${app}, and ask them whether to go on in its window. They let it in System Settings, Privacy & Security, Automation`

/** What the system or the app says no with, by its number. */
const SAYS: Readonly<Record<number, (what: string, app: string) => string>> = {
  [-1728]: (what) => `there is no ${what}`,
  [-1719]: (what) => `there is no ${what}`,
  [-1708]: (what, app) => `${app} does not know that command for ${what}`,
  [-1700]: (what) => `${what} is not told so: another kind of value is meant`,
  [-1712]: (_what, app) =>
    `${app} did not answer in time: it, or the system, may be asking the person something first. open('${app}') shows what it has open`,
  [-10003]: (what) => `${what} is only read`,
  [-10006]: (what) => `${what} cannot be set to that`,
  [-10000]: (what, app) => `${app} could not do that with ${what}`,
  [-600]: (_what, app) => `${app} is not running any more`,
  [-609]: (_what, app) => `${app} has gone away`,
  [-128]: () => 'the person has cancelled it',
}

/** The system's own numbers for the person's no: to commands, and to what the app keeps of theirs. */
const NOT_LET: ReadonlySet<number> = new Set([-1743, -10004])

/** The person's no to the system's own question. It is of the app, and not of the way to it, so nobody takes it for a thing that is not there. */
export class Denied extends Error {
  constructor(app: string, cause: unknown) {
    super(denied(app), { cause })
  }
}

export class Refusal extends Error {
  constructor(
    readonly number: number,
    words: string,
  ) {
    super(words)
  }

  /** There is nothing there. */
  get isNone(): boolean {
    return this.number === -1728 || this.number === -1719
  }
}

/** So many seconds what only looks is waited for, and what does something, which may take its time. */
const LOOKS_S = 20
const DOES_S = 85

export const whyOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error: /, '')

/** One command, with the system's own question to the person before the first to an app. */
async function given(app: App, command: Omit<Command, 'app'>): Promise<Wire> {
  const whole = { app: app.id, within: LOOKS.has(command.command) ? LOOKS_S : DOES_S, ...command }
  try {
    return await app.port.tell(whole)
  } catch (error) {
    if (whyOf(error) !== 'asks') throw error
    app.acts.does(`the system asks the person whether ${app.name} may be given commands`)
    await app.port.tell({ ...whole, asks: true })
    // They may have thought long, and stopped it meanwhile.
    app.acts.goesOn()
    // What the app keeps of theirs may be asked about apart, by a question of its own.
    return app.port.tell({ ...whole, within: DOES_S })
  }
}

/** Gives the app one command; what it says no with is put into words. `what`: what the command is of; `said`: its own word. */
export async function tell(
  app: App,
  what: string,
  command: Omit<Command, 'app'>,
  said = '',
): Promise<Wire> {
  app.acts.goesOn()
  gate(app, command, said)
  try {
    return await given(app, command)
  } catch (error) {
    const why = whyOf(error)
    const [, number = '', own = ''] = /^error (-?\d+)(?:: (.*))?$/su.exec(why) ?? []
    if (why === 'denied' || NOT_LET.has(Number(number))) {
      app.acts.denied(app.name)
      throw new Denied(app.name, error)
    }
    if (number === '') throw error
    const says = SAYS[Number(number)]?.(what, app.name) ?? `${app.name} says no (${number})`
    throw new Refusal(Number(number), own === '' ? says : `${says}. ${app.name}: ${own}`)
  }
}

export const filePath = (path: unknown): FilePath => {
  if (typeof path !== 'string' || !/^(?:\/|~)/.test(path))
    throw new Error("`Path` is told where a file is: Path('~/Letters/letter.txt')")
  return new FilePath(path)
}
