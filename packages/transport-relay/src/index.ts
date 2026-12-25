/**
 * The link to a machine through the Localix relay, for a page (localixd `docs/link.md`), as the
 * hosts take it: the SDK's transport over the sealed stream, this computer's own port, the page's
 * enrolment into its account's trust log and what it keeps of it, and what a page asks of the
 * relay and the session service. Its formats, handshake, frames and machines are the package's
 * own, and its tests take them from their files. A page with no account pairs with this computer's
 * localixd by a code instead (`pairThisComputer`, `pairedTransport`).
 */
export type { Crypto } from './crypto/port.ts'
export { webCrypto } from './browser/webcrypto.ts'
export { scriptCrypto } from './browser/script-crypto.ts'
export { deviceId } from './protocol/identity.ts'
export { Conflict } from './trust/log.ts'
export { deviceKeys, forgetLog, snapshot } from './browser/store.ts'
export type { Scope } from './browser/store.ts'
export { enroll } from './browser/enroll.ts'
export type { DevicePlatform, Enrolled } from './browser/enroll.ts'
export { RelayError } from './browser/relay.ts'
export type { Reach } from './browser/relay.ts'
export { sessionAsks } from './browser/session-asks.ts'
export type { SessionAsks } from './browser/session-asks.ts'
export {
  combineSignal,
  HTTP_TIMEOUT_MS,
  timeoutSignal,
  WATCH_TIMEOUT_MS,
} from './browser/deadline.ts'
export { seenOf, watchQuery } from './browser/computers-seen.ts'
export { STREAM_LOST, Streams } from './channels/streams.ts'
export type { ByteStream, StreamHeard } from './channels/streams.ts'
export { PairError, pairThisComputer } from './browser/pair.ts'
export type { Paired, PairFailure } from './browser/pair.ts'
export { pairedTransport } from './transport/paired-transport.ts'
export { relayTransport } from './transport/relay-transport.ts'
export { LOCAL_ADDRESS, answersHere, worthTrying } from './browser/local.ts'
export type { TicketAhead } from './browser/ticket-ahead.ts'
export { ticketAhead } from './browser/ticket-ahead.ts'
export { machineHere } from './browser/here.ts'
