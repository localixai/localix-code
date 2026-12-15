/**
 * One story drawn alone, the page the layout tests open: every beat of it played at once, in a
 * frame of the asked width and height (the container's size, not the window's). Intents go
 * nowhere: what is shown is the state itself. A frame may name controls to press once it is drawn
 * (`press=Model: &press=Claude Code`), each by the start of its name, so it shows what they open
 * (a picker, a menu, a sheet), and one to point at (`point=17% context used`), so it shows what a
 * pointer over it opens (a card); then the story's own keys are typed (`keys`, a search that finds
 * nothing). `data-pressed` on the page says all of it was done.
 */
import { playKeys, story } from '@localix-code/fixtures'
import { createPageStore, mount } from '@localix-code/ui'

export function drawStory(root: HTMLElement, name: string, query: URLSearchParams): void {
  for (const key of ['width', 'height']) {
    const value = Number(query.get(key))
    if (value > 0) document.documentElement.style.setProperty(`--catalog-${key}`, `${value}px`)
  }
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

/** Two frames: what the press before opened has been drawn. */
const drawn = async (): Promise<void> =>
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
    'button, [role="tab"], [role="button"], [role="menuitem"], [role="option"]',
  )
  return Array.from(controls).find((node) => wordsOf(node).trim().startsWith(name))
}

/** Presses each named control in turn, as a click would, points at one, as a pointer coming over
 *  it would, then types the story's keys. A control not found stops the frame short of
 *  `data-pressed`, so a test waiting for it fails rather than measuring the wrong state. */
async function play(query: URLSearchParams, keys: readonly string[]): Promise<void> {
  for (const name of query.getAll('press')) {
    await drawn()
    const control = named(name)
    if (control === undefined) return
    control.click()
  }
  const point = query.get('point')
  if (point !== null) {
    await drawn()
    const control = named(point)
    if (control === undefined) return
    // A pointer coming over it from outside: React hears its entering by this one event.
    control.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  }
  await drawn()
  await playKeys(keys, drawn)
  document.documentElement.dataset['pressed'] = ''
}
