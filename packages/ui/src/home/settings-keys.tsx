/**
 * Settings' keyboard shortcuts: a search by name or by keys ("cmd d"), the shortcuts in a section
 * per group (Project, Tabs, Window, Localix Code), each with its chord as keycaps that a press
 * records anew, and at the foot Reset All Shortcuts, which asks first. The chords are this
 * browser's (`workspace/shortcuts.ts`).
 */
import { SettingsSection } from '@localix-code/ui-kit'
import { Fragment, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import type { WorkspaceKey } from '../workspace/key-table.ts'
import { onMac, WORKSPACE_KEYS } from '../workspace/key-table.ts'
import { keyLabel } from '../workspace/keys.ts'
import type { Bindings } from '../workspace/shortcuts.ts'
import { clashes, resetKeys, useShortcuts } from '../workspace/shortcuts.ts'
import { useRecorder } from './key-recorder.ts'
import { keyFound } from './key-search.ts'
import { KeyAsk, KeyRow } from './settings-key-row.tsx'

function Search(props: {
  readonly query: string
  readonly set: (query: string) => void
  readonly mac: boolean
}) {
  const { query, set } = props
  return (
    <div className="lx-pref-keys-find">
      <label className="lx-search">
        <Icon name="search" />
        <input
          type="search"
          value={query}
          placeholder="Search by name or keys, such as “cmd d”"
          aria-label="Search Shortcuts"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => set(event.target.value)}
          onKeyDown={(event) => (event.key === 'Escape' && query ? set('') : undefined)}
        />
      </label>
      <p className="lx-pref-keys-hint">
        Press a shortcut’s keys to record new ones: Esc cancels, {props.mac ? '⌫' : 'Backspace'}{' '}
        removes it.
      </p>
    </div>
  )
}

/** The shortcuts shown, in their groups, each group in the order its first shortcut comes. */
function groupsOf(shown: readonly WorkspaceKey[]) {
  const groups = new Map<string, WorkspaceKey[]>()
  for (const key of shown) groups.set(key.group, [...(groups.get(key.group) ?? []), key])
  return [...groups]
}

/** Reset All Shortcuts, which asks before it puts every chord back. */
function Foot(props: { readonly changed: boolean }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <div className="lx-pref-keys-foot">
        <Button small disabled={!props.changed} onClick={() => setAsking(true)}>
          Reset All Shortcuts
        </Button>
      </div>
    )
  }
  return (
    <div className="lx-pref-keys-foot" role="group" aria-label="Reset All Shortcuts">
      <p className="lx-pref-ask-words">Every shortcut back to its default?</p>
      <Button small onClick={() => setAsking(false)}>
        Cancel
      </Button>
      <Button
        small
        look="ink"
        onClick={() => {
          resetKeys()
          setAsking(false)
        }}
      >
        Reset All
      </Button>
    </div>
  )
}

/** The shortcuts the search shows; the one asked about stays, though the search hides it. */
function shownKeys(query: string, bound: Bindings, mac: boolean, asked: string | null) {
  return WORKSPACE_KEYS.filter((key) => {
    const keys = bound[key.id]
    const written = keys === null ? '' : keyLabel(keys, mac)
    return key.id === asked || keyFound(query, { key, keys, written }, mac)
  })
}

/** The other shortcuts `key`'s chord in effect also is. */
const sharing = (key: WorkspaceKey, bound: Bindings, mac: boolean) => {
  const keys = bound[key.id]
  return keys === null ? [] : clashes(key.id, keys, bound, mac)
}

export function KeysSection() {
  const [query, setQuery] = useState('')
  const mac = onMac()
  const { bound, changed } = useShortcuts()
  const recorder = useRecorder(bound, mac)
  const { asking } = recorder
  const shown = shownKeys(query, bound, mac, asking?.id ?? null)
  return (
    <>
      <Search query={query} set={setQuery} mac={mac} />
      {groupsOf(shown).map(([group, keys]) => (
        <SettingsSection key={group} title={group}>
          {keys.map((key) => (
            <Fragment key={key.id}>
              <KeyRow
                shortcut={key}
                keys={bound[key.id]}
                changed={changed(key.id)}
                sharing={sharing(key, bound, mac)}
                recording={recorder.id === key.id ? (recorder.hint ?? PRESS) : undefined}
                toggle={() => recorder.toggle(key.id)}
                stop={recorder.stop}
                mac={mac}
              />
              {asking?.id === key.id ? (
                <KeyAsk asking={asking} title={key.title} cancel={recorder.cancelAsk} mac={mac} />
              ) : null}
            </Fragment>
          ))}
        </SettingsSection>
      ))}
      {shown.length === 0 ? <p className="lx-pref-none">No shortcut matches “{query}”.</p> : null}
      <Foot changed={WORKSPACE_KEYS.some((key) => changed(key.id))} />
    </>
  )
}

const PRESS = { text: 'Press keys…', short: false } as const
