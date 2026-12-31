/** What an app says of a thing, by where it is. */
import type { Thing } from './app.ts'
import { Refusal, tell } from './refused.ts'
import { BY, isSpec } from './wire.ts'
import type { Wire } from './wire.ts'

/** What a command is of; nothing, where that is the app itself. */
export const direct = ({ spec }: Thing) => (spec === null ? {} : { direct: spec })

const isField = (wire: Wire | undefined): boolean => isSpec(wire) && wire.form === BY.property

/** What the app says of where a thing is. Some know a thing's own thing only once it has been told apart: a note's folder, and not its name in one breath. */
export async function looked(thing: Thing): Promise<Wire> {
  const { app, said, spec } = thing
  app.acts.does(`ask ${said}`)
  try {
    return await tell(app, said, { command: 'coregetd', ...direct(thing) })
  } catch (error) {
    if (!(error instanceof Refusal && error.isNone && isSpec(spec) && isField(spec.from)))
      throw error
    const from = await tell(app, said, { command: 'coregetd', direct: spec.from ?? null })
    if (!isSpec(from) || isField(from)) throw error
    return tell(app, said, { command: 'coregetd', direct: { ...spec, from } })
  }
}
