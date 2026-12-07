/**
 * The rows of the native pickers, pure, from the host's copy of the view state: one option's
 * values (a select's grouped under its groups' names, and a harness's own providers under theirs,
 * the current one marked; a boolean's On and
 * Off), the session's other options with their current values, the harnesses (ready first; the
 * others with their state, not pickable) and the workspace folders.
 */
import type { HarnessView, OptionView } from '@localix-code/contracts'

export interface PickRow {
  readonly label: string
  readonly description: string
  /** A section header, not pickable. */
  readonly separator: boolean
  /** What picking the row sets; null for a header or a row that cannot be picked. */
  readonly value: string | boolean | null
  readonly current: boolean
  /** The harness a row stands for (or whose group it starts), for its icon. */
  readonly harness?: string
}

const header = (label: string): PickRow => ({
  label,
  description: '',
  separator: true,
  value: null,
  current: false,
})

type Select = Extract<OptionView, { readonly kind: 'select' }>
type Toggle = Extract<OptionView, { readonly kind: 'boolean' }>

type ByKind<R> = {
  readonly [K in OptionView['kind']]: (option: Extract<OptionView, { readonly kind: K }>) => R
}

function byKind<R>(table: ByKind<R>, option: OptionView): R {
  const handle = table[option.kind] as (option: OptionView) => R
  return handle(option)
}

type Value = Select['choices']['groups'][number]['values'][number]

/**
 * A group's rows: a harness that groups its own models by provider gets a header per provider
 * (`Localix CLI · OpenAI`) and each row its model's own name.
 */
function groupRows(option: Select, group: Select['choices']['groups'][number], named: boolean) {
  const rows: PickRow[] = []
  let provider: string | null = null
  if (named && group.name !== null && (group.values[0]?.provider ?? null) === null)
    rows.push(header(group.name))
  group.values.forEach((entry: Value, index) => {
    const said = entry.provider
    if (said !== null && said.name !== provider) {
      provider = said.name
      rows.push(header(group.name === null ? said.name : `${group.name} · ${said.name}`))
    }
    const current = entry.value === option.value
    const parts = [current ? 'current' : null, entry.description].filter(
      (part): part is string => part !== null && part.length > 0,
    )
    rows.push({
      label: said?.model ?? entry.name,
      description: parts.join(' · '),
      separator: false,
      value: entry.value,
      current,
      // A group is a harness's models: its first row carries the harness's icon.
      ...(index === 0 && group.id !== null ? { harness: group.id } : {}),
    })
  })
  return rows
}

function selectRows(option: Select): PickRow[] {
  const named = option.choices.groups.filter((group) => group.name !== null).length > 1
  return option.choices.groups.flatMap((group) => groupRows(option, group, named))
}

function toggleRows(option: Toggle): PickRow[] {
  return [true, false].map((value) => ({
    label: value ? 'On' : 'Off',
    description: value === option.value ? 'current' : '',
    separator: false,
    value,
    current: value === option.value,
  }))
}

/** The values one option can take. */
export function optionRows(option: OptionView): readonly PickRow[] {
  return byKind<PickRow[]>({ select: selectRows, boolean: toggleRows }, option)
}

/** The name of an option's current value: a select's value name, On or Off. */
export function currentName(option: OptionView): string {
  return byKind<string>(
    {
      select: (select) =>
        select.choices.groups
          .flatMap((group) => group.values)
          .find((entry) => entry.value === select.value)?.name ?? select.value,
      boolean: (toggle) => (toggle.value ? 'On' : 'Off'),
    },
    option,
  )
}

/** The placeholder of an option's pick: "Model for Fix login", "Model for the new chat". */
export function optionPlaceholder(option: OptionView, subject: string): string {
  return `${option.name} for ${subject}`
}

/** The categories the composer already shows as their own controls. */
const OWN_CONTROLS: ReadonlySet<string> = new Set(['mode', 'model'])

/** The session's other options, as "Effort: High" rows whose value is the option's id. */
export function otherOptionRows(options: readonly OptionView[]): readonly PickRow[] {
  return options
    .filter((option) => option.category === null || !OWN_CONTROLS.has(option.category))
    .map((option) => ({
      label: `${option.name}: ${currentName(option)}`,
      description: '',
      separator: false,
      value: option.id,
      current: false,
    }))
}

const READY: ReadonlySet<string> = new Set(['ready'])

/** The harnesses, ready first; one that is not ready shows its state and cannot be picked. */
export function harnessRows(harnesses: readonly HarnessView[]): readonly PickRow[] {
  const ready = harnesses.filter((harness) => READY.has(harness.state))
  const others = harnesses.filter((harness) => !READY.has(harness.state))
  return [
    ...ready.map((harness) => ({
      harness: harness.id,
      label: harness.name,
      description: '',
      separator: false,
      value: harness.id,
      current: false,
    })),
    ...others.map((harness) => ({
      harness: harness.id,
      label: harness.name,
      description: harness.state,
      separator: false,
      value: null,
      current: false,
    })),
  ]
}

export function folderRows(
  folders: readonly { readonly name: string; readonly path: string }[],
): readonly PickRow[] {
  return folders.map((folder) => ({
    label: folder.name,
    description: folder.path,
    separator: false,
    value: folder.path,
    current: false,
  }))
}
