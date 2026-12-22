/**
 * This VS Code window as the `window` tool's host: its state is the workspace the chips over the
 * composer say (folders, Git, problems), its tabs the files open in editors and the terminals,
 * and its actions the ones VS Code can do for an agent (`window-acts.ts`). A page, a board or a
 * work session this window does not have is not offered, so the agent never sees it.
 */
import type { WorkspaceView } from '@localix-code/contracts'
import type { WindowTool } from '@localix-code/runtime'
import { windowTool, workspaceEntries } from '@localix-code/runtime'

import type { TerminalCapture } from '../context/terminal-capture.ts'
import { WindowActs } from './window-acts.ts'
import { WindowTabs } from './window-tabs.ts'

const DESCRIPTION =
  'The VS Code window the person watches, which this chat is in: files opened in its editors ' +
  '(at a line, read as text) and real terminals (a dev server, a test run, a REPL). Start with ' +
  '`{"action": "list"}`: the window as it stands (the workspace, its Git branch and uncommitted ' +
  'files, the problems the editor knows), then what is open: the file the person looks at with ' +
  'the lines they selected, what each terminal runs. Later give its version back as `since` to ' +
  'read only what changed. `open` a file by `path` or a terminal with its `command`, ' +
  '`interact` to type into a terminal (`input`, `wait_for`), `screenshot` to read a tab, `close`. ' +
  'A call that runs a command answers with its output and exit code as soon as it ends, or shows ' +
  '`wait_for`, or `yield_ms` passed (1.5 s unless you say): give a test run its 30000.'

export function vscodeWindow(parts: {
  readonly workspace: () => WorkspaceView
  readonly terminals: TerminalCapture
}): WindowTool {
  const tabs = new WindowTabs(parts.terminals)
  return windowTool({
    kinds: ['terminal', 'file'],
    description: DESCRIPTION,
    state: () => workspaceEntries(parts.workspace()),
    tabs: () => tabs.list(),
    acts: new WindowActs(tabs, parts.terminals).acts(),
  })
}
