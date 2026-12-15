/**
 * The new chat's options before it exists: what a session would start with (`session/options`,
 * which makes none) for the workspace's first folder and the harness chosen, asked when the
 * daemon is ready, when the first folder changes, and when the person picks a model of another
 * harness. The person's choices are kept and laid over every answer that still offers them, and
 * the chat starts with them (`configOptions` in `session/new`). Only the last answer counts.
 */
import type {
  HarnessPick,
  InitialSessionConfigOption,
  SessionOptionsRequest,
} from '@localix-ai/localixd-sdk'
import type {
  CoreIntent,
  DraftView,
  HarnessId,
  HarnessView,
  OptionView,
  WorkspaceView,
} from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { describe } from './errors.ts'
import { commandsOf, optionsOf, typedOf, withValue } from './options.ts'
import { noteModel } from './prefs.ts'
import { nextSeq } from './reads.ts'
import { holdFolders } from './projects.ts'
import { askEverySignIn, askSignIn } from './sign-in.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { list, obj } from './wire.ts'

const MODEL = 'model'

function setDraft(tx: Tx, change: Partial<DraftView>): void {
  emit(tx, { op: 'draft', draft: { ...tx.state.view.draft, ...change } })
}

/** Ask what a new chat would start with, when the daemon is ready and a folder is open. */
export function fetchDraft(tx: Tx): void {
  const cwd = draftFolder(tx)
  if (!tx.state.conn.greeted || cwd === undefined) return
  const fetch = nextSeq(tx)
  tx.state = { ...tx.state, draft: { ...tx.state.draft, fetch } }
  const harness = tx.state.view.draft.harness
  const params: SessionOptionsRequest = {
    cwd,
    ...(harness ? { _meta: { 'ai.localix/harness': { id: harness } satisfies HarnessPick } } : {}),
  }
  setDraft(tx, { loading: true })
  call(tx, 'session/options', params, { kind: 'draft', fetch })
}

/** Where the new chat's options are asked: the folder a page drafts in, else the first. */
function draftFolder(tx: Tx): string | undefined {
  const folders = tx.state.view.workspace.folders
  const picked = tx.state.draft.cwd
  return folders.find((folder) => folder.path === picked)?.path ?? folders[0]?.path
}

export function onWorkspace(tx: Tx, workspace: WorkspaceView): void {
  const before = draftFolder(tx)
  emit(tx, { op: 'workspace', workspace })
  holdFolders(tx)
  if (draftFolder(tx) !== before) fetchDraft(tx)
}

/** The daemon's states in which a harness starts. */
const RUNS: readonly string[] = ['ready', 'outdated']

const running = (harnesses: readonly HarnessView[]): string =>
  harnesses
    .filter((harness) => RUNS.includes(harness.state))
    .map((harness) => harness.id)
    .toSorted()
    .join('\n')

/**
 * The daemon's harnesses changed (one added from the agents panel, one found or gone): the view
 * takes the list, and when the harnesses that run are others, the new chat's options are asked
 * again. Before the first agent there are none to ask for, and the draft would keep that refusal.
 */
export function harnessesChanged(tx: Tx, harnesses: readonly HarnessView[]): void {
  const before = running(tx.state.view.connection.harnesses)
  emit(tx, { op: 'connection', connection: { ...tx.state.view.connection, harnesses } })
  askEverySignIn(tx)
  if (running(harnesses) !== before) fetchDraft(tx)
}

/** A page drafts in `cwd`: the options are asked again when that is another folder. */
export function onDraftFolder(tx: Tx, intent: Extract<CoreIntent, { type: 'draft.folder' }>): void {
  const before = draftFolder(tx)
  tx.state = { ...tx.state, draft: { ...tx.state.draft, cwd: intent.cwd } }
  if (draftFolder(tx) !== before) fetchDraft(tx)
}

/** The harness a model select's value belongs to: the id of the group that offers it. */
function groupOf(option: OptionView | undefined, value: string | boolean): HarnessId | null {
  if (!option || !('choices' in option)) return null
  const group = option.choices.groups.find((entry) =>
    entry.values.some((choice) => choice.value === value),
  )
  return group?.id ? harnessId(group.id) : null
}

const modelOf = (options: readonly OptionView[]) =>
  options.find((option) => option.category === MODEL)

export function onDraftOptions(tx: Tx, fetch: number, result: unknown): void {
  if (fetch !== tx.state.draft.fetch) return
  const answer = obj(result)
  const chosen = tx.state.draft.chosen
  const options = optionsOf(list(answer, 'configOptions')).map((option) => {
    const value = Object.hasOwn(chosen, option.id) ? chosen[option.id] : undefined
    return value === undefined ? option : (withValue(option, value) ?? option)
  })
  const model = modelOf(options)
  // `session/options` answers carry no `ai.localix/harness`: the model's group says it.
  const harness = groupOf(model, model?.value ?? '')
  const commands = commandsOf(list(answer, 'availableCommands'))
  setDraft(tx, {
    harness: harness ?? tx.state.view.draft.harness,
    options,
    commands,
    loading: false,
  })
  askSignIn(tx, tx.state.view.draft.harness)
}

export function onDraftFailed(tx: Tx, fetch: number, error: CallError): void {
  if (fetch !== tx.state.draft.fetch) return
  log(tx, 'warn', `the new chat's options could not be read: ${describe(error)}`)
  setDraft(tx, { options: [], commands: [], loading: false })
}

/** The person chose a value: kept, and a model of another harness asks for that harness. */
export function onDraftOption(tx: Tx, intent: Extract<CoreIntent, { type: 'draft.option' }>): void {
  const options = tx.state.view.draft.options
  const option = options.find((entry) => entry.id === intent.option)
  const next = option ? withValue(option, intent.value) : null
  if (!option || !next) return log(tx, 'warn', `the new chat has no '${intent.option}' to set so`)
  const chosen = { ...tx.state.draft.chosen, [option.id]: intent.value }
  tx.state = { ...tx.state, draft: { ...tx.state.draft, chosen } }
  setDraft(tx, { options: options.map((entry) => (entry.id === option.id ? next : entry)) })
  if (option.category === MODEL && typeof intent.value === 'string') noteModel(tx, intent.value)
  const harness = option.category === MODEL ? groupOf(option, intent.value) : null
  if (harness === null || harness === tx.state.view.draft.harness) return
  setDraft(tx, { harness })
  askSignIn(tx, harness)
  fetchDraft(tx)
}

/** The draft's values as `session/new`'s initial ones, so the chat starts as chosen. */
export function initialOptions(tx: Tx): InitialSessionConfigOption[] {
  return tx.state.view.draft.options.flatMap((option) => {
    const typed = typedOf(option, option.value)
    return typed ? [{ configId: option.id, ...typed }] : []
  })
}
