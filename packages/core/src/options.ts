/**
 * A session's config options (model, mode, reasoning…) and commands, from ACP's shapes to the
 * view model's, and an option set by the person (`session/set_config_option`, typed `id` or
 * `boolean` as the option is). Each option type and command type has its entry in a registry.
 */
import type {
  KnownAvailableCommand,
  KnownSessionConfigOption,
  SetSessionConfigOptionRequest,
} from '@localix-ai/localixd-sdk'
import { isKnownAvailableCommand, isKnownSessionConfigOption } from '@localix-ai/localixd-sdk'
import type {
  Choices,
  CommandView,
  CoreIntent,
  OptionView,
  SessionId,
} from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { refused } from './errors.ts'
import type { Tx } from './tx.ts'
import { call, emit, log, meta, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { noteMode, noteModel } from './prefs.ts'
import { bool, child, knownTag, list, metaOf, obj, str } from './wire.ts'

function valuesOf(entries: readonly Obj[]): Choices['groups'][number]['values'] {
  return entries.flatMap((entry) => {
    const value = str(entry, 'value')
    if (value === null) return []
    const said = metaOf('SessionConfigSelectOption', entry, 'ai.localix/provider')
    const provider = said ? { name: said.name, model: said.model } : null
    return [
      {
        value,
        name: str(entry, 'name') ?? value,
        description: str(entry, 'description'),
        provider,
      },
    ]
  })
}

function choicesOf(option: Obj): Choices {
  const entries = list(option, 'options')
  if (!entries.some((entry) => 'groupId' in entry)) {
    return { groups: [{ id: null, name: null, values: valuesOf(entries) }] }
  }
  return {
    groups: entries.map((group) => ({
      id: str(group, 'groupId'),
      name: str(group, 'name'),
      values: valuesOf(list(group, 'options')),
    })),
  }
}

const OPTIONS: {
  readonly [K in KnownSessionConfigOption['type']]: (option: Obj, id: string) => OptionView | null
} = {
  select: (option, id) => {
    const value = str(option, 'currentValue')
    if (value === null) return null
    const name = str(option, 'name') ?? id
    const category = str(option, 'category')
    return { kind: 'select', id, name, category, value, choices: choicesOf(option) }
  },
  boolean: (option, id) => {
    const value = bool(option, 'currentValue')
    if (value === null) return null
    return {
      kind: 'boolean',
      id,
      name: str(option, 'name') ?? id,
      category: str(option, 'category'),
      value,
    }
  },
}

export function optionsOf(entries: readonly Obj[]): OptionView[] {
  return entries.flatMap((option) => {
    const type = knownTag(option, isKnownSessionConfigOption, (known) => known.type)
    const id = str(option, 'configId')
    return type && id !== null ? (OPTIONS[type](option, id) ?? []) : []
  })
}

const COMMANDS: {
  readonly [K in KnownAvailableCommand['type']]: (command: Obj) => Partial<CommandView>
} = {
  command: (command) => ({ hint: str(child(command, 'input'), 'hint'), skill: false }),
  skill: () => ({ hint: null, skill: true }),
}

export function commandsOf(entries: readonly Obj[]): CommandView[] {
  return entries.flatMap((command) => {
    const name = str(command, 'name')
    if (name === null) return []
    const type = knownTag(command, isKnownAvailableCommand, (known) => known.type)
    const extra = type ? COMMANDS[type](command) : undefined
    return [
      {
        name,
        description: str(command, 'description') ?? '',
        hint: extra?.hint ?? null,
        skill: extra?.skill ?? false,
      },
    ]
  })
}

type SetParams = SetSessionConfigOptionRequest

const SETTERS: {
  readonly [K in OptionView['kind']]: (
    option: Extract<OptionView, { kind: K }>,
    value: string | boolean,
  ) => Pick<SetParams, 'type' | 'value'> | null
} = {
  select: (_option, value) => (typeof value === 'string' ? { type: 'id', value } : null),
  boolean: (_option, value) => (typeof value === 'boolean' ? { type: 'boolean', value } : null),
}

/** The value as ACP sets it (`id` or `boolean`, as the option is); null for a wrong type. */
export function typedOf(
  option: OptionView,
  value: string | boolean,
): Pick<SetParams, 'type' | 'value'> | null {
  const setter = SETTERS[option.kind] as (
    option: OptionView,
    value: string | boolean,
  ) => ReturnType<(typeof SETTERS)['select']>
  return setter(option, value)
}

const OFFERS: {
  readonly [K in OptionView['kind']]: (
    option: Extract<OptionView, { kind: K }>,
    value: string | boolean,
  ) => OptionView | null
} = {
  select: (option, value) =>
    typeof value === 'string' &&
    option.choices.groups.some((group) => group.values.some((entry) => entry.value === value))
      ? { ...option, value }
      : null,
  boolean: (option, value) => (typeof value === 'boolean' ? { ...option, value } : null),
}

/** The option with this value current, or null when it does not offer the value. */
export function withValue(option: OptionView, value: string | boolean): OptionView | null {
  const offer = OFFERS[option.kind] as (
    option: OptionView,
    value: string | boolean,
  ) => OptionView | null
  return offer(option, value)
}

/** `options` with `next` in the place of the one it is a change of. */
export function withOption(options: readonly OptionView[], next: OptionView): OptionView[] {
  return options.map((option) => (option.id === next.id ? next : option))
}

/** What the person chose for option `id` of the new chat; undefined when nothing. */
export function chosenOf(tx: Tx, id: string): string | boolean | undefined {
  const chosen = tx.state.draft.chosen
  return Object.hasOwn(chosen, id) ? chosen[id] : undefined
}

/** Keeps `value` as the person's choice for option `id` of the new chat. */
export function choose(tx: Tx, id: string, value: string | boolean): void {
  const chosen = { ...tx.state.draft.chosen, [id]: value }
  tx.state = { ...tx.state, draft: { ...tx.state.draft, chosen } }
}

/** Keeps the draft's mode aligned when the person picks a mode in a live session of the same harness. */
function syncDraftMode(tx: Tx, harness: string, optionId: string, value: string): void {
  const draft = tx.state.view.draft
  if ((draft.harness ?? 'default') !== harness) return
  const target = draft.options.find((entry) => entry.id === optionId || entry.category === 'mode')
  const next = target ? withValue(target, value) : null
  if (!target || !next) return
  choose(tx, target.id, value)
  if (target.value === value) return
  emit(tx, { op: 'draft', draft: { ...draft, options: withOption(draft.options, next) } })
}

export function onOptionIntent(tx: Tx, intent: Extract<CoreIntent, { type: 'option' }>): void {
  const session = tx.state.view.open[intent.session]
  const option = session?.options.find((entry) => entry.id === intent.option)
  if (!option) return log(tx, 'warn', `no option '${intent.option}' in ${intent.session}`)
  const typed = typedOf(option, intent.value)
  if (!typed) return log(tx, 'warn', `option '${option.id}' does not take that value`)
  const params = { sessionId: intent.session, configId: option.id, ...typed } as SetParams
  call(tx, 'session/set_config_option', params, { kind: 'option', session: intent.session })
  if (typeof intent.value !== 'string') return
  const value = intent.value
  if (option.category === 'model') noteModel(tx, value)
  if (option.category === 'mode') {
    const harness = session?.harness?.id ?? 'default'
    noteMode(tx, harness, value)
    syncDraftMode(tx, harness, option.id, value)
    setLive(tx, intent.session, () => ({ chosenMode: { option: option.id, value } }))
  }
}

export function onOptionResult(tx: Tx, id: SessionId, result: unknown): void {
  meta(tx, id, { options: optionsOf(list(obj(result), 'configOptions')) })
}

export function onOptionFailed(tx: Tx, id: SessionId, error: CallError): void {
  refused(tx, 'The option was not set', id, error)
}
