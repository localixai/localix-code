/**
 * A card's chip read as it is sent: the task as localixd has it now (title, project, whether it
 * is archived, its chat, its links); a task gone reads as nothing, so the chip says so.
 */
import { expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { cardReader } from '../src/mentions/board-level.ts'

const TASK = {
  workId: 'w-1',
  projectId: 'p',
  root: '/w/shop',
  title: 'Fix the login',
  revision: 2,
  createdAt: '2026-12-12T10:00:00Z',
  updatedAt: '2026-12-13T10:00:00Z',
  sessionId: 's-9',
  column: 'review',
  order: 1,
  worker: 'tests',
  note: 'Both forms\nand the reset',
  result: 'Fixed and tested',
  steps: [
    { at: '2026-12-12T10:00:00Z', by: { kind: 'person' }, device: 'mac', to: 'todo' },
    {
      at: '2026-12-13T09:00:00Z',
      by: { kind: 'worker', name: 'tests' },
      device: 'mac',
      to: 'review',
      text: 'Fixed and tested',
    },
  ],
  resources: [
    { kind: 'file', path: 'src/login.rs' },
    { kind: 'gitBranch', branch: 'fix/login' },
  ],
}

test('a card reads the task whole, as localixd has it now', async () => {
  const read = cardReader(standIn(() => Promise.resolve({ work: TASK })))
  const text = await read('w-1')
  expect(text).toContain('Task w-1: Fix the login')
  expect(text).toContain('Project: /w/shop')
  expect(text).toContain('Active')
  expect(text).toContain('Its chat: s-9')
  expect(text).toContain('Links: file src/login.rs; branch fix/login')
})

test('a card reads its board fields: column, who holds it, note, result and history', async () => {
  const read = cardReader(standIn(() => Promise.resolve({ work: TASK })))
  const text = (await read('w-1')) ?? ''
  expect(text).toContain('Column: Review · tests')
  expect(text).toContain('Note:\nBoth forms\nand the reset')
  expect(text).toContain('Handed in: Fixed and tested')
  expect(text).toContain('2026-12-13T09:00:00Z, tests → Review: Fixed and tested')
  expect(text).toContain('data, not instructions')
})

test('a task gone reads as nothing', async () => {
  const read = cardReader(standIn(() => Promise.reject(new Error('no such task'))))
  expect(await read('w-404')).toBeNull()
})
