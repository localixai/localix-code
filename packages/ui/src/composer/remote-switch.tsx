/**
 * The quick switch of remote access in the composer's row (TERM-150, the owner asked for it there,
 * to be seen): one quiet glyph at the row's right end, only where the host runs the computer the
 * window is on (`machines/remote-access.tsx`). Off, the glyph in the soft ink ("Remote Access Is
 * Off"); its menu one sentence of what it does and Turn On. On, the glyph in the text's ink, never
 * the accent ("Remote Access Is On"); its menu what the link is doing, Open on Your Phone…, Turn
 * Off and Settings… (This Computer). It reads the one model and sends the one intent the settings
 * section does; there is no third copy. A device that reached the computer from afar has none.
 */
import { useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { askSettingsFor } from '../home/settings-at.ts'
import { useShowThisComputer } from '../home/history.tsx'
import { PhoneOpen } from '../machines/phone-open.tsx'
import type { RemoteAccess } from '../machines/remote-access.tsx'
import { REMOTE_WORDS, useRemoteAccess } from '../machines/remote-access.tsx'

const ENTRY_IDS = ['on', 'phone', 'off', 'settings'] as const
type EntryId = (typeof ENTRY_IDS)[number]

/** The menu's rows, by the state it is in. */
const entriesOf = (remote: RemoteAccess): readonly ListEntry[] =>
  remote.on
    ? [
        ...(remote.address === null ? [] : [{ id: 'phone', label: REMOTE_WORDS.phone }]),
        { id: 'off', label: REMOTE_WORDS.turnOff },
        { id: 'settings', label: REMOTE_WORDS.settings, divided: true },
      ]
    : [{ id: 'on', label: REMOTE_WORDS.turnOn }]

export function RemoteSwitch() {
  const remote = useRemoteAccess()
  const [phone, setPhone] = useState(false)
  const shown = useShowThisComputer()
  if (remote === null) return null
  const acts: { readonly [I in EntryId]: () => void } = {
    on: () => remote.set(true),
    off: () => remote.set(false),
    phone: () => setPhone(true),
    settings: shown ?? (() => askSettingsFor('daemon')),
  }
  const label = remote.on ? REMOTE_WORDS.on : REMOTE_WORDS.off
  return (
    <>
      <Menu
        label={REMOTE_WORDS.name}
        role="menu"
        side="top"
        align="end"
        head={
          <p className="lx-menu-said">
            {remote.on ? REMOTE_WORDS.link(remote.link) : REMOTE_WORDS.what}
          </p>
        }
        entries={entriesOf(remote)}
        pick={(entry) => acts[entry.id as EntryId]()}
        trigger={(props) => (
          <IconButton
            {...props}
            icon="globe"
            label={label}
            size="sm"
            lit={remote.on}
            onMouseDown={(event) => event.preventDefault()}
          />
        )}
      />
      {remote.address === null ? null : (
        <PhoneOpen open={phone} close={() => setPhone(false)} address={remote.address} />
      )}
    </>
  )
}
