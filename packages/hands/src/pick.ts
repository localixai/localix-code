/**
 * An option picked in a dropdown the page drew itself, as a person picks one: the dropdown opened,
 * its options looked at wherever the page draws them, the option's words typed where the dropdown
 * is typed into and does not show it yet, and the option pressed.
 */
import type { Control } from './controls.ts'
import type { Acted, PagePort, ProbeAct, Snapshot } from './page.ts'

/** What an option of a list or a menu is, before anything else that says the same words. */
const OPTIONS = /^(option|menuitem|menuitemradio|menuitemcheckbox|radio|treeitem|gridcell)$/

const plain = (name: string): string => name.replace(/\s+/g, ' ').trim().toLowerCase()

/** The option of those shown that `wanted` names: exactly, else the only one that has its words. */
function optionOf(elements: readonly Control[], wanted: string, not: string): Control | undefined {
  const words = plain(wanted)
  const near = elements.filter((one) => one.away !== true && one.ref !== not)
  const options = near.filter((one) => OPTIONS.test(one.role))
  const exact = (all: readonly Control[]) => all.find((one) => plain(one.name) === words)
  const holding = options.filter((one) => plain(one.name).includes(words))
  return exact(options) ?? (holding.length === 1 ? holding[0] : undefined) ?? exact(near)
}

/** What the open dropdown shows instead, for the agent to choose from. */
function offered(elements: readonly Control[]): string {
  const names = elements.filter((one) => OPTIONS.test(one.role) && one.away !== true)
  if (names.length === 0) return 'no options showed'
  return `its options are: ${names
    .slice(0, 20)
    .map((one) => one.name)
    .join(', ')}`
}

/** Picks `act`'s option in its dropdown, as `drawn` says it is now. */
export async function pick(
  page: PagePort,
  act: ProbeAct,
  drawn: NonNullable<Acted['drawn']>,
): Promise<void> {
  const wanted = act.value ?? ''
  const at = { ref: act.ref, epoch: act.epoch }
  const look = async (): Promise<{ seen: Snapshot; found: Control | undefined }> => {
    const seen = await page.snapshot({ named: wanted })
    return { seen, found: optionOf(seen.elements, wanted, act.ref) }
  }
  if (!drawn.open) await page.act({ op: 'click', ...at })
  let { seen, found } = await look()
  if (found === undefined && drawn.typed) {
    await page.act({ op: 'type', ...at, value: wanted })
    ;({ seen, found } = await look())
  }
  if (found === undefined) throw new Error(`no option "${wanted}": ${offered(seen.elements)}`)
  await page.act({ op: 'click', ref: found.ref, epoch: seen.epoch })
}
