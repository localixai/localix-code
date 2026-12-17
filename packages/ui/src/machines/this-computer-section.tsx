/**
 * Settings › This Computer (TERM-150): the first section of the page of the computer the window
 * runs on, where the host runs it itself (`machines/remote-access.tsx`). The Remote Access switch,
 * with what it does while off and what its link is doing while on, and, while on, Open on Your
 * Phone… (the address and its QR code). The engine's own state and, under Advanced, its version
 * and log follow on the same page (`home/daemon-panel.tsx`), so nothing is said twice. Where the
 * window cannot turn it on (a device from afar, a localixd that does not say it) it stands empty.
 */
import { useState } from 'react'

import { Group, Row, SwitchRow } from '../home/daemon-rows.tsx'
import { PhoneOpen } from './phone-open.tsx'
import { REMOTE_WORDS, useRemoteAccess } from './remote-access.tsx'

export function ThisComputerSection() {
  const remote = useRemoteAccess()
  const [phone, setPhone] = useState(false)
  return (
    <section data-section="this-computer" aria-label="This Computer" hidden={remote === null}>
      {remote === null ? null : (
        <Group>
          <SwitchRow
            name={REMOTE_WORDS.name}
            detail={remote.on ? REMOTE_WORDS.link(remote.link) : REMOTE_WORDS.what}
            on={remote.on}
            toggle={() => remote.set(!remote.on)}
          />
          {remote.on && remote.address !== null ? (
            <>
              <Row name={REMOTE_WORDS.phone} open={() => setPhone(true)} />
              <PhoneOpen open={phone} close={() => setPhone(false)} address={remote.address} />
            </>
          ) : null}
        </Group>
      )}
    </section>
  )
}
