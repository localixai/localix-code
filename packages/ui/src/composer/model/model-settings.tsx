/**
 * The model's settings at the top of its picker, the harness's options other than the mode and
 * the model, each in one row of fixed height so the area never grows: the effort first, then the
 * rest as the harness gave them. A select (the effort among them) is its name, its value and a
 * chevron that opens its values in the picker's lower area (`option-page.tsx`); a boolean is its
 * name and a switch. Each change is posted at once (`option`); the picker stays.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'

import { useHost } from '../../host.tsx'
import { Codicon } from '../../icons/icon.tsx'
import { effortOption, valueName } from './model-catalog.ts'

type Select = Extract<OptionView, { kind: 'select' }>

export const valuesOf = (option: Select) => option.choices.groups.flatMap((group) => group.values)

interface SetProps {
  readonly set: (value: string | boolean) => void
}

function SwitchRow({ option, set }: SetProps & { readonly option: OptionView }) {
  const on = option.value === true
  return (
    <button
      type="button"
      role="switch"
      tabIndex={-1}
      aria-checked={on}
      className="lx-setting"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => set(!on)}
    >
      <span className="lx-setting-name">{option.name}</span>
      <span className="lx-switch" data-on={on ? '' : undefined} aria-hidden="true">
        <span className="lx-switch-knob" />
      </span>
    </button>
  )
}

function SelectRow({ option, open }: { readonly option: Select; readonly open: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className="lx-setting"
      aria-haspopup="listbox"
      onMouseDown={(event) => event.preventDefault()}
      onClick={open}
    >
      <span className="lx-setting-name">{option.name}</span>
      <span className="lx-setting-value">{valueName(option) ?? ''}</span>
      <Codicon name="chevron-right" size={14} className="lx-setting-chevron" />
    </button>
  )
}

export interface ModelSettingsProps {
  readonly session: SessionId
  readonly settings: readonly OptionView[]
  /** Shows a select's values in the picker's lower area. */
  readonly open: (option: string) => void
}

/** The settings in their order: the effort first, then the rest as the harness gave them. */
export function ModelSettings({ session, settings, open }: ModelSettingsProps) {
  const host = useHost()
  if (settings.length === 0) return null
  const effort = effortOption(settings)
  const rest = settings.filter((option) => option !== effort)
  const setter = (option: OptionView) => (value: string | boolean) =>
    host.post({ type: 'option', session, option: option.id, value })
  return (
    <div className="lx-model-settings">
      {effort && 'choices' in effort ? (
        <SelectRow option={effort} open={() => open(effort.id)} />
      ) : null}
      {rest.map((option) =>
        'choices' in option ? (
          <SelectRow key={option.id} option={option} open={() => open(option.id)} />
        ) : (
          <SwitchRow key={option.id} option={option} set={setter(option)} />
        ),
      )}
    </div>
  )
}
