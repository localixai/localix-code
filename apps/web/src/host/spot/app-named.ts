/**
 * A control pressed by the name the person has said (`packages/ui` `spot-controls.ts`): found and pressed as an
 * agent's is (`app-page.ts`). The window is read once, whatever it may have been called.
 */
import { named } from '@localix-code/hands'
import type { SpotPort } from '@localix-code/ui'
import { isSettings } from '@localix-code/ui'

import type { SpotShell } from '../platform/tauri-spot.ts'
import { nothingKnown } from './app-known.ts'
import { appPage } from './app-page.ts'
import type { PressWords } from './press-words.ts'
import { pressWords } from './press-words.ts'

/** The name of what was pressed, as it is written there; null, there is none, or not one alone. */
export const pressNamed =
  (shell: SpotShell, words: () => PressWords = pressWords): NonNullable<SpotPort['press']> =>
  async (desk, app, { names, asks }) => {
    const under = { desk, name: app.name, settings: isSettings(app) }
    // Nobody is asked: the page asks only what an agent wants asked.
    const page = appPage(shell, under, () => Promise.resolve(false), nothingKnown())
    // An apostrophe is heard as one sign and written as another.
    const [first = '', ...also] = new Set(
      names.flatMap((name) => [name, name.replaceAll("'", '’')]),
    )
    const { elements, epoch } = await page.snapshot({ named: first, also, op: 'click' })
    const controls = elements.filter(({ role }) => role !== 'text')
    const press = async (name: string): Promise<string | null> => {
      const found = named(elements, name)
      // What only comes near is the agent's to judge.
      const ref = 'ref' in found && found.near === undefined ? found.ref : null
      const control = controls.find((one) => one.ref === ref)
      if (control === undefined) return null
      await page.act({ op: 'click', ref: control.ref, epoch })
      return control.name === '' ? name : control.name
    }
    for (const name of [first, ...also]) {
      const of = await press(name)
      if (of !== null) return of
    }
    const there = controls.map(({ name }) => name)
    const meant = asks ? null : words().meant(desk, first, there)
    return meant === null ? null : press(meant)
  }
