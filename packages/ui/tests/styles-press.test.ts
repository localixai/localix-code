/**
 * Every custom button is seen to be pressed (docs/ui.md, "Press"): a button with no pressed state
 * leaves a person unsure the press was taken, and on a touch screen, where nothing is pointed at,
 * it answers nothing at all. Read from the source: each ui class written on a `<button>` has a
 * rule for `:active` in the ui's sheets, or stands beside a class of the ui's buttons, which has.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(import.meta.dir, '..', 'src')

/** A press on these is no press of a control. */
const NOT_A_CONTROL = new Set([
  // The ground under a picture shown large, or under the side lying over the panes: the way out.
  'lx-tool-shot-backdrop',
  'lx-side-veil',
  // A row's side held down, and a tab's name: the row and the tab are drawn pressed.
  'lx-hold-row-acts',
  'lx-doc-tab-name',
  // The downloads' button wears the look of the bar it stands in, press included.
  'lx-dl-trigger',
])

const files = (end: string): readonly string[] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith(end))

const css = files('.css')
  .map((path) => readFileSync(join(SRC, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))
  .join('\n')

/** The ui classes a rule for `:active` names, in every window: a phone's own rule leaves the desk's
 *  button still. */
const pressed = new Set(
  [...css.matchAll(/([^{};]+)\{/g)]
    .map(([, selector]) => selector ?? '')
    .filter((selector) => selector.includes(':active') && !/^\s*@|\[data-phone\]/.test(selector))
    .flatMap((selector) => [...selector.matchAll(/\.(lx-[\w-]+)/g)].map(([, name]) => name ?? '')),
)

/** The text of the opening tag that starts at `from`: up to the `>` outside every brace, so an
 *  arrow in a handler does not end it, nor the classes of what the button holds come with it. */
function openingTag(text: string, from: number): string {
  let depth = 0
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '{') depth += 1
    else if (text[at] === '}') depth -= 1
    else if (text[at] === '>' && depth === 0) return text.slice(from, at)
  }
  return text.slice(from)
}

/** Each button's ui classes, as its `className` says them, by where it is written. */
const buttons = files('.tsx').flatMap((path) => {
  const text = readFileSync(join(SRC, path), 'utf8')
  return [...text.matchAll(/<button\b/g)].map(({ index }) => {
    const tag = openingTag(text, index)
    const names = tag.slice(tag.indexOf('className=')).matchAll(/(?<=["'`\s])lx-[\w-]*\w/g)
    return { path, names: tag.includes('className=') ? [...names].map(([name]) => name) : [] }
  })
})

test('every custom button has a pressed state', () => {
  const still = buttons
    .filter(({ names }) => names.length > 0 && !names.some((name) => NOT_A_CONTROL.has(name)))
    .filter(({ names }) => !names.some((name) => pressed.has(name)))
    .map(({ path, names }) => `${names.join('.')} (${path})`)
  expect(buttons.length).toBeGreaterThan(40)
  expect(still).toEqual([])
})
