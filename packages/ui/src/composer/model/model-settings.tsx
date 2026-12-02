/**
 * The model's settings at the top of its picker, the harness's options other than the mode and
 * the model, each in a row of fixed height so the area never grows: the effort as a caption and
 * one segmented control of equal segments (←→ move it), each boolean as a row with a switch, and
 * any other select as a row with its value and a chevron that opens its values in the picker's
 * lower area (`option-page.tsx`). Each change is posted at once (`option`); the picker stays.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'

import { useHost } from '../../host.tsx'
import { Codicon } from '../../icons/icon.tsx'
import { effortLabels, segmentWidth } from './effort-labels.ts'
import { effortOption, valueName } from './model-catalog.ts'

type Select = Extract<OptionView, { kind: 'select' }>

export const valuesOf = (option: Select) => option.choices.groups.flatMap((group) => group.values)

/** The settings area's horizontal padding on each side, in pixels (`model-picker.css`). */
const INSET = 12

interface SetProps {
  readonly set: (value: string | boolean) => void
}

const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 }

function EffortControl(props: SetProps & { readonly option: Select; readonly width: number }) {
  const { option, set, width } = props
  const values = valuesOf(option)
  const labels = effortLabels(
    values.map((value) => value.name),
    segmentWidth(width - 2 * INSET, values.length),
  )
  const at = values.findIndex((value) => value.value === option.value)
  const onKeyDown = (event: KeyboardEvent) => {
    const step = STEPS[event.key]
    const next = step === undefined ? undefined : values[at + step]
    if (!next) return
    event.preventDefault()
    event.stopPropagation()
    set(next.value)
  }
  return (
    <div className="lx-setting-effort">
      <span className="lx-setting-caption">{option.name}</span>
      <div
        className="lx-effort"
        role="radiogroup"
        aria-label={option.name}
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        {values.map((value, index) => (
          <button
            key={value.value}
            type="button"
            role="radio"
            tabIndex={-1}
            className="lx-effort-tile"
            aria-checked={value.value === option.value}
            aria-label={value.name}
            title={value.description ?? value.name}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => set(value.value)}
          >
            {labels[index] ?? value.name}
          </button>
        ))}
      </div>
    </div>
  )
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
  /** The picker's width, fixed while it is open: the effort's labels are chosen for it. */
  readonly width: number
  /** Shows a select's values in the picker's lower area. */
  readonly open: (option: string) => void
}

/** The settings in their order: the effort first, then the rest as the harness gave them. */
export function ModelSettings({ session, settings, width, open }: ModelSettingsProps) {
  const host = useHost()
  if (settings.length === 0) return null
  const effort = effortOption(settings)
  const rest = settings.filter((option) => option !== effort)
  const setter = (option: OptionView) => (value: string | boolean) =>
    host.post({ type: 'option', session, option: option.id, value })
  return (
    <div className="lx-model-settings">
      {effort && 'choices' in effort ? (
        <EffortControl option={effort} set={setter(effort)} width={width} />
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
