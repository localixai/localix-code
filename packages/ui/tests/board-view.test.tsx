/**
 * The board tab as a person uses it: it follows the folder's active tasks while it is open and
 * lets them go as it closes; the cards stand in their columns by place; a title typed into the
 * new card field and Return makes one in Backlog; a card without a chat runs in a new chat whose
 * first message is its chip (going into Doing), and once localixd has made that chat the task is
 * given it; a card with a chat opens it; a card opened shows its note, result and history, and
 * Accept, Send Back, Comment and the note are the person's changes; a comment refused for meeting
 * another change keeps its words.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, TaskView, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { BoardDoc } from '../src/board/board-view.tsx'
import { createPageStore } from '../src/page/store.ts'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
// The store tells the page once a frame; here at once, so what it received is drawn. No frame is
// left waiting (null), so every message after the first is drawn too.
Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => (run(), null) })

const task = (id: string, over: Partial<TaskView> = {}): TaskView => ({
  id,
  projectId: 'p1',
  root: '/w/shop',
  title: `Task ${id}`,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
  archivedAt: null,
  chat: null,
  links: [],
  column: 'todo',
  order: 1,
  note: null,
  worker: null,
  blocked: null,
  result: null,
  steps: [],
  ...over,
})

function stateOf(tasks: readonly TaskView[]): ViewState {
  return {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    workspace: { ...EMPTY_STATE.workspace, folders: [{ name: 'shop', path: '/w/shop' }] },
    tasks: { ...EMPTY_STATE.tasks, byId: Object.fromEntries(tasks.map((one) => [one.id, one])) },
  }
}

function mounted(tasks: readonly TaskView[]) {
  const posted: Intent[] = []
  const store = createPageStore({
    post: (intent) => posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: stateOf(tasks) }] })
  const box = page.document.body.appendChild(
    page.document.createElement('div'),
  ) as unknown as HTMLElement
  const root = createRoot(box)
  act(() => root.render(<BoardDoc store={store} />))
  return { posted, store, box, root }
}

const column = (box: HTMLElement, name: string) =>
  box.querySelector(`section[data-column='${name}']`) as HTMLElement

const press = (node: Element, key: string, more: object = {}) =>
  act(
    () =>
      void node.dispatchEvent(
        new page.KeyboardEvent('keydown', { key, bubbles: true, ...more }) as never,
      ),
  )

const button = (box: HTMLElement, label: string) =>
  box.querySelector(`button[aria-label="${label}"]`) as HTMLElement

test('it follows the active list while open, and the cards stand in their columns by place', () => {
  const { posted, box, root } = mounted([
    task('a', { order: 20 }),
    task('b', { order: 10 }),
    task('c', { column: 'doing' }),
    task('z', { archivedAt: 5 }),
  ])
  expect(posted.filter((one) => one.type === 'tasks.follow')).toEqual([
    { type: 'tasks.follow', root: '/w/shop', shelf: 'active' },
  ])
  const todo = [...column(box, 'todo').querySelectorAll('.lx-board-card')]
  expect(todo.map((card) => card.getAttribute('data-task'))).toEqual(['b', 'a'])
  expect(column(box, 'doing').textContent).toContain('Task c')
  expect(box.textContent).not.toContain('Task z')
  // Empty quiet columns are rails, which still say their name.
  expect(button(box, 'Show Review, 0')).not.toBeNull()
  act(() => root.unmount())
  expect(posted.filter((one) => one.type === 'tasks.unfollow')).toHaveLength(1)
})

test('a title typed into the new card field and Return makes a card in Backlog', () => {
  const { posted, box, root } = mounted([])
  const field = box.querySelector('input[aria-label="New card in Backlog"]') as HTMLInputElement
  act(() => typeInto(field, '  Fix  the login '))
  press(field, 'Enter')
  expect(posted.find((one) => one.type === 'task.create')).toMatchObject({
    root: '/w/shop',
    title: 'Fix the login',
    chat: null,
    column: null,
  })
  act(() => root.unmount())
})

test('a card runs in a new chat with its chip, into Doing, and is given the chat once made', () => {
  const { posted, store, box, root } = mounted([task('a')])
  act(() => button(box, 'Run in Chat').click())
  expect(posted.find((one) => one.type === 'task.move')).toMatchObject({
    task: 'a',
    column: 'doing',
  })
  const started = posted.find((one) => one.type === 'session.new')
  if (started?.type !== 'session.new' || started.prompt === null) throw new Error('no chat started')
  expect(started.cwd).toBe('/w/shop')
  expect(started.prompt.parts).toContainEqual({
    kind: 'ref',
    ref: { kind: 'card', card: 'a', label: 'Task a' },
  })
  act(() => {
    store.receive({ type: 'route', route: { kind: 'session', session: 's-7' as never } })
    store.receive({
      type: 'launch',
      key: started.prompt?.key as never,
      session: null,
      error: null,
      signIn: false,
    })
  })
  expect(posted.find((one) => one.type === 'task.chat')).toMatchObject({ task: 'a', chat: 's-7' })
  act(() => root.unmount())
})

test('a card with a chat opens it', () => {
  const { posted, box, root } = mounted([task('a', { chat: 's-1' as never })])
  act(() => button(box, 'Open Chat').click())
  expect(posted.at(-1)).toEqual({ type: 'task.openChat', task: 'a' })
  act(() => root.unmount())
})

test('⌥→ moves a card to the next column', () => {
  const { posted, box, root } = mounted([task('a')])
  press(box.querySelector('[data-task="a"]') as Element, 'ArrowRight', { altKey: true })
  expect(posted.at(-1)).toMatchObject({ type: 'task.move', task: 'a', column: 'doing' })
  act(() => root.unmount())
})

test('a card in Review opened shows what was handed in and its history, and is accepted', () => {
  const steps = [
    { at: 1, by: 'person', device: 'mac', to: 'todo', text: null },
    { at: 2, by: 'tests', device: 'mac', to: 'review', text: 'Fixed both forms' },
  ]
  const { posted, box, root } = mounted([
    task('a', {
      column: 'review',
      worker: 'tests',
      result: 'Fixed both forms',
      note: 'Login',
      steps,
    }),
  ])
  act(() => (box.querySelector('[data-task="a"]') as HTMLElement).click())
  const detail = box.querySelector('aside.lx-card-detail') as HTMLElement
  expect(detail.textContent).toContain('Fixed both forms')
  expect(detail.textContent).toContain('tests moved it to Review')
  expect((detail.querySelector('textarea[aria-label="Note"]') as HTMLTextAreaElement).value).toBe(
    'Login',
  )
  const accept = [...detail.querySelectorAll('button')].find((one) => one.textContent === 'Accept')
  act(() => accept?.click())
  expect(posted.at(-1)).toMatchObject({ type: 'task.move', task: 'a', column: 'done' })
  act(() => root.unmount())
})

test('a comment is sent as the person’s and kept when refused, emptied when taken', () => {
  const { posted, store, box, root } = mounted([task('a')])
  act(() => (box.querySelector('[data-task="a"]') as HTMLElement).click())
  const field = box.querySelector(
    'textarea[aria-label="The agent reads this."]',
  ) as HTMLTextAreaElement
  act(() => typeInto(field, 'Use the new key'))
  press(field, 'Enter', { metaKey: true })
  const sent = posted.at(-1)
  if (sent?.type !== 'task.comment') throw new Error('no comment sent')
  expect(sent.text).toBe('Use the new key')
  const status = (over: object) => ({ ...stateOf([task('a')]).tasks.status, ...over })
  const tell = (over: object) =>
    act(() => store.receive({ type: 'ops', ops: [{ op: 'tasks.status', status: status(over) }] }))
  tell({ pending: [{ operation: sent.operation, task: 'a', state: 'sent', retry: true }] })
  tell({
    problem: 'The task was changed elsewhere; it shows as it is now.',
    refused: sent.operation,
  })
  expect(field.value).toBe('Use the new key')
  expect(box.textContent).toContain('The task was changed elsewhere')
  press(field, 'Enter', { metaKey: true })
  const again = posted.at(-1)
  if (again?.type !== 'task.comment' || again === sent) throw new Error('not sent again')
  tell({ answered: [again.operation] })
  expect(field.value).toBe('')
  act(() => root.unmount())
})
