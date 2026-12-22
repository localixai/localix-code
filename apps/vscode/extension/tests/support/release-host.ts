/**
 * An editor with no localixd and an `npx` on its PATH, and dl.localix.ai as a test says it answers:
 * what the installer's and the npm route's tests run in. The network is a `fetch` of the test's
 * own, the npx and the npm are stubs in a temporary folder, and nothing is placed anywhere.
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const NAMES = ['PATH', 'SHELL'] as const
type Answer = (path: string, signal: AbortSignal | null) => Response | Promise<Response>

/** What dl.localix.ai answers now, by the path under `/localixd`; set by each test. */
export const release: { answer: Answer } = { answer: () => new Response('', { status: 503 }) }

/** The person of the editor: `0` is root. */
export const person = { uid: 501 }

/** Sets the machine up; the call it returns puts everything back. */
export function machine(): { readonly dir: string; readonly restore: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'localix-installer-'))
  // npm writes down how it was run, beside itself.
  for (const [name, body] of [
    ['npx', 'exit 0'],
    ['npm', 'echo "$@" > "$(dirname "$0")/npm-ran"'],
  ] as const) {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  const env = NAMES.map((name) => [name, process.env[name]] as const)
  const { getuid } = process
  const real = globalThis.fetch
  process.env['PATH'] = `${dir}:${process.env['PATH'] ?? ''}`
  // A shell that answers nothing: the PATH stays the test's, and is not kept for the run.
  process.env['SHELL'] = join(dir, 'no-shell')
  process.getuid = () => person.uid
  globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) =>
    release.answer(
      new URL(url instanceof Request ? url.url : url).pathname.replace('/localixd', ''),
      options?.signal ?? null,
    )) as typeof fetch
  return {
    dir,
    restore: () => {
      for (const [name, value] of env)
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      if (getuid !== undefined) process.getuid = getuid
      globalThis.fetch = real
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
