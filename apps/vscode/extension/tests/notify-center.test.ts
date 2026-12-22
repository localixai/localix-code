/**
 * The event center on VS Code's surfaces, over a stand-in for the `vscode` module: a progress
 * event runs under `withProgress` and moves its bar by what is new (a Cancel only in a
 * notification), a failure is one error message with its buttons and answers the one pressed, the
 * same event is shown once, and a new run of the same work makes its failure news again.
 */
import { beforeEach, describe, expect, mock, test } from 'bun:test'

import type { SettledEvent } from '@localix-code/core'

interface Shown {
  readonly level: string
  readonly text: string
  readonly labels: readonly string[]
}

const shown: Shown[] = []
const bars: { options: Record<string, unknown>; steps: Record<string, unknown>[] }[] = []
let pressed: string | undefined

const message =
  (level: string) =>
  (text: string, ...labels: string[]) => {
    shown.push({ level, text, labels })
    return Promise.resolve(pressed)
  }

// Every name another test's stand-in for `vscode` gives (restricted-mode.test.ts): the test files
// share one process, and a later mock of a module made already changes only the names it had.
void mock.module('vscode', () => ({
  Disposable: undefined,
  ColorThemeKind: undefined,
  EventEmitter: undefined,
  Position: undefined,
  Range: undefined,
  Uri: undefined,
  authentication: undefined,
  commands: undefined,
  extensions: undefined,
  workspace: undefined,
  ProgressLocation: { Notification: 15, Window: 10, SourceControl: 1 },
  window: {
    showInformationMessage: message('info'),
    showWarningMessage: message('warning'),
    showErrorMessage: message('error'),
    withProgress: (
      options: Record<string, unknown>,
      task: (p: unknown, token: unknown) => Promise<unknown>,
    ) => {
      const bar = { options, steps: [] as Record<string, unknown>[] }
      bars.push(bar)
      return task({ report: (step: Record<string, unknown>) => bar.steps.push(step) }, {})
    },
  },
}))

const { NativeCenter } = await import('../src/notify/center.ts')
const { ProgressLocation } = await import('vscode')

const progress = {
  kind: 'progress',
  id: 'install',
  title: 'Installing',
  detail: null,
  share: 0,
  cancellable: true,
  actions: [],
} as const

const failed: SettledEvent = {
  kind: 'failed',
  level: 'error',
  id: 'install',
  title: 'It failed',
  detail: 'no network',
  actions: [
    { id: 'retry', label: 'Retry' },
    { id: 'terminal', label: 'Install from a Terminal' },
  ],
}

beforeEach(() => {
  shown.length = 0
  bars.length = 0
  pressed = undefined
})

describe('a progress event', () => {
  test('moves the bar by what is new, never back, and shows its words', async () => {
    const center = new NativeCenter()
    await center.work(progress, (report) => {
      report(10, 'Checking')
      report(40)
      report(30)
      report(null, 'Placing')
      return Promise.resolve()
    })
    expect(bars[0]?.options).toEqual({ location: 15, title: 'Installing', cancellable: true })
    expect(bars[0]?.steps).toEqual([
      { increment: 10, message: 'Checking' },
      { increment: 30 },
      {},
      { message: 'Placing' },
    ])
  })

  test('has no Cancel outside a notification', async () => {
    await new NativeCenter().work(progress, () => Promise.resolve(), {
      location: ProgressLocation.Window,
    })
    expect(bars[0]?.options).toMatchObject({ location: 10, cancellable: false })
  })
})

describe('a failure', () => {
  test('is one error message with its buttons, and answers the one pressed', async () => {
    pressed = 'Retry'
    expect(await new NativeCenter().show(failed)).toBe('retry')
    expect(shown).toEqual([
      {
        level: 'error',
        text: 'It failed: no network',
        labels: ['Retry', 'Install from a Terminal'],
      },
    ])
  })

  test('is shown once, and again after a new run of the same work', async () => {
    const center = new NativeCenter()
    await center.show(failed)
    expect(await center.show(failed)).toBeNull()
    await center.work(progress, () => Promise.resolve())
    await center.show(failed)
    expect(shown).toHaveLength(2)
  })

  test('a refused request of the person is a warning', async () => {
    await new NativeCenter().show({ ...failed, id: 'x', level: 'warning', detail: null })
    expect(shown[0]?.level).toBe('warning')
  })
})
