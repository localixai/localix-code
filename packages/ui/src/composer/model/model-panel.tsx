/**
 * The model picker's panel, its size fixed by its place (`panel-place.ts`) so nothing inside moves
 * it: the model's settings on top (`model-settings.tsx`), then the lower area, which is either the
 * rail beside the search field and the list (`model-list.tsx`) or, while a select setting is
 * open, that setting's values (`option-page.tsx`) in the same box. The search field takes the
 * focus on open and keeps it: typing searches every harness, the keys move through the rail and
 * the list (`use-model-picker.ts`). Escape on the values goes back; anywhere else it closes.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useId, useState } from 'react'

import { useShowAgents } from '../../home/history.tsx'
import { Codicon } from '../../icons/icon.tsx'
import type { ModelFace } from '../picker-face.ts'
import { ModelList, ModelRail, rowId } from './model-list.tsx'
import { FAVOURITES } from './model-rows.ts'
import { ModelSettings } from './model-settings.tsx'
import { OptionPage } from './option-page.tsx'
import type { ModelPicker } from './use-model-picker.ts'
import { useModelPicker } from './use-model-picker.ts'

export interface ModelPanelProps {
  readonly session: SessionId
  readonly face: ModelFace
  readonly settings: readonly OptionView[]
  readonly favourites: readonly string[]
  /** The panel's width, fixed while it is open. */
  readonly width: number
  readonly close: () => void
}

function emptyText(tab: string, query: string, face: ModelFace): string {
  if (query.trim() !== '') return 'No model matches'
  if (tab === FAVOURITES) return 'No favourites yet: star a model to keep it here'
  const harness = face.catalog.tabs.find((each) => each.id === tab)
  return harness?.hint ?? 'No models'
}

interface BrowserProps {
  readonly picker: ModelPicker
  readonly face: ModelFace
  readonly favourites: readonly string[]
  readonly manage: (() => void) | null
}

/** The rail, the search field and the list. */
function Browser({ picker, face, favourites, manage }: BrowserProps) {
  const prefix = useId()
  const { field, focus, rows } = picker
  useEffect(() => {
    // The panel arrives on the next frame; focusing earlier would be dropped.
    const frame = requestAnimationFrame(() => field.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [field])
  const active = rows.models.length > 0 ? rowId(prefix, focus.row) : undefined
  return (
    <div className="lx-model-body">
      <ModelRail
        tabs={picker.tabs}
        harnesses={face.catalog.tabs}
        selected={picker.query.trim() === '' ? focus.tab : -1}
        focused={focus.zone === 'rail'}
        select={picker.showTab}
        manage={manage}
      />
      <div className="lx-model-main">
        <label className="lx-model-search">
          <Codicon name="search" size={13} />
          <input
            ref={field}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={focus.zone === 'list' ? active : undefined}
            aria-label="Search models"
            placeholder="Search models"
            spellCheck={false}
            value={picker.query}
            onChange={(event) => picker.setQuery(event.target.value)}
            onKeyDown={picker.onKeyDown}
          />
        </label>
        <ModelList
          rows={rows}
          active={focus.zone === 'list' ? focus.row : -1}
          current={face.entry?.value ?? null}
          favourites={favourites}
          idPrefix={prefix}
          empty={emptyText(picker.tab, picker.query, face)}
          setActive={picker.setRow}
          pick={picker.pick}
          star={picker.star}
        />
      </div>
    </div>
  )
}

export function ModelPanel(props: ModelPanelProps) {
  const { session, face, settings, favourites, width, close } = props
  const picker = useModelPicker({ session, face, favourites, close })
  const [open, setOpen] = useState<string | null>(null)
  const shown = settings.find((option) => option.id === open)
  const showAgents = useShowAgents()
  const manage = showAgents
    ? () => {
        close()
        showAgents()
      }
    : null
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    close()
  }
  return (
    <div className="lx-model-panel" role="dialog" aria-label="Model" onKeyDown={onKeyDown}>
      <ModelSettings session={session} settings={settings} width={width} open={setOpen} />
      <div className="lx-model-lower">
        {shown && 'choices' in shown ? (
          <OptionPage session={session} option={shown} back={() => setOpen(null)} />
        ) : (
          <Browser picker={picker} face={face} favourites={favourites} manage={manage} />
        )}
      </div>
    </div>
  )
}
