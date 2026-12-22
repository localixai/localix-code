/**
 * The pick as a page's web view runs it (`src-tauri/src/pages/scripts/pick.js`, TERM-136), in a
 * page of its own: it names nothing on the page's global object, so no script of the page can end
 * it with an element of its own choosing, and a later pick still ends the earlier one, as given up;
 * a pick let go from the window (`unpick.js`) leaves the page to the person at once.
 */
import { afterAll, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'

const SCRIPTS = new URL('../src-tauri/src/pages/scripts/', import.meta.url)
const read = (name: string): string => readFileSync(new URL(name, SCRIPTS), 'utf8')

const page = new Window()
afterAll(() => page.close())

/** Runs `code` as the web view runs a script of the app's, in the page's own world. */
const run = (code: string): unknown =>
  (page as unknown as { eval: (code: string) => unknown }).eval(code)

/** A pick's post, as the shell reads it. */
interface Post {
  readonly kind: string
  readonly ask: number
  readonly picked: unknown
}

/** What the pick posted, each as the shell reads it. */
const posts = (): Post[] =>
  (run('globalThis.posted') as string[]).map((body) => JSON.parse(body) as Post)

const pick = (ask: number): unknown =>
  run(`${read('pick.js')}(${ask}, ${read('evidence.js')}, (body) => globalThis.posted.push(body))`)

test('a pick names nothing a page can call, and the next one ends it as given up', async () => {
  run('globalThis.posted = []')
  const before = new Set(Object.getOwnPropertyNames(page))
  expect(pick(1)).toBe('picking')
  const added = Object.getOwnPropertyNames(page).filter((name) => !before.has(name))
  expect(added).toEqual([])
  expect(pick(2)).toBe('picking')
  // The earlier pick hears its outline go as the page's observers do, after the script.
  await new Promise((done) => setTimeout(done, 0))
  expect(posts()).toEqual([{ kind: 'picked', ask: 1, picked: null }])
  expect(page.document.querySelectorAll('localix-pick').length).toBe(1)
})

test("the person's click picks the element under it", () => {
  run('globalThis.posted = []')
  page.document.body.innerHTML = '<button id="pay">Pay</button>'
  expect(pick(3)).toBe('picking')
  const button = page.document.getElementById('pay')
  button?.dispatchEvent(new page.MouseEvent('click', { bubbles: true }))
  // The pick before it, its outline gone, gave up as the click came, and took nothing of it.
  expect(posts().map(({ ask, picked }) => [ask, picked === null])).toEqual([
    [2, true],
    [3, false],
  ])
  const post = posts().at(-1)
  expect(post?.picked).toMatchObject({ element: { role: 'button', name: 'Pay', selector: '#pay' } })
  expect(page.document.querySelectorAll('localix-pick').length).toBe(0)
})

test('a pick let go from the window ends as given up, and the next click is the page’s', async () => {
  run('globalThis.posted = []')
  page.document.body.innerHTML = '<button id="pay">Pay</button>'
  const button = page.document.getElementById('pay')
  let paid = 0
  button?.addEventListener('click', () => (paid += 1))
  expect(pick(4)).toBe('picking')
  run(read('unpick.js'))
  await new Promise((done) => setTimeout(done, 0))
  expect(posts()).toEqual([{ kind: 'picked', ask: 4, picked: null }])
  button?.dispatchEvent(new page.MouseEvent('click', { bubbles: true, cancelable: true }))
  expect(paid).toBe(1)
  expect(posts().length).toBe(1)
  // With no pick under way there is nothing to end.
  run(read('unpick.js'))
  expect(posts().length).toBe(1)
})
