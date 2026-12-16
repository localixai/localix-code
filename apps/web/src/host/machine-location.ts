/**
 * Where a window of a machine stands (TERM-120): the machine and project of this tab, restored
 * by its address and the page's storage. Addresses carry only opaque keys: a project's, minted the
 * first time it opens. No project open (a browser that cannot know the machine's home) carries
 * none, and a key this browser never minted (an address from another browser, or a kept one
 * forgotten) is dropped, the window starting where the machine starts. Choosing another machine
 * or project goes to an address that names it; a chat chosen with no project open goes with its
 * project's address (`chat`), read once by the window it opens.
 */

/** The prefix every place is kept under. It names the page's first builds, a preview: a person's
 *  open projects, tabs and layouts live under it, so it stays as it was. */
const KEPT = 'localix.preview'
/** The address's part that carries a chat into the project's window it was chosen for. */
const CHAT = 'chat'

/** What the window's place is read from and written to: the page's own, or a test's. */
export interface Here {
  readonly href: string
  readonly storage: Pick<Storage, 'getItem' | 'setItem'>
  /** Shows `url` as the tab's address, in place of the one it opened at. */
  readonly replace: (url: URL) => void
  /** Leaves for `url`: the window opens again there. */
  readonly go: (url: URL) => void
  /** A new opaque key for a project's address. */
  readonly mint: () => string
}

/** The page's own address, storage and history. */
const pageHere = (): Here => ({
  href: location.href,
  storage: localStorage,
  replace: (url) => history.replaceState(null, '', url),
  go: (url) => location.assign(url),
  mint: () => crypto.randomUUID(),
})

type Machine = { readonly id: string; readonly root: string }

export function machineLocation<T extends Machine>(
  machines: readonly T[],
  here: Here = pageHere(),
) {
  const [first] = machines
  if (!first) throw Error('No machine to show')
  const { storage } = here
  const active = `${KEPT}.active.${first.id}`
  const url = new URL(here.href)
  // A chat chosen in a window with no project, carried here with its project: read once.
  const chat = url.searchParams.get(CHAT)
  url.searchParams.delete(CHAT)
  const target = url.searchParams.get('machine') ?? storage.getItem(active)
  const machine = machines.find((item) => item.id === target) ?? first
  const kept = `${KEPT}.project.${machine.id}`
  const pathKey = (id: string) => `${kept}.ref.${id}`
  const last =
    storage.getItem(pathKey(url.searchParams.get('project') ?? '')) ??
    storage.getItem(kept) ??
    machine.root
  const remember = (path: string) => {
    storage.setItem(kept, path)
    url.searchParams.set('machine', machine.id)
    if (path === '') {
      url.searchParams.delete('project')
      return
    }
    const byPath = `${kept}.address.${path}`
    const id = storage.getItem(byPath) ?? here.mint()
    storage.setItem(byPath, id)
    storage.setItem(pathKey(id), path)
    url.searchParams.set('project', id)
  }
  storage.setItem(active, machine.id)
  remember(last)
  here.replace(url)
  function select(id: string) {
    url.searchParams.set('machine', id)
    url.searchParams.delete('project')
    here.go(url)
  }
  /** Opens the project at `path`, the chat `chosen` in front of it where given. */
  function openProject(path: string, chosen?: string) {
    remember(path)
    if (chosen !== undefined) url.searchParams.set(CHAT, chosen)
    here.go(url)
  }
  const closed = last === ''
  return { machine, kept, closed, folder: last || machine.root, chat, select, openProject }
}
