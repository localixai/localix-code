/**
 * One story drawn alone, the page the layout tests open: every beat of it played at once, in a
 * frame of the asked width and height (the container's size, not the window's). Intents go
 * nowhere: what is shown is the state itself. A frame may name controls to press once it is drawn
 * (`press=Model: &press=Claude Code`), each by the start of its name, so it shows what they open
 * (a picker, a menu, a sheet), and one to point at (`point=69% context used`), so it shows what a
 * pointer over it opens (a card); then the story's own keys are typed (`keys`, a search that finds
 * nothing). `data-pressed` on the page says all of it was done.
 */
import { playKeys, story } from '@localix-code/fixtures'
import { createPageStore, mount } from '@localix-code/ui'

/** Gives the page's frame the width and height its address asks. */
export function sized(query: URLSearchParams): void {
  for (const key of ['width', 'height']) {
    const value = Number(query.get(key))
    if (value > 0) document.documentElement.style.setProperty(`--catalog-${key}`, `${value}px`)
  }
}

export function drawStory(root: HTMLElement, name: string, query: URLSearchParams): void {
  sized(query)
  root.className = 'catalog-frame'
  // The page's clock, which the layout tests fix, so a picture is the same on every run.
  const chosen = story(name, Date.now())
  const store = createPageStore({
    post: () => undefined,
    saved: { route: chosen.route, drafts: chosen.drafts ?? {} },
    save: () => undefined,
  })
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: chosen.state }] })
  store.receive({ type: 'ops', ops: chosen.beats.flatMap((beat) => beat.ops) })
  if (chosen.screen) store.receive({ type: 'show', screen: chosen.screen })
  mount(root, store, {})
  void play(query, chosen.keys ?? [])
}

/** Two frames: what was asked before has been drawn. */
export const drawn = async (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()))
  })

/** A control's words as assistive tools read them: its label, else its text but what is hidden
 *  from them (an agent's initials drawn as its mark). */
function wordsOf(node: HTMLElement): string {
  const label = node.getAttribute('aria-label')
  if (label !== null) return label
  const shown = node.cloneNode(true) as HTMLElement
  for (const hidden of shown.querySelectorAll('[aria-hidden="true"]')) hidden.remove()
  return shown.textContent ?? ''
}

/** The control whose words start with `name`. */
function named(name: string): HTMLElement | undefined {
  const controls = document.querySelectorAll<HTMLElement>(
    'button, [role="tab"], [role="button"], [role^="menuitem"], [role="option"]',
  )
  return Array.from(controls).find((node) => wordsOf(node).trim().startsWith(name))
}

/** How long a named control may take to be drawn. A part a busy machine draws later than the two
 *  frames after the press before (a row laid out once measured) is still pressed. */
const WAIT_MS = 10_000

/** The control whose words start with `name`, now or once a change of the page draws it, within
 *  [`WAIT_MS`]; none after that. Nothing is asked on a timer: each change of the page looks once. */
const appears = (name: string): Promise<HTMLElement | undefined> => comes(() => named(name))

/** What `find` finds, now or once a change of the page draws it, within [`WAIT_MS`]. */
export function comes(
  find: () => HTMLElement | null | undefined,
): Promise<HTMLElement | undefined> {
  const now = find() ?? undefined
  if (now !== undefined) return Promise.resolve(now)
  return new Promise((done) => {
    const watch = new MutationObserver(() => {
      const control = find() ?? undefined
      if (control === undefined) return
      watch.disconnect()
      clearTimeout(late)
      done(control)
    })
    const late = setTimeout(() => {
      watch.disconnect()
      done(undefined)
    }, WAIT_MS)
    watch.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
  })
}

/** A frame stopped short because no control named `name` was drawn: said on the page
 *  (`data-unpressed`), so the test that waited names it. */
function missing(name: string): void {
  document.documentElement.dataset['unpressed'] = name
}

/** Presses each named control in turn, as a click would, points at one, as a pointer coming over
 *  it would, then types the story's keys. A control never drawn stops the frame short of
 *  `data-pressed`, so a test waiting for it fails rather than measuring the wrong state. */
export async function play(query: URLSearchParams, keys: readonly string[]): Promise<void> {
  for (const name of query.getAll('press')) {
    await drawn()
    const control = await appears(name)
    if (control === undefined) return missing(name)
    control.click()
  }
  const point = query.get('point')
  if (point !== null) {
    await drawn()
    const control = await appears(point)
    if (control === undefined) return missing(point)
    // A mouse coming over it from outside: React hears its entering by the first event, and a card asks that it moved.
    control.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    control.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
  }
  await drawn()
  await playKeys(keys, drawn)
  document.documentElement.dataset['pressed'] = ''
}
