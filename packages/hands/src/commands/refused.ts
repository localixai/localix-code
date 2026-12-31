/**
 * What an app will not be told, and what it says itself where it does not do as it was told: in words that say what to do instead.
 */
import type { App } from './app.ts'
import { FilePath } from './app.ts'
import type { Verb } from './terms.ts'
import type { Command, Wire } from './wire.ts'

/** What only looks: it is done with no word to anybody. */
export const LOOKS: ReadonlySet<string> = new Set(['coregetd', 'corecnte', 'coredoex', 'coredtsz'])

/** A command that runs what it is told: a line of the shell, a program, a script in somebody's page. */
const RUNS = /\b(?:script|javascript|applescript|jxa|shell|unix|lua|python|code)\b/i
/** What presses keys and controls of other apps, where nothing the person is asked about would be seen. */
const HANDS =
  /^(?:click|perform|key ?stroke|key (?:code|down|up)|pick|increment|decrement|confirm|cancel|select)$/i
const ENDS = /^(?:shut ?down|restart|log ?out|sleep|erase)$/i

const SYSTEM = 'com.apple.systemevents'

/** Why a command is not given; null, it is. */
export function refusal({ id, name }: App, { said }: Verb): string | null {
  if (RUNS.test(said))
    return `\`${said}\` runs what it is told, which is not done from here: your own tools run commands`
  if (ENDS.test(said)) return `\`${said}\` is the person's to choose`
  if (id === SYSTEM && HANDS.test(said))
    return `${name} presses nothing from here: open the app that is meant, and \`click\` and \`press\` there`
  return null
}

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

const DENIED = (app: string): string =>
  `the person has not let Localix Code give ${app} commands (System Settings, Privacy & Security, Automation): work in its window, open('${app}')`

/** So many seconds what only looks is waited for, and what does something, which may take its time. */
const LOOKS_S = 20
const DOES_S = 85

const whyOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error: /, '')

/** One command, with the system's own question to the person before the first to an app. */
async function given(app: App, command: Omit<Command, 'app'>): Promise<Wire> {
  const whole = { app: app.id, within: LOOKS.has(command.command) ? LOOKS_S : DOES_S, ...command }
  try {
    return await app.port.tell(whole)
  } catch (error) {
    if (whyOf(error) !== 'asks') throw error
    app.acts.does(`the system asks the person whether ${app.name} may be given commands`)
    return app.port.tell({ ...whole, asks: true })
  }
}

/** Gives the app one command; what it says no with is put into words. `what`: what the command is of. */
export async function tell(app: App, what: string, command: Omit<Command, 'app'>): Promise<Wire> {
  app.acts.goesOn()
  try {
    return await given(app, command)
  } catch (error) {
    const why = whyOf(error)
    if (why === 'denied') throw new Error(DENIED(app.name), { cause: error })
    const [, number = '', own = ''] = /^error (-?\d+)(?:: (.*))?$/su.exec(why) ?? []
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
