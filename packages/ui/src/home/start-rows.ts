/**
 * Which rows the new chat's start page shows, in their order, and what each does: ask about the
 * focused file (its ref into the composer), fix the workspace's problems and review its changes
 * (the host fills the composer for those), add context (`@`), commands (`/`), the history, and the chat in
 * an editor tab; on a machine where no agent runs, last, Add a Coding Agent…, which opens Settings'
 * Agents (the start page stays this quiet list; no settings panel stands in a chat). A row shows
 * only when it applies and the host does what it asks for. Pure.
 */
import type {
  ContextRef,
  DraftPart,
  HarnessView,
  HostAbility,
  WorkspaceView,
} from '@localix-code/contracts'

const START_ACTIONS = [
  'insert',
  'fix',
  'review',
  'mention',
  'command',
  'history',
  'editor',
  'agents',
] as const
type StartAction = (typeof START_ACTIONS)[number]

export interface StartRow {
  readonly id: string
  readonly glyph: string
  readonly label: string
  readonly action: StartAction
  /** What `insert` puts into the composer. */
  readonly parts: readonly DraftPart[]
  /** The command whose keybinding the row shows (`keycaps.ts`), or null. */
  readonly binding: string | null
  /** Keycaps of its own (`@`, `/`) when it has no binding. */
  readonly keys: readonly string[]
}

export interface StartFacts {
  /** The focused editor's ref, and its label for the row. */
  readonly editor: ContextRef | null
  readonly label: string | null
  readonly workspace: WorkspaceView
  /** The page is an editor tab already: no row opens one. */
  readonly inEditor: boolean
  /** The optional intents the host answers: a row that posts another is not shown. */
  readonly can: readonly HostAbility[]
  /** An agent runs on the machine, so a first prompt has one to start (`canStartChat`). */
  readonly agent: boolean
}

/** The daemon's states in which a harness starts: `ready`, and `outdated`, which still runs. */
const RUNS: readonly HarnessView['state'][] = ['ready', 'outdated']

/** Whether a first prompt has an agent to start. */
export const canStartChat = (harnesses: readonly HarnessView[]): boolean =>
  harnesses.some((harness) => RUNS.includes(harness.state))

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** `Fix 3 errors and 2 warnings`, or only the kind there is. */
export function problemsLabel(errors: number, warnings: number): string {
  const kinds = [
    errors > 0 ? plural(errors, 'error') : '',
    warnings > 0 ? plural(warnings, 'warning') : '',
  ]
  return `Fix ${kinds.filter(Boolean).join(' and ')}`
}

const row = (
  fields: Partial<StartRow> & Pick<StartRow, 'id' | 'glyph' | 'label' | 'action'>,
): StartRow => ({
  parts: [],
  binding: null,
  keys: [],
  ...fields,
})

export function startRows(facts: StartFacts): readonly StartRow[] {
  const { editor, label, workspace, can } = facts
  const { errors, warnings } = workspace.problems
  const rows: StartRow[] = []
  if (editor && label) {
    rows.push(
      row({
        id: 'ask',
        glyph: 'comment-discussion',
        label: `Ask about ${label}`,
        action: 'insert',
        parts: [{ kind: 'ref', ref: editor }],
        binding: 'localix.addSelection',
      }),
    )
  }
  if (errors + warnings > 0 && can.includes('problems.fix')) {
    rows.push(
      row({ id: 'fix', glyph: 'warning', label: problemsLabel(errors, warnings), action: 'fix' }),
    )
  }
  if (workspace.changes > 0 && can.includes('changes.review')) {
    rows.push(
      row({
        id: 'review',
        glyph: 'git-compare',
        label: `Review ${plural(workspace.changes, 'change')}`,
        action: 'review',
      }),
    )
  }
  rows.push(
    row({ id: 'context', glyph: 'mention', label: 'Add context…', action: 'mention', keys: ['@'] }),
    row({ id: 'commands', glyph: 'terminal', label: 'Commands', action: 'command', keys: ['/'] }),
    row({ id: 'history', glyph: 'history', label: 'Session history', action: 'history' }),
  )
  if (!facts.inEditor && can.includes('chat.pop')) {
    rows.push(
      row({ id: 'editor', glyph: 'link-external', label: 'Open chat in editor', action: 'editor' }),
    )
  }
  if (!facts.agent) {
    rows.push(row({ id: 'agent', glyph: 'add', label: 'Add a Coding Agent…', action: 'agents' }))
  }
  return rows
}
