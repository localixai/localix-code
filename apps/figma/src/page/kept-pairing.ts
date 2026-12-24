/**
 * A pairing as Figma's storage keeps it, its keys as base64 text, and as the link takes it.
 */
import { base64Of, bytesOf } from '@localix-code/runtime'
import type { Paired } from '@localix-code/transport-relay'

import type { KeptPairing } from '../bridge.ts'

export const keptOf = ({ machine, own }: Paired): KeptPairing => ({
  machine: base64Of(machine),
  own: { public: base64Of(own.public), secret: base64Of(own.secret) },
})

export const taken = ({ machine, own }: KeptPairing): Paired => ({
  machine: bytesOf(machine),
  own: { public: bytesOf(own.public), secret: bytesOf(own.secret) },
})
