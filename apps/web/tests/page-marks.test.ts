/**
 * The person's comments shown in a page (`src-tauri/src/pages/scripts/marks.js`, TERM-173): one
 * layer at a time, gone with nothing to show, and a number pressed is its element's
 * (`pick.js`), also where it hangs out of a small one.
 */
import { afterAll, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'

const SCRIPTS = new URL('../src-tauri/src/pages/scripts/', import.meta.url)
const read = (name: string): string => readFileSync(new URL(name, SCRIPTS), 'utf8')
const page = new Window()
afterAll(() => page.close())
const run = (code: string): unknown =>
  (page as unknown as { eval: (code: string) => unknown }).eval(code)
const marks = (asked: unknown): unknown => run(`${read('marks.js')}(${JSON.stringify(asked)})`)
/** A mouse event `type` on `selector`, at `clientX` and 5 down. */
const mouse = (type: string, selector: string, clientX: number) =>
  page.document
    .querySelector(selector)
    ?.dispatchEvent(new page.MouseEvent(type, { bubbles: true, clientX, clientY: 5 }))
const layers = () => page.document.querySelectorAll('localix-marks').length

page.document.body.innerHTML = '<main><button id="pay">Pay</button></main>'
run(`document.getElementById('pay').getBoundingClientRect = () =>
  ({ left: 100, top: 200, right: 140, bottom: 220, width: 40, height: 20, x: 100, y: 200 })`)

test('marks called again take the place of those before, and none leaves nothing', () => {
  expect(marks({ marks: [{ n: 1, selector: '#pay' }], on: null })).toBe('marked')
  expect(marks({ marks: [{ n: 1, selector: '#pay' }], on: '#pay' })).toBe('marked')
  expect(layers()).toBe(1)
  expect(marks({ marks: [], on: null })).toBe('none')
  expect(layers()).toBe(0)
})

test('a selector the page does not have, or cannot read, shows nothing and breaks nothing', () => {
  expect(
    marks({
      marks: [
        { n: 1, selector: '#gone' },
        { n: 2, selector: '##' },
      ],
      on: '>',
    }),
  ).toBe('marked')
  expect(run(`document.querySelector('localix-marks').at(5, 5)`)).toBeNull()
})

test('a number pressed picks the element it stands for, beyond the element’s own edge', () => {
  run('globalThis.posted = []')
  marks({ marks: [{ n: 1, selector: '#pay' }], on: null })
  run(`${read('pick.js')}(1, ${read('evidence.js')}, (body) => globalThis.posted.push(body))`)
  // The number stands round the element's top right corner; the press lands on the page behind it.
  page.document.querySelector('main')?.dispatchEvent(
    new page.MouseEvent('click', {
      bubbles: true,
      clientX: 146,
      clientY: 194,
    }),
  )
  const [post] = run('globalThis.posted') as string[]
  expect(JSON.parse(post ?? '{}')).toMatchObject({
    picked: { element: { selector: '#pay' } },
  })
})

test('where the element written about stands is told, once for each place', () => {
  run('globalThis.told = []')
  const asked = JSON.stringify({ marks: [], on: '#pay' })
  run(`${read('marks.js')}(${asked}, (body) => globalThis.told.push(body))`)
  page.dispatchEvent(new page.Event('resize'))
  const told = (run('globalThis.told') as string[]).map((body) => JSON.parse(body) as unknown)
  expect(told).toEqual([
    {
      kind: 'stands',
      on: '#pay',
      box: { x: 100, y: 200, width: 40, height: 20 },
      width: page.innerWidth,
    },
  ])
})

test('a press after a scroll picks what is under it now, not what the pointer was over before', () => {
  run('globalThis.posted = []')
  marks({ marks: [], on: null })
  run(`${read('pick.js')}(2, ${read('evidence.js')}, (body) => globalThis.posted.push(body))`)
  mouse('mousemove', '#pay', 5)
  page.dispatchEvent(new page.Event('scroll'))
  mouse('click', 'main', 5)
  const [post] = run('globalThis.posted') as string[]
  expect(JSON.parse(post ?? '{}')).toMatchObject({ picked: { element: { role: 'main' } } })
})

test('nothing is marked under a note that stands over the page', () => {
  run('globalThis.posted = []')
  run('globalThis.localixCovers = [{ x: 0, y: 0, width: 50, height: 50 }]')
  run(`${read('pick.js')}(3, ${read('evidence.js')}, (body) => globalThis.posted.push(body))`)
  mouse('mousemove', '#pay', 5)
  mouse('click', 'main', 60)
  run('globalThis.localixCovers = []')
  const [post] = run('globalThis.posted') as string[]
  expect(JSON.parse(post ?? '{}')).toMatchObject({ picked: { element: { role: 'main' } } })
})
