//! The mock host the hooks' specs run on: the `claude-code` module and React's runtime stood in,
//! and a session started on a host whose programs, files and watcher answer as a spec says. No
//! installed Claude session or desk is needed.

import { mock } from 'bun:test'

/** Every atom the hooks made, with its default: `/clear`, `/resume` and `/branch` reset them all. */
const atoms: { value: unknown; first: unknown }[] = []
export const resetAtoms = () => atoms.forEach(atom => { atom.value = atom.first })

mock.module('claude-code', () => ({
  atom: (_key: unknown, value: unknown) => {
    const made = { value, first: value }
    atoms.push(made)
    return made
  },
  read: async (_api: unknown, atom: { value: unknown }) => atom.value,
  update: async (_api: unknown, atom: { value: unknown }, change: (value: unknown) => unknown) => {
    atom.value = change(atom.value)
  },
}))

// Bun compiles the hooks' JSX to React's runtime, which only the host provides: the line is never
// drawn here, so an element is nothing.
const runtime = () => ({ jsx: () => null, jsxs: () => null, jsxDEV: () => null, Fragment: 'fragment' })
mock.module('react/jsx-dev-runtime', runtime)
mock.module('react/jsx-runtime', runtime)

const { register } = await import('./register')

export type Ran = { exitCode: number; stdout: string }
/** How the mock host answers one `$.process.run`; a rejection is a program that failed. */
type Runner = (argv: string[], timeoutMs: number) => Promise<Ran>

/** What the desk answers a call. */
export const answer = (_argv: string[]): Ran => ({ exitCode: 0, stdout: 'No tabs open.' })

/** What the watcher prints, by default: the app runs. */
export const RUNNING = [{ app: 'llxcode 0.2.0 (pid 7)', window: 'open', terminals: '1', tabs: ['t1 zsh'] }]

/** Which paths exist on the mock host, by default: the session's folder is inside a git
 * project one level up. */
const IN_PROJECT = async (path: string) => path === '/work/project/.git'

/** A session on a mock host whose programs answer as `runner` says and whose watcher prints
 * `watched` (one JSON line each, handed over in pieces) before it ends; the host grants the
 * watcher's pauses `sleeps` times, then refuses, and says a path exists as `exists` does. Its
 * hooks, once started. */
export async function session(
  runner: Runner,
  vars: Record<string, string> = {},
  watched: unknown[] = RUNNING,
  sleeps = 0,
  sessionId: () => string = () => 'sess-1',
  exists: (path: string) => Promise<boolean> = IN_PROJECT,
) {
  const read: string[] = []
  const calls: { argv: string[]; timeoutMs: number }[] = []
  const spawned: string[][] = []
  const timers: number[] = []
  const paused: number[] = []
  const submitted: string[] = []
  const appended: { message: { type: string; content: { type: string; text: string }[] } }[] = []
  type Handler = (api: unknown, event: unknown, next: (event: unknown) => Promise<unknown>) => Promise<unknown>
  const hooks = new Map<string, Handler>()
  const on = (event: string, filterOrHandler: unknown, handler?: Handler) => {
    hooks.set(event, handler ?? filterOrHandler as Handler)
    return { catch: () => undefined }
  }
  let followed!: () => void
  const following = new Promise<void>(resolve => { followed = resolve })
  const api = {
    env: { get: async (name: string) => vars[name] ?? (name === 'HOME' ? '/home/test' : undefined) },
    session: {
      id: async () => sessionId(),
      cwd: async () => '/work/project/nested',
      append: async (row: (typeof appended)[number]) => { appended.push(row) },
    },
    fs: {
      read: async (path: string) => {
        read.push(path)
        return '{"cards":[]}'
      },
      exists,
    },
    ui: { status: () => undefined, toast: () => undefined },
    command: { register: async () => undefined },
    prompt: { submit: async ({ text }: { text: string }) => { submitted.push(text) } },
    agent: { list: async () => [] },
    clock: {
      every: (ms: number) => { timers.push(ms) },
      sleep: async (ms: number) => {
        paused.push(ms)
        if (paused.length > sleeps) {
          followed()
          throw new Error('the mock host ended')
        }
      },
    },
    process: {
      run: async (argv: string[], init: { timeoutMs: number }) => {
        calls.push({ argv, timeoutMs: init.timeoutMs })
        return runner(argv, init.timeoutMs)
      },
      spawn: ({ argv }: { argv: string[] }) => ({
        async *[Symbol.asyncIterator]() {
          spawned.push(argv)
          const text = watched.map(line => `${JSON.stringify(line)}\n`).join('')
          // In pieces that cut lines apart, as a pipe hands them over.
          for (let at = 0; at < text.length; at += 7) yield { stream: 'stdout', text: text.slice(at, at + 7) }
        },
      }),
    },
  }
  register(on as never, {} as never)
  const next = async (event: unknown) => event
  await hooks.get('session.start')!(api, {}, next)
  await following
  // What the start left running beside it (the project's folder found, its board read) is done.
  await new Promise(resolve => setTimeout(resolve, 0))
  const hook = (name: string, event: unknown, after = next) => hooks.get(name)!(api, event, after)
  return { calls, spawned, timers, paused, submitted, appended, read, hook }
}

/** A program that started and hangs: the host kills it once its time is out, and rejects. */
export const hung = (timeoutMs: number) =>
  new Promise<Ran>((_, reject) => setTimeout(() => reject(new Error('timed out')), timeoutMs))
