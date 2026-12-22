/**
 * A stand-in for the `vscode` module, for the tests of what calls it. The test files share one
 * process, and a later mock of a module made already changes only the names it had: so every name
 * a stand-in gives is here (notify-center.test.ts and restricted-mode.test.ts give the same), and
 * a test fills those it needs.
 */
import { mock } from 'bun:test'

interface Parts {
  readonly Disposable?: object
  readonly window?: object
  readonly Uri?: object
  readonly commands?: object
  readonly workspace?: object
  readonly authentication?: object
  readonly extensions?: object
  readonly EventEmitter?: unknown
  readonly Position?: unknown
  readonly Range?: unknown
  readonly ColorThemeKind?: object
}

/** `vscode` for the modules imported after it, with `parts` of the test's own. */
export function standInVscode(parts: Parts): void {
  void mock.module('vscode', () => ({
    ColorThemeKind: undefined,
    Disposable: undefined,
    EventEmitter: undefined,
    ProgressLocation: { Notification: 15, Window: 10, SourceControl: 1 },
    Position: undefined,
    Range: undefined,
    Uri: undefined,
    authentication: undefined,
    commands: undefined,
    extensions: undefined,
    window: undefined,
    workspace: undefined,
    ...parts,
  }))
}
