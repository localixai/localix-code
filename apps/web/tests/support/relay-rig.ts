/**
 * A real daemon behind the relay (the real one, in the rig's process) for one test (`localixd`'s `web-rig`, TERM-118): the run's
 * copies (`rig-setup.ts`), started per test with the test page's origin let in, driven by one JSON command a line,
 * and stopped at the test's end with every process it started. The token it gives is a test
 * issuer's, never a person's.
 */
import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'

/** The run's copies of the daemon and the rig (`rig-setup.ts`). */
function binaries(): string {
  const bin = process.env['LOCALIX_RIG_BIN']
  if (!bin) throw new Error('no LOCALIX_RIG_BIN: run the rig tests by `bun run test:relay`')
  return bin
}

interface Ready {
  readonly relay: string
  readonly account: string
  readonly machine: string
  readonly token: string
  /** The machine's own port for a page's stream, with no relay between. */
  readonly local: string
}

export interface RelayRig {
  readonly ready: Ready
  /** One command and its answer: `{requests: {}}`, `{approve: code}`, `{log: {}}`, … */
  readonly ask: (command: Record<string, unknown>) => Promise<Record<string, unknown>>
  /** Something of the test's that ends with the rig, before it: a browser left open would go on
   *  dialling a relay that is gone, in the way of every test after this one. */
  readonly endsWith: (end: () => Promise<void>) => void
  readonly stop: () => Promise<void>
}

export async function startRig(origin: string): Promise<RelayRig> {
  const bin = binaries()
  const child: ChildProcessWithoutNullStreams = spawn(
    resolve(bin, 'web-rig'),
    ['--daemon', resolve(bin, 'localixd'), '--origin', origin],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  )
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const read = async (): Promise<Record<string, unknown>> => {
    const line = await lines.next()
    if (line.done) throw new Error('the rig ended')
    const said = JSON.parse(line.value) as Record<string, unknown>
    if ('failed' in said) throw new Error(`the rig failed: ${String(said['failed'])}`)
    return said
  }
  const first = await read()
  const ready = first['ready'] as Ready
  const ends: (() => Promise<void>)[] = []
  return {
    ready,
    ask: async (command) => {
      child.stdin.write(`${JSON.stringify(command)}\n`)
      return read()
    },
    endsWith: (end) => void ends.push(end),
    stop: async () => {
      await Promise.all(ends.map((end) => end()))
      const ended = new Promise((done) => child.once('exit', done))
      child.stdin.end()
      await ended
    },
  }
}
