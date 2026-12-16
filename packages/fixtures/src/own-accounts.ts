/**
 * The window's own Localix Account at each place Settings draws it where the host signs in
 * itself (a browser): signed in with a picture and without, a device waiting to be let in before
 * and after its code, one not let in, a long name and address, signed out, and signing in.
 */
import type { LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'

/** A small picture, drawn here so a frame needs no network. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#3b5bdb"/><circle cx="20" cy="16" r="7" fill="#dbe4ff"/><path d="M6 40c2-9 8-13 14-13s12 4 14 13z" fill="#dbe4ff"/></svg>',
)}`

const IN: LocalixAccountView = {
  ...NO_ACCOUNT,
  state: 'signedIn',
  name: 'Ana Lima',
  email: 'ana@example.com',
  picture: PICTURE,
  issuer: 'https://id.localix.ai',
}

/** Each state by its name, in the order the catalogue shows them. */
export const OWN_ACCOUNTS: readonly (readonly [string, LocalixAccountView])[] = [
  ['Signed in, this device in the account', IN],
  ['No picture: the initials', { ...IN, picture: null }],
  ['Waiting to be let in', { ...IN, joining: { code: null } }],
  ['Waiting, its code shown', { ...IN, joining: { code: '048 213' } }],
  [
    'Not let in',
    {
      ...IN,
      standing: 'outside',
      problem: 'The codes did not match. Ask again and check the code on both.',
    },
  ],
  [
    'A long name and address',
    {
      ...IN,
      picture: null,
      name: 'Maximiliana Alexandra Fitzgerald-Montgomery of the Northern Office',
      email: 'maximiliana.alexandra.fitzgerald-montgomery@engineering.example-company.com',
    },
  ],
  ['Signed out', { ...NO_ACCOUNT, state: 'signedOut' }],
  ['Signing in', { ...NO_ACCOUNT, state: 'signingIn' }],
]
