/**
 * Settings › This Computer (TERM-150): the first section of the page of the computer the window
 * runs on, where the host runs it itself (`machines/remote-access.tsx`). Signed in, the Remote
 * Access switch, with what it does while off and what its link is doing while on, and, while on,
 * Open on Your Phone… (the address and its QR code). Signed out of the Localix Account, the row
 * Remote Access says it needs the account, with the account's own Sign In… (never a switch that
 * cannot be turned); while the sign-in runs, "Signing in…". The engine's own state and, under
 * Advanced, its version and log follow on the same page (`home/daemon-panel.tsx`), so nothing is
 * said twice. Where the window cannot turn it on (a device from afar, a localixd that does not say
 * it) it stands empty.
 */
import { SettingsRow } from '@localix-code/ui-kit'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { Group, Row, SwitchRow } from '../home/daemon-rows.tsx'
import { useSignInPage } from '../home/sign-in-page.ts'
import { PhoneOpen } from './phone-open.tsx'
import type { RemoteAccess } from './remote-access.tsx'
import { REMOTE_WORDS, useRemoteAccess } from './remote-access.tsx'

/** Remote access while the account is not signed in: what it needs, and the way to it. */
function NeedsAccount({ remote }: { readonly remote: RemoteAccess }) {
  // A sign-in begun here opens its page here, as the account's own section does.
  useSignInPage(remote.signInPage)
  const signing = remote.account === 'signing'
  // The row of this page that does a thing, as Updates' is: its words, and its push button.
  return (
    <SettingsRow
      label={REMOTE_WORDS.name}
      hint={signing ? REMOTE_WORDS.signingIn : REMOTE_WORDS.needsAccount}
      inline
    >
      {signing ? null : <Button onClick={remote.signIn}>{REMOTE_WORDS.signIn}</Button>}
    </SettingsRow>
  )
}

/** Remote access of a signed-in account: its switch, and the way a phone opens this computer. */
function Switch({ remote }: { readonly remote: RemoteAccess }) {
  const [phone, setPhone] = useState(false)
  return (
    <>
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
    </>
  )
}

export function ThisComputerSection() {
  const remote = useRemoteAccess()
  return (
    <section data-section="this-computer" aria-label="This Computer" hidden={remote === null}>
      {remote === null ? null : (
        <Group>
          {remote.account === 'in' ? <Switch remote={remote} /> : <NeedsAccount remote={remote} />}
        </Group>
      )}
    </section>
  )
}
