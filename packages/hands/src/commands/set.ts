/**
 * What a thing of an app's is told by, put otherwise: `note.name = 'Trip'`, or `note.name.set('Trip', { asks: '…' })` where the person is asked first. What does away with something by
 * being set waits for their yes as the command for it does.
 */
import { toldOf } from '@localix-code/program'

import { isStill, toldApart } from './about.ts'
import type { Thing } from './app.ts'
import { doesAway, mayBeSet } from './gate.ts'
import { direct } from './looked.ts'
import { tell } from './refused.ts'
import { wireOf } from './told.ts'
import { CHANGED } from './verbs.ts'
import { isSpec } from './wire.ts'

export async function set(thing: Thing, value: unknown, asks: string | null = null): Promise<void> {
  const { app, field, said, of } = thing
  if (field === null) throw new TypeError(`${said} is a thing, and not set`)
  mayBeSet(field, of?.kind ?? null)
  const data = wireOf(app, value, field)
  const isAway = doesAway(field, value)
  const question = asks ?? (isAway ? app.acts.agreed() : null)
  if (isAway && question === null)
    throw new Error(
      `\`${field.name}\` set so does away with it, and waits for the person's yes: ${field.name}.set(${toldOf(value)}, { asks: 'the question to them' })`,
    )
  const apart = question === null || of === undefined ? null : await toldApart(of)
  const { spec } = thing
  const places =
    apart === null || !isSpec(spec)
      ? [direct(thing)]
      : [apart.spec].flat().map((from) => ({ direct: { ...spec, from } }))
  const what = apart === null ? said : `the ${field.said} of ${apart.said} in ${app.name}`
  await app.acts.doing(`set ${what}`, question, async () => {
    if (apart !== null && !(await isStill(app, apart.ones))) throw new Error(CHANGED)
    for (const where of places)
      await tell(app, said, { command: 'coresetd', ...where, fields: { data } })
  })
}
