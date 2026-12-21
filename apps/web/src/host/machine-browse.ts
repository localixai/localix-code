/**
 * Another machine of a window's list in the sheet of where the person works
 * (`CrumbsProps.browse`): its projects and folders read through a quiet window of the warm pool
 * (`WarmWindowPool.peek`, `MachineWindowDeps.quiet`), so the window stays on the machine in use
 * until a project is opened there; then the address names that machine and project (`openOn`)
 * and the pool turns to the window it already holds. One work per window, so the sheet's tree is
 * not read anew each time it is drawn. Every host with a pool gives it: the phone's, the Mac's and
 * a browser's.
 */
import { folderBrowser } from '@localix-code/runtime'
import type { CrumbWork } from '@localix-code/ui'
import type { Scope } from '@localix-code/transport-relay'

import { keptOf } from './machine-location.ts'
import type { MachineWindow, WindowAt } from './machine-window.ts'
import type { Machines } from './machines.ts'
import type { WarmWindowPool } from './window-pool.ts'

const works = new WeakMap<MachineWindow, CrumbWork>()

/** A machine as a window's list has it. */
interface Listed {
  readonly id: string
  readonly name: string
  /** Where its projects start; empty where the machine says. */
  readonly root: string
}

export function machineBrowse<T extends Listed>(deps: {
  readonly list: readonly T[]
  readonly pool: WarmWindowPool
  readonly hub: { readonly machines: Machines; readonly scope: Scope | null } | undefined
  /** Makes the quiet window of `other`, at `at`. */
  readonly window: (other: T, at: WindowAt) => MachineWindow
  readonly openOn: (machine: string, path: string) => void
}): (machine: string) => CrumbWork | null {
  const { list, pool, hub } = deps
  return (id) => {
    const other = list.find((each) => each.id === id)
    if (other === undefined) return null
    const at = { id, name: other.name, folder: '', kept: keptOf(id), closed: true }
    const made = pool.peek(id, hub, () => deps.window(other, at))
    const known = works.get(made)
    if (known !== undefined) return known
    const work: CrumbWork = {
      store: made.store,
      folder: '',
      openProject: (path) => deps.openOn(id, path),
      folders: {
        ...folderBrowser(made.host.request, other.root || null),
        start: other.root || '/',
      },
    }
    works.set(made, work)
    return work
  }
}
