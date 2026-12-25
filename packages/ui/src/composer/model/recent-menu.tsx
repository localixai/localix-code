/**
 * The recent models, from a right press on the model: up to six of those the host remembers
 * (`SettingsView.recentModels`, most recent first) that the current options still offer, each
 * with its harness's mark. The keys move through it; Enter picks, Escape closes.
 */
import type { SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useId, useRef, useState } from 'react'

import { HarnessIcon } from '../../controls/harness-icon.tsx'
import { listKey } from '../../controls/list-keys.ts'
import type { ListEntry } from '../../controls/option-list.tsx'
import { entryId, OptionList } from '../../controls/option-list.tsx'
import { useHost } from '../../host.tsx'
import type { ModelFace } from '../picker-face.ts'
import type { ModelEntry } from './model-catalog.ts'

const MOST = 6

/** The recents the model select still offers, most recent first, at most six. */
function recentEntries(face: ModelFace, recents: readonly string[]): readonly ModelEntry[] {
  return recents
    .flatMap((value) => face.catalog.entries.filter((entry) => entry.value === value))
    .slice(0, MOST)
}

export interface RecentMenuProps {
  readonly session: SessionId
  readonly face: ModelFace
  readonly recents: readonly string[]
  readonly close: () => void
}

export function RecentMenu({ session, face, recents, close }: RecentMenuProps) {
  const host = useHost()
  const prefix = useId()
  const panel = useRef<HTMLDivElement>(null)
  const models = recentEntries(face, recents)
  // The first that can run takes the keys, as every menu's first does.
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      models.findIndex((entry) => entry.tab.available),
    ),
  )
  useEffect(() => panel.current?.focus({ preventScroll: true }), [])
  const entries: ListEntry[] = models.map((entry) => ({
    id: entry.value,
    label: entry.name,
    detail: entry.tab.name,
    lead: <HarnessIcon svg={entry.tab.icon} name={entry.tab.name} size={14} />,
    checked: entry.value === face.entry?.value,
    disabled: !entry.tab.available,
  }))
  const pick = (index: number) => {
    const entry = models[index]
    if (!entry?.tab.available) return
    if (entry.value !== face.entry?.value) {
      host.post({ type: 'option', session, option: face.option.id, value: entry.value })
    }
    close()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const disabled = (index: number) => entries[index]?.disabled === true
    if (listKey(event, { count: entries.length, active, setActive, pick, close, disabled })) {
      event.preventDefault()
    }
  }
  return (
    <div
      ref={panel}
      tabIndex={-1}
      role="menu"
      aria-label="Recent models"
      className="lx-menu-panel"
      aria-activedescendant={entries.length > 0 ? entryId(prefix, active) : undefined}
      onKeyDown={onKeyDown}
    >
      <div className="lx-recent-title">Recent models</div>
      <OptionList
        entries={entries}
        active={active}
        setActive={setActive}
        pick={pick}
        role="none"
        label="Recent models"
        idPrefix={prefix}
        empty="No recent models yet"
      />
    </div>
  )
}
