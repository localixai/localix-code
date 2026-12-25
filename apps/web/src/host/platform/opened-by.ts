/**
 * Who takes an address a page of the window asked a new window for (a link to a new tab, a
 * script's): the agent's call acting in that page while it runs, so the new page is a tab of that
 * agent's chat and is told in the call's answer (`hands/window-hands.ts`); with no call there, the
 * workspace in front (`openInside`). The shell's word names the page that asked, and the newest
 * call in it takes it.
 */
type Take = (url: string) => void

const takers = new Map<string, readonly Take[]>()

/** `take` is given what page `id` asks a window for, until the returned call. */
export function takeOpened(id: string, take: Take): () => void {
  takers.set(id, [...(takers.get(id) ?? []), take])
  return () => {
    const left = (takers.get(id) ?? []).filter((each) => each !== take)
    if (left.length === 0) takers.delete(id)
    else takers.set(id, left)
  }
}

/** Gives `url`, asked for by page `id`, to the call acting there; false when none does. */
export function openedBy(id: string, url: string): boolean {
  const take = takers.get(id)?.at(-1)
  take?.(url)
  return take !== undefined
}
