/**
 * What the window's frames share (`window-frame.tsx`, `away-frame.tsx`): a machine that never
 * answers a read, the account's computers as a browser lists them with the one the window is on
 * in a given state, and the window's store, documents and layout made once for a frame.
 */
import type { listState } from '@localix-code/fixtures'
import { CWD } from '@localix-code/fixtures'
import type {
  Keeper,
  KeeperTold,
  MachineEntry,
  MachinesSlot,
  WorkspaceReaders,
} from '@localix-code/ui'
import { createDocsStore, createLayoutStore, createPageStore } from '@localix-code/ui'

type ViewState = ReturnType<typeof listState>

/** A computer's state, as the host's list gives it. */
export type ComputerState = NonNullable<MachineEntry['state']>

export const HOUR = 3_600_000
export const none = () => undefined

/** A read the machine never answers: the window waits on it. */
const never = () => new Promise<never>(() => undefined)

/** Every read of a machine that never answers, its folder the fixtures' project; its project's
 *  changes never come. */
export const READERS: WorkspaceReaders = {
  list: never,
  changes: never,
  git: new Proxy(
    {},
    { get: (_, key) => (key === 'root' ? CWD : never) },
  ) as WorkspaceReaders['git'],
  files: new Proxy(
    {},
    { get: (_, key) => (key === 'root' ? CWD : never) },
  ) as WorkspaceReaders['files'],
  watch: () => none,
  status: never,
  diff: never,
}

/** The account's computers as a browser lists them, the one the window is on in `state`, another
 *  (Build box) in `box`. */
export function computersSlot(
  state: ComputerState,
  box: ComputerState = { kind: 'offline', seen: Date.now() - 26 * HOUR },
): MachinesSlot {
  return {
    list: [
      {
        id: 'm1',
        name: 'Studio',
        detail: 'studio.local',
        way: 'relay',
        version: '0.11.0',
        state,
        admission: 'account',
      },
      {
        id: 'm2',
        name: 'Build box',
        detail: 'box.local',
        way: 'relay',
        version: '0.11.0',
        state: box,
        admission: 'account',
      },
      {
        id: 'm3',
        name: 'Laptop',
        detail: 'laptop.local',
        way: 'relay',
        state: { kind: 'remote_off' },
        admission: 'account',
      },
    ],
    current: 'm1',
    pick: none,
    self: 'This browser',
    account: true,
    join: none,
    remove: () => Promise.resolve('removed'),
  }
}

/** A memory the window keeps its tabs and layout in, for the frame alone. */
function memory() {
  const kept = new Map<string, string>()
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: kept.set.bind(kept) }
}

/** The window's parts, made once for the frame. */
export function partsOf(state: ViewState) {
  const store = createPageStore({ post: none, saved: null, save: none })
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state }] })
  const keeping = memory()
  return {
    store,
    docs: createDocsStore(keeping, 'docs', none),
    layout: createLayoutStore(keeping, 'layout'),
  }
}

/** What the Mac app's keeper tells in a frame: the copy it keeps, found and up to date. */
const KEPT_TOLD: KeeperTold = {
  used: {
    program: '/Users/ana/.localixd/bin/localixd',
    shown: '~/.localixd/bin/localixd',
    version: '0.11.0',
    from: 'kept up to date by Localix Code',
    kept: true,
  },
  installing: null,
  failed: null,
  looking: false,
}

/** The Mac app's keeper of its engine, in the frames of its own computer. */
export const KEEPER: Keeper = {
  told: () => Promise.resolve(KEPT_TOLD),
  watch: () => none,
  install: () => Promise.resolve(KEPT_TOLD),
  update: () => Promise.resolve({ newest: '0.11.0' }),
  restart: () => Promise.resolve(),
  reveal: () => Promise.resolve(),
}
