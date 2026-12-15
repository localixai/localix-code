/**
 * The devices of the machine in use, on the machines screen: each one it lets in, with its
 * profile and when it last came, and Revoke (asked first in the ui's one dialog: its connections
 * close at once and its key is no longer taken). A new device joins through the Localix Account,
 * never a code made here (TERM-122). localixd says nothing when a device comes or goes, so the
 * list is read as the screen opens and after each act.
 */
import type { DeviceRow, DevicesView } from '@localix-code/contracts'
import { SettingsItemRow, SettingsSection } from '@localix-code/ui-kit'
import { useEffect, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { ago } from '../home/app-updates.ts'
import { useHost } from '../host.tsx'

/** The machine's own device: the person at it, which cannot be revoked. */
const OWN_DEVICE = 'local'

/** When `iso` was, as the line says it; null when the machine did not say. */
const when = (word: string, iso: string | null, now: number): string | null => {
  const at = iso === null ? Number.NaN : Date.parse(iso)
  return Number.isNaN(at) ? null : `${word} ${ago(at, now)}`
}

/** A device's line under its name: which one it is (this device, or its id, so two of one name
 *  differ), its profile, when it was paired and when it last came. */
function deviceSaid(device: DeviceRow, self: string | null, now: number): string {
  return [
    self ?? device.id,
    device.profile,
    when('paired', device.created, now),
    when('seen', device.lastSeen, now),
  ]
    .filter((part) => part !== null && part !== '')
    .join(' · ')
}

export function MachineDevices(props: {
  readonly devices: DevicesView
  /** This device's id at the machine, and what it is called here ("This browser"). */
  readonly self: { readonly id: string | null; readonly said: string }
  /** On a page of its own, whose title already names it: no second title over the list. */
  readonly bare?: boolean
}) {
  const host = useHost()
  const [asked, ask] = useState<DeviceRow | null>(null)
  useEffect(() => {
    host.post({ type: 'devices.read' })
  }, [host])
  const now = Date.now()
  return (
    <SettingsSection
      {...(props.bare ? {} : { title: 'Devices' })}
      description="What may reach this machine. A revoked device is let go at once."
    >
      {props.devices.read ? null : <SettingsItemRow title="Reading the devices…" muted />}
      {props.devices.devices.map((device) => (
        <SettingsItemRow
          key={device.id}
          title={device.name}
          detail={deviceSaid(device, device.id === props.self.id ? props.self.said : null, now)}
        >
          {device.id === OWN_DEVICE || device.id === props.self.id ? undefined : (
            <Button look="quiet" onClick={() => ask(device)}>
              Revoke
            </Button>
          )}
        </SettingsItemRow>
      ))}
      <Dialog
        open={asked !== null}
        tone="danger"
        icon="shield"
        title={`Revoke ${asked?.name ?? ''}?`}
        detail="Its connections close now and its key is no longer taken. It comes back only through your account."
        yes="Revoke"
        onYes={() => {
          if (asked) host.post({ type: 'devices.revoke', device: asked.id })
          ask(null)
        }}
        onClose={() => ask(null)}
      />
    </SettingsSection>
  )
}
