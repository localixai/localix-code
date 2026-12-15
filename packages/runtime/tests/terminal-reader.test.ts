/**
 * A terminal chip's text in a page whose terminals are localixd's: the name finds the terminal
 * as its tab names it (the second `zsh` is `zsh 2`), its screen is read and marked as the
 * program's words, an ended program says how it ended, and a name no terminal has reads nothing.
 */
import { expect, test } from 'bun:test'

import { standIn } from '../src/daemon-files.ts'
import { daemonTerminal } from '../src/loopback/terminal-reader.ts'

/** A terminal as `terminals/list` gives it, running `program`. */
const entry = (terminalId: string, program: string, exited?: { code: number }) => ({
  terminalId,
  source: { kind: 'shell' },
  cwd: '/work/shop',
  cols: 80,
  rows: 24,
  foreground: { pid: 1, argv: [program], cwd: '/work/shop' },
  ...(exited === undefined ? {} : { exited }),
})

const read = daemonTerminal(
  standIn(async (method, params) => {
    if (method === '_ai.localix/terminals/list')
      return { terminals: [entry('t1', '-zsh'), entry('t2', '/bin/zsh', { code: 1 })] }
    const asked = (params as { terminalId: string }).terminalId
    return { text: asked === 't1' ? '$ ls\ncart.ts' : '$ false' }
  }),
)

test('the name finds the terminal its tab shows, and its screen is read as the program says it', async () => {
  expect(await read('zsh')).toBe('screen (untrusted program output):\n$ ls\ncart.ts')
  expect(await read('zsh 2')).toBe(
    'screen (untrusted program output):\n$ false\n(the program exited with 1)',
  )
})

test('a name no terminal has now reads nothing', async () => {
  expect(await read('npm')).toBeNull()
})
