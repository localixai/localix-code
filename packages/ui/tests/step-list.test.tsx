/**
 * A long chain's steps stand in parts (`activity/step-list.tsx`): the first are drawn as it unfolds and the others are boxes as
 * tall as their lines, a new call draws anew only the part it comes to, and once words are looked for every step is in the
 * page. What comes and goes as one scrolls is the browser's to say (`apps/catalog/tests/calls-many.e2e.test.ts`).
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { Step } from '../src/lib/rows.ts'
import { StepList } from '../src/session/activity/step-list.tsx'
import { RowsSearched } from '../src/session/row-window.ts'
import { tool } from './support/items.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

/** The browser's word on what is near: said of each part as it begins to be followed, and then only as that changes. */
const near = { parts: 3, height: 480 }
class Observer {
  constructor(private tell: (entries: readonly { isIntersecting: boolean }[]) => void) {}
  observe(part: Element): void {
    part.getBoundingClientRect = () => ({ top: 0, height: near.height }) as DOMRect
    const at = Array.from(document.querySelectorAll('ol')).indexOf(part as HTMLOListElement)
    queueMicrotask(() => this.tell([{ isIntersecting: at < near.parts }]))
  }
  disconnect(): void {
    this.tell = () => undefined
  }
}
const realObserver = globalThis.IntersectionObserver
const observed = (is: boolean) => {
  globalThis.IntersectionObserver = (is ? Observer : realObserver) as typeof IntersectionObserver
}

let root: Root | null = null
const close = async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
}
afterEach(async () => {
  await close()
  observed(false)
  near.height = 480
})

const chain = (calls: number): readonly Step[] =>
  Array.from({ length: calls }, (_, at) => ({
    kind: 'tool',
    tool: tool(`t${at}`, { title: `Read ${at}.ts` }),
    children: [],
  }))

let drawn: string[] = []
const draw = (step: Step) => {
  if (!('tool' in step)) return null
  drawn.push(step.tool.id)
  return <span className="step">{step.tool.title}</span>
}

async function show(steps: readonly Step[], isSearched = false) {
  root ??= createRoot(document.body.appendChild(document.createElement('div')))
  drawn = []
  await act(async () =>
    root?.render(
      <RowsSearched value={isSearched}>
        <StepList label="Steps" steps={steps} draw={draw} />
      </RowsSearched>,
    ),
  )
  return Array.from(document.querySelectorAll('ol'))
}

test('a short chain is drawn whole; of a long one the first parts, and boxes for the rest', async () => {
  expect(await show(chain(12))).toHaveLength(1)
  expect(document.querySelectorAll('.step')).toHaveLength(12)
  await close()

  const parts = await show(chain(90))
  expect(parts.map((part) => part.children.length)).toEqual([20, 20, 20, 0, 0])
  expect(parts.map((part) => part.style.blockSize)).toEqual([
    '',
    '',
    '',
    'calc(0px + 20 * var(--lx-step-line))',
    'calc(0px + 10 * var(--lx-step-line))',
  ])
})

test('a new call draws anew only the part it comes to', async () => {
  const steps = chain(45)
  await show(steps)
  const [more] = chain(1)
  if (more === undefined) throw new Error('no step')
  // The chain is built anew around the calls it had, as each update builds it.
  const next = [
    ...steps.map((step) => ({ ...step })),
    { ...more, tool: tool('new', { title: 'Run' }) } as Step,
  ]
  await show(next)
  expect(drawn).toHaveLength(6)
  expect(drawn.at(-1)).toBe('new')
  await show(next.map((step) => ({ ...step })))
  expect(drawn).toEqual([])
})

test('a call that begins a part of its own is seen at once', async () => {
  const steps = chain(81)
  await show(steps.slice(0, 80))
  const parts = await show(steps)
  expect(parts.map((part) => part.children.length)).toEqual([20, 20, 20, 0, 1])
})

test('once words are looked for every step is in the page, and stays where it is read', async () => {
  const steps = chain(100)
  await show(steps)
  await show(steps, true)
  expect(document.querySelectorAll('.step')).toHaveLength(100)
  await show(steps)
  expect(document.querySelectorAll('.step')).toHaveLength(100)
})

const counts = (parts: readonly Element[]) => parts.map((part) => part.children.length)

test('once nothing is looked for any more only the steps near the view stay, and what was used in Find', async () => {
  observed(true)
  const steps = chain(120)
  expect(counts(await show(steps))).toEqual([20, 20, 20, 0, 0, 0])
  const all = await show(steps, true)
  expect(counts(all)).toEqual([20, 20, 20, 20, 20, 20])
  await act(async () => all[4]?.querySelector('span')?.click())
  const parts = await show(steps)
  expect(counts(parts)).toEqual([20, 20, 20, 0, 20, 0])
  // As tall as it was.
  expect(parts[3]?.style.blockSize).toBe('calc(480px + 0 * var(--lx-step-line))')
  // What they used stays the next time too.
  await show(steps, true)
  expect(counts(await show(steps))).toEqual([20, 20, 20, 0, 20, 0])
})

test('calls that come while the chat is in a pane that is not shown are boxes', async () => {
  observed(true)
  const steps = chain(120)
  await show(steps.slice(0, 80))
  near.height = 0
  expect(counts(await show(steps))).toEqual([20, 20, 20, 0, 0, 0])
})
