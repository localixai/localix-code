/**
 * An app as commands reach it, and what of it a program holds: a thing is told by where it is (`Thing`), and nothing of it is known here until
 * the app is asked.
 */
import type { Live } from '@localix-code/program'

import type { Field, Kind, Terms } from './terms.ts'
import type { Command, Wire } from './wire.ts'

/** What commands go through. */
export interface Commands {
  /** The words of the app of that name, and what it is called itself. One that tells them only as it runs is asked for them as for anything else: it throws `asks` where the
   *  system would have to ask the person first, and does as it is told again with `asks`. */
  readonly terms: (
    app: string,
    asks?: boolean,
  ) => Promise<{ readonly id: string; readonly name: string; readonly terms: unknown }>
  /** One command, and what the app answers; it throws `error -1728: …` where the app says no. */
  readonly tell: (command: Command) => Promise<Wire>
  /** Whether the app of that id runs: a command would have it begin. */
  readonly runs: (id: string) => Promise<boolean>
}

/** What a run is told of commands that change something. */
export interface Acts {
  readonly goesOn: () => void
  /** What is done or waited for now, in a few words. */
  readonly does: (what: string) => void
  /** The question of the program's own that the person has said yes to, `if (ask('Delete these 12?'))`; null, none. It says what the program is about, in the agent's words. */
  readonly agreed: () => string | null
  /** The commands they have then said yes to as well, by what the app calls them, and for all that follow in this program. */
  readonly granted: Set<string>
  /** Does what changes something, after the person's yes where the program asks for it. */
  readonly doing: <T>(what: string, asks: string | null, work: () => Promise<T>) => Promise<T>
  /** Brings the app in front, with its window to work in. */
  readonly shows: (app: string) => Promise<unknown>
}

export interface App {
  readonly id: string
  readonly name: string
  readonly terms: Terms
  readonly port: Commands
  /** The run that reached for it, which is told what is done. */
  readonly acts: Acts
  /** The same for the run that reaches for it now: one that a program has named is there for the next. */
  readonly now: () => App
}

export interface Thing {
  readonly app: App
  /** Where it is; null, it is the app itself. */
  readonly spec: Wire
  readonly kind: Kind | null
  /** It is every one of its kind there, or those a test or a range leaves, which are counted in `within`. */
  readonly many: { readonly within: Wire } | null
  /** It is what another one is told by: what it takes. */
  readonly field: Field | null
  /** The thing it is told by; none, it is a thing itself. */
  readonly of?: Thing
  /** As a program would write it. */
  readonly said: string
}

const things = new WeakMap<Live, Thing>()

export function thingOf(live: Live): Thing | undefined {
  const thing = things.get(live)
  return thing === undefined ? undefined : { ...thing, app: thing.app.now() }
}
export const known = (live: Live, thing: Thing): Live => (things.set(live, thing), live)

/** The app itself. */
export const rootOf = (app: App): Thing => ({
  app,
  spec: null,
  kind: app.terms.kind('application'),
  many: null,
  field: null,
  said: `Application('${app.name}')`,
})

/** What the one that is asked for stands in. */
export const insideOf = ({ many, spec }: Thing): Wire => (many === null ? spec : many.within)

/** A file by where it is, for a command that takes one. */
export class FilePath {
  constructor(readonly path: string) {}

  toString(): string {
    return this.path
  }
}
