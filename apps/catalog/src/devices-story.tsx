/**
 * A machine's devices as the product draws them (`DeviceAccess`), on a list kept here as the
 * machine would keep it: every act changes it, so the page shows what a person sees after each
 * (a role given, a terminal's rule, a device removed). `?control=devices` opens on the list;
 * `&at=<device>` on one device's page, for the geometry checks.
 */
import type { DeviceAct, DeviceRow } from '@localix-code/ui/catalog'
import { DeviceAccess } from '@localix-code/ui/catalog'
import { useState } from 'react'

const HOUR = 3_600_000

/** A device as the machine lists it: a working one never seen, but for `more`. */
const row = (id: string, name: string, more: Partial<DeviceRow>): DeviceRow => ({
  id,
  name,
  profile: 'work',
  shell: 'ask',
  here: false,
  manages: false,
  created: null,
  lastSeen: null,
  fingerprint: null,
  ...more,
})

const listed = (now: number): readonly DeviceRow[] => {
  const at = (hours: number) => new Date(now - hours * HOUR).toISOString()
  return [
    row('local', 'okak’s MacBook Pro', { profile: 'owner', shell: 'allow', manages: true }),
    row('chrome', 'Chrome on a Mac', {
      profile: 'owner',
      shell: 'allow',
      here: true,
      manages: true,
      created: at(24 * 21),
      lastSeen: at(0),
      fingerprint: '4F2A-91C3-07BE-D58E',
    }),
    row('iphone', 'Ana’s iPhone', {
      created: at(24 * 9),
      lastSeen: at(2),
      fingerprint: 'B81D-22F0-6A4C-93E7',
    }),
    row('pixel', 'Pixel 9', { profile: null, fingerprint: '77C0-1E5A-D9B2-4406' }),
    row('display', 'Wall Display in the Meeting Room on the Second Floor', {
      profile: 'viewer',
      shell: 'deny',
      created: at(24 * 60),
      lastSeen: at(24 * 3),
      fingerprint: '0A9E-5C31-F7D4-28BB',
    }),
    row('old', 'Old Laptop', {
      profile: 'revoked',
      created: at(24 * 200),
      lastSeen: at(24 * 90),
      fingerprint: 'E3F1-60A7-1B9D-C254',
    }),
  ]
}

/** A device after each act, as the machine would answer it (S5). */
const AFTER: {
  readonly [T in DeviceAct['type']]: (
    device: DeviceRow,
    act: Extract<DeviceAct, { type: T }>,
  ) => DeviceRow
} = {
  role: (device, act) => ({ ...device, profile: act.role, manages: act.role === 'owner' }),
  shell: (device, act) => ({ ...device, shell: act.rule }),
  remove: (device) => ({ ...device, profile: 'revoked', manages: false }),
}

/** The list after an act. */
function after(devices: readonly DeviceRow[], act: DeviceAct): readonly DeviceRow[] {
  const change = AFTER[act.type] as (device: DeviceRow, act: DeviceAct) => DeviceRow
  return devices.map((device) => (device.id === act.device ? change(device, act) : device))
}

export function DevicesStory() {
  const [now] = useState(() => Date.now())
  const [devices, set] = useState(() => listed(now))
  const at = new URLSearchParams(location.search).get('at')
  return (
    <div className="catalog-wide">
      <DeviceAccess
        machine="okak’s MacBook Pro"
        self="This browser"
        read
        devices={devices}
        now={now}
        act={(act) => set(after(devices, act))}
        {...(at === null ? {} : { at })}
      />
    </div>
  )
}
