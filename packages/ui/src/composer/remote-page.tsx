/**
 * Remote Access in the agent's options menu (TERM-150): its row and its page, only where the host
 * runs the computer the window is on (`machines/remote-access.tsx`). The row says Off or On; the
 * page says what it does or what the link is doing, then its acts: off, Turn On; on, Open on Your
 * Phone… (where the host names an address), Turn Off and Settings… (This Computer). Signed out of
 * the Localix Account it says Remote Access Is Off and offers Sign In to Turn On… (the account's
 * own sign-in) and Settings…; while the sign-in runs, it says so. It reads the one model and sends
 * the one intent the settings section does; there is no third copy. A device that reached the
 * computer from afar has neither row nor page.
 */
import { askSettingsFor } from '../workspace/settings-at.ts'
import { useShowThisComputer } from '../home/history.tsx'
import type { RemoteAccess } from '../machines/remote-access.tsx'
import { REMOTE_WORDS } from '../machines/remote-access.tsx'
import type { Choice } from './option-page.tsx'
import { ChoicePage } from './option-page.tsx'

const ACT_IDS = ['on', 'phone', 'off', 'signin', 'settings'] as const
type ActId = (typeof ACT_IDS)[number]

const SETTINGS: Choice = { id: 'settings', name: REMOTE_WORDS.settings }

/** The page's acts, by where the account stands and the state it is in. */
const ACTS: { readonly [A in RemoteAccess['account']]: (remote: RemoteAccess) => Choice[] } = {
  in: (remote) =>
    remote.on
      ? [
          ...(remote.address === null ? [] : [{ id: 'phone', name: REMOTE_WORDS.phone }]),
          { id: 'off', name: REMOTE_WORDS.turnOff },
          SETTINGS,
        ]
      : [{ id: 'on', name: REMOTE_WORDS.turnOn }],
  out: () => [{ id: 'signin', name: REMOTE_WORDS.signInToTurnOn }, SETTINGS],
  signing: () => [SETTINGS],
}

/** The sentence over the acts. */
const SAID: { readonly [A in RemoteAccess['account']]: (remote: RemoteAccess) => string } = {
  in: (remote) => (remote.on ? REMOTE_WORDS.link(remote.link) : REMOTE_WORDS.what),
  out: () => REMOTE_WORDS.off,
  signing: () => REMOTE_WORDS.signingIn,
}

/** The row's value: whether it is on. */
export const remoteValue = (remote: RemoteAccess): string =>
  remote.on && remote.account === 'in' ? 'On' : 'Off'

export function RemotePage(props: {
  readonly remote: RemoteAccess
  readonly back: () => void
  /** Closes the menu once an act is done. */
  readonly done: () => void
  /** Opens the address and its code for a phone, over the window. */
  readonly openPhone: () => void
}) {
  const { remote, back, done, openPhone } = props
  const shown = useShowThisComputer()
  const acts: { readonly [I in ActId]: () => void } = {
    on: () => remote.set(true),
    off: () => remote.set(false),
    phone: openPhone,
    signin: remote.signIn,
    settings: shown ?? (() => askSettingsFor('daemon')),
  }
  return (
    <ChoicePage
      title={REMOTE_WORDS.name}
      said={SAID[remote.account](remote)}
      choices={ACTS[remote.account](remote)}
      pick={(id) => {
        done()
        acts[id as ActId]()
      }}
      back={back}
    />
  )
}
