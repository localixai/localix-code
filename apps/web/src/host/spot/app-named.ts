/**
 * A control pressed by the name the person has said (`packages/ui` `spot-controls.ts`): found and pressed as an
 * agent's is (`app-page.ts`), without a read of the whole window.
 */
import type { PagePort } from '@localix-code/hands'
import { named } from '@localix-code/hands'
import type { SpotPort } from '@localix-code/ui'
import { isSettings } from '@localix-code/ui'

import type { SpotShell } from '../platform/tauri-spot.ts'
import { nothingKnown } from './app-known.ts'
import { appPage } from './app-page.ts'

async function pressIn(page: PagePort, name: string): Promise<string | null> {
  const { elements, epoch } = await page.snapshot({ named: name })
  const found = named(elements, name)
  if (!('ref' in found)) return null
  const control = elements.find(({ ref }) => ref === found.ref)
  if (control === undefined || control.role === 'text') return null
  await page.act({ op: 'click', ref: found.ref, epoch })
  return control.name === '' ? name : control.name
}

/** The name of what was pressed, as it is written there; null, there is none, or not one alone. */
export const pressNamed =
  (shell: SpotShell): NonNullable<SpotPort['press']> =>
  async (desk, app, name) => {
    const under = { desk, name: app.name, settings: isSettings(app) }
    // Nobody is asked: the page asks only what an agent wants asked.
    const page = appPage(shell, under, () => Promise.resolve(false), nothingKnown())
    // An apostrophe is heard as one sign and written as another.
    for (const written of new Set([name, name.replaceAll("'", '’')])) {
      const of = await pressIn(page, written)
      if (of !== null) return of
    }
    return null
  }
