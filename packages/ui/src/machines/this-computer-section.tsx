/**
 * Settings › This Computer (TERM-150): the first section of the page of the computer the window
 * runs on, where the host runs it itself (`machines/remote-access.tsx`). Signed in, the Remote
 * Access switch, with what it does while off and what its link is doing while on, and, while on,
 * Open on Your Phone… (the address and its QR code). Signed out of the Localix Account, the switch
 * is shown off and out of reach, its name alone since the line under it says what it does, as every thing that needs the account is (`NeedsAccount`), with
 * the account's own Sign In… under it; while the sign-in runs, "Signing in…". The engine's own state and, under
 * Advanced, its version and log follow on the same page (`home/daemon-panel.tsx`), so nothing is
 * said twice. Where the window cannot turn it on (a device from afar, a localixd that does not say
 * it) it stands empty.
 */
import { SettingsNotice } from '@localix-code/ui-kit'
import { useState } from 'react'

import { Group, Row, SwitchRow } from '../controls/setting-rows.tsx'
import { NeedsAccount } from '../home/needs-account.tsx'
import { useSignInPage } from '../home/sign-in-page.ts'
import { PhoneOpen } from './phone-open.tsx'
import type { RemoteAccess } from './remote-access.tsx'
import { REMOTE_WORDS, useRemoteAccess } from './remote-access.tsx'

/** Remote access: its switch, and, while on, the way a phone opens this computer. Out of the
 *  account it cannot be on, whatever the engine last kept. */
function Switch({ remote }: { readonly remote: RemoteAccess }) {
  const [phone, setPhone] = useState(false)
  const on = remote.on && remote.account === 'in'
  return (
    <>
      <SwitchRow
        name={REMOTE_WORDS.name}
        {...(remote.account === 'in'
          ? { detail: on ? REMOTE_WORDS.link(remote.link) : REMOTE_WORDS.what }
          : {})}
        on={on}
        toggle={() => remote.set(!on)}
      />
      {remote.problem === null ? null : <SettingsNotice>{remote.problem}</SettingsNotice>}
      {on && remote.address !== null ? (
        <>
          <Row name={REMOTE_WORDS.phone} open={() => setPhone(true)} />
          <PhoneOpen open={phone} close={() => setPhone(false)} address={remote.address} />
        </>
      ) : null}
    </>
  )
}

export function ThisComputerSection() {
  const remote = useRemoteAccess()
  // A sign-in begun here opens its page here, as the account's own section does.
  useSignInPage(remote?.signInPage ?? null)
  return (
    <section data-section="this-computer" aria-label="This Computer" hidden={remote === null}>
      {remote === null ? null : (
        <NeedsAccount
          account={remote.account}
          why={REMOTE_WORDS.needsAccount}
          signIn={remote.signIn}
        >
          {/* The rows' group whole within what steps back: a row takes its look as its child. */}
          <Group>
            <Switch remote={remote} />
          </Group>
        </NeedsAccount>
      )}
    </section>
  )
}
