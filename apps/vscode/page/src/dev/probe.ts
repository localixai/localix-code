/**
 * The dev page's geometry probe for the model picker (`probe=picker`, `stop=<n>` to stay at step
 * n for a screenshot): opens the picker, then types in its search, clears it, shows the Codex
 * tab, opens the Agent setting, picks a value, and toggles Fast mode, writing the panel's box
 * after each step into `#probe` so a headless browser can read it back. A box that differs from
 * the first is marked MOVED. `drag=over|drop` plays a drag of two explorer files and a folder
 * onto the composer (`dragDev`), to see the overlay or what a drop attaches.
 */
import { playKeys } from '@localix-code/fixtures'

const STEP_MS = 450

/** After each key played: long enough for the fake host's answer to it. */
export const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 250))

type Step = readonly [string, () => void]

const button = (test: (node: HTMLElement) => boolean) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '.lx-model-pop button, .lx-model-pop [role="option"]',
    ),
  ].find(test)

const byLabel = (label: string) => button((node) => node.getAttribute('aria-label') === label)
const byText = (text: string) => button((node) => (node.textContent ?? '').trim().startsWith(text))

const STEPS: readonly Step[] = [
  ['open', () => void playKeys(['Mod+.'], pause)],
  ['type "son"', () => void playKeys(['=son'], pause)],
  ['clear search', () => void playKeys(['='], pause)],
  ['Codex tab', () => byLabel('Codex')?.click()],
  ['open Agent', () => byText('Agent')?.click()],
  ['pick Reviewer', () => byText('Reviewer')?.click()],
  ['toggle Fast', () => byText('Fast mode')?.click()],
]

function boxOf(): string {
  const panel = document.querySelector('.lx-model-pop')
  if (!panel) return 'no panel'
  const { x, y, width, height } = panel.getBoundingClientRect()
  return [x, y, width, height].map((n) => n.toFixed(1)).join(', ')
}

export function probePicker(stop: number): void {
  const out = document.createElement('pre')
  out.id = 'probe'
  out.hidden = true
  document.body.append(out)
  let first: string | null = null
  const run = (index: number) => {
    const step = STEPS[index]
    if (!step || index > stop) return
    step[1]()
    setTimeout(() => {
      const box = boxOf()
      first ??= box
      out.textContent += `${step[0]}: ${box}${box === first ? '' : '  MOVED'}\n`
      run(index + 1)
    }, STEP_MS)
  }
  run(0)
}

/** Plays a drag from the explorer over the composer, and drops it when `drop`. */
export function dragDev(drop: boolean): void {
  const target = document.querySelector('.lx-composer')
  if (!target) return
  const data = new DataTransfer()
  const list = 'file:///Users/dev/code/atlas/src/sync/retry.ts\nfile:///Users/dev/code/atlas/docs/'
  data.setData('application/vnd.code.uri-list', list)
  data.setData('text/uri-list', list)
  const fire = (type: string) =>
    target.dispatchEvent(
      new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }),
    )
  // The editor's frame listens on the window: a drag the page takes must not reach it.
  let reached = 0
  const seen = () => (reached += 1)
  window.addEventListener('dragenter', seen)
  window.addEventListener('dragover', seen)
  fire('dragenter')
  fire('dragover')
  window.removeEventListener('dragenter', seen)
  window.removeEventListener('dragover', seen)
  document.body.dataset['dragReachedWindow'] = String(reached)
  if (drop) fire('drop')
}
