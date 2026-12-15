/**
 * The steps of work a person begins on one device and carries on on another (TERM-118 E6.4),
 * each through the web's host as a page sends it and each waited for as the page sees it: a
 * project with a branch out and a change on it, a task made, a chat begun with a prompt, a
 * terminal opened and typed into, links added at the revision held, a question answered.
 */
import type { Page } from '@playwright/test'

import type { RelayRig } from './relay-rig.ts'
import type { Seen } from './web-tasks.ts'
import { act, onMachine, seen, until } from './web-tasks.ts'

export const FILE = { kind: 'file', path: 'notes.md' }
export const BRANCH = { kind: 'gitBranch', repo: null, branch: 'fix/login' }

/** The project `alpha` on the machine: a repository with `fix/login` out and a change on it. */
export async function project(rig: RelayRig): Promise<string> {
  const { open, write, git } = onMachine(rig)
  const root = await open('alpha')
  await write('notes.md', 'first\n')
  await git('init', '-q', '-b', 'main')
  await git('add', '.')
  await git('commit', '-q', '-m', 'first')
  await git('checkout', '-q', '-b', 'fix/login')
  await write('notes.md', 'first\nsecond\n')
  return root
}

const taskTitled = (now: Seen, title: string) =>
  Object.entries(now.tasks).find(([, task]) => task.title === title)?.[0]

/** The page follows the project's tasks and makes one titled `title`: its id. */
export async function beginTask(page: Page, root: string, title: string): Promise<string> {
  await act(page, { type: 'tasks.follow', root, shelf: 'active' })
  await act(page, { type: 'task.create', operation: `make-${Date.now()}`, root, title, chat: null })
  await until(page, (now) => taskTitled(now, title) !== undefined)
  return taskTitled(await seen(page), title) ?? ''
}

/** The page begins a chat in `root` with `prompt`: its id, once it shows. */
export async function startChat(page: Page, root: string, prompt: string): Promise<string> {
  const before = new Set(Object.keys((await seen(page)).sessions))
  await act(page, {
    type: 'session.new',
    harness: null,
    cwd: root,
    prompt: { key: `start-${Date.now()}`, parts: [{ kind: 'text', text: prompt }] },
    model: null,
  })
  await until(page, (now) => Object.keys(now.sessions).some((id) => !before.has(id)))
  return Object.keys((await seen(page)).sessions).find((id) => !before.has(id)) ?? ''
}

/** A prompt to an open chat. */
export const say = (page: Page, chat: string, text: string) =>
  act(page, {
    type: 'prompt',
    session: chat,
    key: `say-${Date.now()}`,
    parts: [{ kind: 'text', text }],
  })

/** The page opens a terminal in `root` and shows it: its id, once it runs. */
export async function newTerminal(page: Page, root: string): Promise<string> {
  await act(page, { type: 'term.new', cwd: root, cols: 80, rows: 24 })
  await until(page, (now) => now.shown?.at === 'running')
  return (await seen(page)).shown?.id ?? ''
}

/** Typed into the terminal shown, Return at the end. */
export const type = (page: Page, text: string) =>
  act(page, { type: 'term.keys', keys: [{ type: 'text', text: `${text}\r` }] })

/** A change of the task at the revision the page holds, waited for until it shows. */
export async function change(page: Page, task: string, intent: Record<string, unknown>) {
  const revision = (await seen(page)).tasks[task]?.revision ?? 0
  await act(page, { ...intent, operation: `change-${Date.now()}`, task })
  await until(page, (now) => (now.tasks[task]?.revision ?? 0) > revision)
}

/** The one question the chat waits on, once it shows: its id. */
export async function question(page: Page, chat: string): Promise<string> {
  await until(page, (now) => (now.sessions[chat]?.asks.length ?? 0) === 1)
  return (await seen(page)).sessions[chat]?.asks[0] ?? ''
}

export const answer = (page: Page, chat: string, ask: string, option: string) =>
  act(page, { type: 'answer', session: chat, ask, answer: { kind: 'option', option } })

/** Whether the chat's text says `words` anywhere. */
export const says = (now: Seen, chat: string, words: string) =>
  (now.sessions[chat]?.texts ?? []).some((text) => text.includes(words))
