/**
 * The page's acts on the Localix Account and its devices, decoded as they come from a page:
 * spread into the page's intent decoders, as the terminals' are.
 */
import type { Decoder } from './decode.ts'
import { boolean, fields, literal, oneOf, orNull, string } from './decode.ts'
import { DEVICE_ROLES, SHELL_RULES } from './machine.ts'
import type { AccountIntent } from './localix-account.ts'

export const ACCOUNT_INTENTS: {
  readonly [T in AccountIntent['type']]: Decoder<Extract<AccountIntent, { type: T }>>
} = {
  'account.signin': fields({
    type: literal('account.signin'),
    how: oneOf(['browser', 'code'] as const),
  }),
  'account.signout': fields({ type: literal('account.signout') }),
  'device.approve': fields({
    type: literal('device.approve'),
    rid: string,
    code: string,
    role: orNull(oneOf(DEVICE_ROLES)),
    shell: orNull(oneOf(SHELL_RULES)),
  }),
  'device.deny': fields({ type: literal('device.deny'), rid: string }),
  'device.remove': fields({ type: literal('device.remove'), device: string }),
  'device.rename': fields({ type: literal('device.rename'), device: string, name: string }),
  'remote.set': fields({ type: literal('remote.set'), on: boolean }),
}
