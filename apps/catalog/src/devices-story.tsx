/**
 * A machine's devices as the product draws them (`DeviceAccess`), on a list kept here as the
 * machine would keep it: every act changes it, so the page shows what a person sees after each
 * (a role given, a terminal's rule, a device removed). `?control=devices` opens on the list;
 * `&at=<device>` on one device's page, for the geometry checks.
 */
import type { AccessDevice, DeviceAct } from '@localix-code/ui/catalog'
import { DeviceAccess } from '@localix-code/ui/catalog'
import { useState } from 'react'

const HOUR = 3_600_000

const listed = (now: number): readonly AccessDevice[] => {
  const at = (hours: number) => new Date(now - hours * HOUR).toISOString()
  return [
    {
      id: 'local',
      name: 'okak’s MacBook Pro',
      local: true,
      here: false,
      role: 'owner',
      shell: 'allow',
      added: null,
      seen: null,
      fingerprint: null,
    },
    {
      id: 'chrome',
      name: 'Chrome on a Mac',
      local: false,
      here: true,
      role: 'owner',
      shell: 'allow',
      added: at(24 * 21),
      seen: at(0),
      fingerprint: '4F2A-91C3-07BE-D58E',
    },
    {
      id: 'iphone',
      name: 'Ana’s iPhone',
      local: false,
      here: false,
      role: 'work',
      shell: 'ask',
      added: at(24 * 9),
      seen: at(2),
      fingerprint: 'B81D-22F0-6A4C-93E7',
    },
    {
      id: 'pixel',
      name: 'Pixel 9',
      local: false,
      here: false,
      role: null,
      shell: 'ask',
      added: null,
      seen: null,
      fingerprint: '77C0-1E5A-D9B2-4406',
    },
    {
      id: 'display',
      name: 'Wall Display in the Meeting Room on the Second Floor',
      local: false,
      here: false,
      role: 'viewer',
      shell: 'deny',
      added: at(24 * 60),
      seen: at(24 * 3),
      fingerprint: '0A9E-5C31-F7D4-28BB',
    },
    {
      id: 'old',
      name: 'Old Laptop',
      local: false,
      here: false,
      role: 'revoked',
      shell: 'ask',
      added: at(24 * 200),
      seen: at(24 * 90),
      fingerprint: 'E3F1-60A7-1B9D-C254',
    },
  ]
}

/** A device after each act, as the machine would answer it (S5). */
const AFTER: {
  readonly [T in DeviceAct['type']]: (
    device: AccessDevice,
    act: Extract<DeviceAct, { type: T }>,
  ) => AccessDevice
} = {
  role: (device, act) => ({ ...device, role: act.role }),
  shell: (device, act) => ({ ...device, shell: act.rule }),
  remove: (device) => ({ ...device, role: 'revoked' }),
}

/** The list after an act. */
function after(devices: readonly AccessDevice[], act: DeviceAct): readonly AccessDevice[] {
  const change = AFTER[act.type] as (device: AccessDevice, act: DeviceAct) => AccessDevice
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
