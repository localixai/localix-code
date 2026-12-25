/**
 * What a person does to a device from its row (TERM-185): Start or Stop, Open in Split View, and
 * Delete, which asks first in the ui's one dialog. The menu is the row's "…", shown where the row is
 * pointed at, and a long press under a finger. What did not come about is said in a toast, in the
 * computer's words.
 */
import type { Device, DeviceState } from '@localix-code/contracts'
import { useState } from 'react'

import { Dialog } from '../controls/dialog.tsx'
import { Menu } from '../controls/menu.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { showToast } from '../toast/store.ts'
import type { DevicesPort } from './devices-port.ts'

export interface DeviceManage {
  readonly start: (device: Device) => void
  readonly stop: (device: Device) => void
  /** Asks, then deletes it. */
  readonly remove: (device: Device) => void
}

type Act = 'start' | 'stop' | 'beside' | 'remove'

const ENTRIES: { readonly [A in Act]: ListEntry } = {
  start: { id: 'start', label: 'Start', lead: <Icon name="play" /> },
  stop: { id: 'stop', label: 'Stop', lead: <Icon name="stop" /> },
  beside: { id: 'beside', label: 'Open in Split View', lead: <Icon name="split" /> },
  remove: {
    id: 'remove',
    label: 'Delete…',
    danger: true,
    divided: true,
    lead: <Icon name="trash" />,
  },
}

/** What a device's menu offers, by its state. */
const ACTS: { readonly [S in DeviceState]: readonly Act[] } = {
  running: ['beside', 'stop', 'remove'],
  starting: ['beside', 'stop'],
  stopped: ['start', 'beside', 'remove'],
}

/** The one act a row offers beside its menu: what a person does to a device most. */
const QUICK: {
  readonly [S in DeviceState]: { readonly act: 'start' | 'stop'; readonly icon: IconName } | null
} = {
  running: { act: 'stop', icon: 'stop' },
  starting: null,
  stopped: { act: 'start', icon: 'play' },
}
const WORDS = { start: 'Start', stop: 'Stop' } as const

/** Start or Stop at the row's end, before its "…", where the row is pointed at. */
export function DeviceQuick(props: { readonly device: Device; readonly manage: DeviceManage }) {
  const { device, manage } = props
  const quick = QUICK[device.state]
  if (quick === null) return null
  return (
    <button
      type="button"
      className="lx-icon-button lx-icon-button-sm lx-row-menu lx-row-quick"
      aria-label={`${WORDS[quick.act]} ${device.name}`}
      title={WORDS[quick.act]}
      onClick={() => manage[quick.act](device)}
    >
      <Icon name={quick.icon} />
    </button>
  )
}

export function DeviceMenu(props: {
  readonly device: Device
  readonly manage: DeviceManage
  /** Opens it beside the pane in front; null where nothing stands beside another. */
  readonly beside: ((id: string) => void) | null
}) {
  const { device, manage, beside } = props
  const label = `Actions for ${device.name}`
  const run: { readonly [A in Act]: () => void } = {
    start: () => manage.start(device),
    stop: () => manage.stop(device),
    beside: () => beside?.(device.id),
    remove: () => manage.remove(device),
  }
  const acts = ACTS[device.state].filter(
    (act) => ENTRIES[act] !== ENTRIES.beside || beside !== null,
  )
  return (
    <Menu
      label={label}
      entries={acts.map((act) => ENTRIES[act])}
      pick={(entry) => run[entry.id as Act]()}
      align="end"
      fixed
      className="lx-row-menu-slot"
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-icon-button lx-icon-button-sm lx-row-menu"
          data-row-menu
          aria-label={label}
          {...trigger}
        >
          <Icon name="dots" />
        </button>
      )}
    />
  )
}

/** Says `what` when the computer did not do it, with why. */
const told = (what: string, done: Promise<string | null>) =>
  void done.then((why) => (why === null ? undefined : showToast(what, 'calm', { detail: why })))

/** A list's hands on the computer's devices; `question` is the dialog to draw beside the list. */
export function useDeviceManage(port: DevicesPort) {
  const [asked, setAsked] = useState<Device | null>(null)
  const manage: DeviceManage = {
    start: (device) => told(`${device.name} did not start`, port.start(device.id)),
    stop: (device) => told(`${device.name} did not stop`, port.stop(device.id)),
    remove: setAsked,
  }
  const question = (
    <Dialog
      open={asked !== null}
      tone="danger"
      icon="trash"
      title={`Delete ${asked?.name ?? ''}?`}
      detail="Its apps and everything saved in it go with it."
      yes="Delete"
      onYes={() => {
        if (asked !== null) told(`${asked.name} was not deleted`, port.remove(asked.id))
        setAsked(null)
      }}
      onClose={() => setAsked(null)}
    />
  )
  return { manage, question }
}
