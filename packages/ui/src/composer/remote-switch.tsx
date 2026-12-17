/**
 * The quick switch of remote access in the composer's row (TERM-150, the owner asked for it there,
 * to be seen): one quiet glyph at the row's right end, only where the host runs the computer the
 * window is on (`machines/remote-access.tsx`). Off, the glyph in the soft ink ("Remote Access Is
 * Off"); its menu one sentence of what it does and Turn On. On, the glyph in the text's ink, never
 * the accent ("Remote Access Is On"); its menu what the link is doing, Open on Your Phone…, Turn
 * Off and Settings… (This Computer). It reads the one model and sends the one intent the settings
 * section does; there is no third copy. Signed out of the Localix Account the glyph is there all
 * the same, quiet as off: its menu says Remote Access Is Off and offers Sign In to Turn On… (the
 * account's own sign-in) and Settings…; while the sign-in runs, it says so. A device that reached
 * the computer from afar has none.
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

const ENTRY_IDS = ['on', 'phone', 'off', 'signin', 'settings'] as const
type EntryId = (typeof ENTRY_IDS)[number]

const SETTINGS: ListEntry = { id: 'settings', label: REMOTE_WORDS.settings, divided: true }

/** The menu's rows, by where the account stands and the state it is in. */
const ENTRIES: { readonly [A in RemoteAccess['account']]: (remote: RemoteAccess) => ListEntry[] } =
  {
    in: (remote) =>
      remote.on
        ? [
            ...(remote.address === null ? [] : [{ id: 'phone', label: REMOTE_WORDS.phone }]),
            { id: 'off', label: REMOTE_WORDS.turnOff },
            SETTINGS,
          ]
        : [{ id: 'on', label: REMOTE_WORDS.turnOn }],
    out: () => [
      { id: 'signin', label: REMOTE_WORDS.signInToTurnOn },
      { ...SETTINGS, divided: false },
    ],
    signing: () => [{ ...SETTINGS, divided: false }],
  }

/** The sentence over the menu's rows. */
const HEAD: { readonly [A in RemoteAccess['account']]: (remote: RemoteAccess) => string } = {
  in: (remote) => (remote.on ? REMOTE_WORDS.link(remote.link) : REMOTE_WORDS.what),
  out: () => REMOTE_WORDS.off,
  signing: () => REMOTE_WORDS.signingIn,
}

export function RemoteSwitch() {
  const remote = useRemoteAccess()
  const [phone, setPhone] = useState(false)
  const shown = useShowThisComputer()
  if (remote === null) return null
  const acts: { readonly [I in EntryId]: () => void } = {
    on: () => remote.set(true),
    off: () => remote.set(false),
    phone: () => setPhone(true),
    signin: remote.signIn,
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
        head={<p className="lx-menu-said">{HEAD[remote.account](remote)}</p>}
        entries={ENTRIES[remote.account](remote)}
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
