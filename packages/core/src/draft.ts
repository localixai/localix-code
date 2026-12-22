/**
 * The new chat's options before it exists: what a session would start with (`session/options`,
 * which makes none) for the workspace's first folder and the harness chosen, asked when the
 * daemon is ready, when the first folder changes, each time a new chat is shown, and when the person picks a model of another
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
import { noteMode, noteModel } from './prefs.ts'
import { nextSeq } from './reads.ts'
import { holdFolders } from './projects.ts'
import { askEverySignIn, askSignIn } from './sign-in.ts'
import { without } from './state.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import { list, obj } from './wire.ts'

const MODEL = 'model'
const MODE = 'mode'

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
 * takes the list, and when the harnesses that run are others, or the daemon says which changed
 * (`changed`: one offers other models now), the new chat's options are asked again. Before the first agent there are none to ask for, and the draft would keep that refusal.
 */
export function harnessesChanged(
  tx: Tx,
  harnesses: readonly HarnessView[],
  changed: readonly unknown[] = [],
): void {
  const before = running(tx.state.view.connection.harnesses)
  emit(tx, { op: 'connection', connection: { ...tx.state.view.connection, harnesses } })
  askEverySignIn(tx)
  if (changed.length > 0 || running(harnesses) !== before) fetchDraft(tx)
}

/**
 * A page shows a new chat in `cwd`: its options are asked each time, not only for another folder.
 * What was read at the connection may be hours old, and an agent's models change meanwhile. What
 * is known stays drawn until the answer comes.
 */
export function onDraftFolder(tx: Tx, intent: Extract<CoreIntent, { type: 'draft.folder' }>): void {
  tx.state = { ...tx.state, draft: { ...tx.state.draft, cwd: intent.cwd } }
  fetchDraft(tx)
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

const modeOf = (options: readonly OptionView[]) =>
  options.find((option) => option.category === MODE)

/** Whether the person explicitly picked a valid value for `option` in this visit. */
function hasExplicit(tx: Tx, option: OptionView): boolean {
  if (!Object.hasOwn(tx.state.draft.chosen, option.id)) return false
  const value = tx.state.draft.chosen[option.id]
  return value !== undefined && withValue(option, value) !== null
}

/** Applies the remembered mode for `harness` unless overridden in this visit. */
function applyRecentMode(
  tx: Tx,
  options: readonly OptionView[],
  harness: HarnessId | null,
): readonly OptionView[] {
  const mode = modeOf(options)
  if (!mode || hasExplicit(tx, mode)) return options
  const remembered = tx.state.view.settings.recentModes[harness ?? 'default']
  const next = remembered ? withValue(mode, remembered) : null
  if (!next || next.value === mode.value) return options
  return options.map((option) => (option.id === mode.id ? next : option))
}

/** Sets the draft's model option and, if it belongs to another harness, fetches that harness's options. */
function applyDraftModel(tx: Tx, option: OptionView, value: string): void {
  const next = withValue(option, value)
  if (!next) return
  const options = tx.state.view.draft.options
  const harness = groupOf(option, value)
  const switched = harness !== null && harness !== tx.state.view.draft.harness
  const mode = switched ? modeOf(options) : undefined
  const baseChosen = mode ? without(tx.state.draft.chosen, mode.id) : tx.state.draft.chosen
  const chosen = { ...baseChosen, [option.id]: value }
  tx.state = { ...tx.state, draft: { ...tx.state.draft, chosen } }
  setDraft(tx, { options: options.map((entry) => (entry.id === option.id ? next : entry)) })
  if (!switched) return
  setDraft(tx, { harness })
  askSignIn(tx, harness)
  fetchDraft(tx)
}

/**
 * Keeps the new chat draft aligned when the user picks a model in a live session or starts a chat
 * on another agent's model, so clicking New Session opens with their last-picked agent and model.
 */
export function syncDraftModel(tx: Tx, value: string): void {
  const model = modelOf(tx.state.view.draft.options)
  if (!model || model.value === value) return
  applyDraftModel(tx, model, value)
}

/**
 * Applies remembered model and mode prefs when the draft has already loaded without an explicit
 * local choice (for example when prefs arrive after the initial `session/options`).
 */
export function syncDraftFromRecent(tx: Tx): void {
  const before = tx.state.view.draft.harness
  const recent = tx.state.view.settings.recentModels[0]
  const model = modelOf(tx.state.view.draft.options)
  if (
    recent &&
    model &&
    !Object.hasOwn(tx.state.draft.chosen, model.id) &&
    model.value !== recent
  ) {
    applyDraftModel(tx, model, recent)
  }
  const draft = tx.state.view.draft
  if (draft.harness !== before) return
  const options = applyRecentMode(tx, draft.options, draft.harness)
  if (options !== draft.options) setDraft(tx, { options })
}

/** Applies `recentModels[0]` to a cold draft response; returns true when it settled or refetched. */
function applyRecentOnDraft(
  tx: Tx,
  options: readonly OptionView[],
  harness: HarnessId | null,
  commands: ReturnType<typeof commandsOf>,
): boolean {
  const model = modelOf(options)
  const recent = tx.state.view.settings.recentModels[0]
  if (
    !model ||
    tx.state.view.draft.harness !== null ||
    Object.hasOwn(tx.state.draft.chosen, model.id)
  )
    return false
  const nextModel = recent ? withValue(model, recent) : null
  if (!recent || !nextModel) return false
  const recentHarness = groupOf(model, recent)
  tx.state = {
    ...tx.state,
    draft: { ...tx.state.draft, chosen: { ...tx.state.draft.chosen, [model.id]: recent } },
  }
  const withModel = options.map((option) => (option.id === model.id ? nextModel : option))
  const target = recentHarness ?? harness ?? tx.state.view.draft.harness
  const switched = recentHarness !== null && recentHarness !== harness
  const nextOptions = switched ? withModel : applyRecentMode(tx, withModel, target)
  setDraft(tx, { harness: target, options: nextOptions, commands, loading: false })
  askSignIn(tx, target)
  if (switched) fetchDraft(tx)
  return true
}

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
  if (applyRecentOnDraft(tx, options, harness, commands)) return
  const target = harness ?? tx.state.view.draft.harness
  setDraft(tx, {
    harness: target,
    options: applyRecentMode(tx, options, target),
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
  if (option.category === MODEL && typeof intent.value === 'string') {
    noteModel(tx, intent.value)
    applyDraftModel(tx, option, intent.value)
    return
  }
  if (option.category === MODE && typeof intent.value === 'string') {
    noteMode(tx, tx.state.view.draft.harness ?? 'default', intent.value)
  }
  const chosen = { ...tx.state.draft.chosen, [option.id]: intent.value }
  tx.state = { ...tx.state, draft: { ...tx.state.draft, chosen } }
  setDraft(tx, { options: options.map((entry) => (entry.id === option.id ? next : entry)) })
}

/** The draft's values as `session/new`'s initial ones, so the chat starts as chosen. */
export function initialOptions(tx: Tx): InitialSessionConfigOption[] {
  return tx.state.view.draft.options.flatMap((option) => {
    const typed = typedOf(option, option.value)
    return typed ? [{ configId: option.id, ...typed }] : []
  })
}
