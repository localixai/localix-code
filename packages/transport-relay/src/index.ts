/**
 * The link to a machine through the Localix relay, for a page (localixd `docs/link.md`):
 * its formats, its cryptography's port and the browser's implementation of it, the sealed
 * frames, the account's trust log with the page's enrolment into it, and the pairing by a code
 * with this computer's own localixd. The handshake, the
 * transport's state machine and the SDK's transport follow.
 */
export { CryptoError } from './crypto/port.ts'
export type { AgreementKey, Crypto, CryptoFault, SigningKey } from './crypto/port.ts'
export { webCrypto } from './browser/webcrypto.ts'
export { CipherState } from './noise/cipher.ts'
export { FrameError, Opener, Sealer } from './noise/frames.ts'
export type { FrameFault, FrameOptions } from './noise/frames.ts'
export {
  deviceId,
  fingerprint,
  newPairingCode,
  pairingCode,
  pairingInvite,
  pairingKeys,
  proofMessage,
} from './protocol/identity.ts'
export { Conflict, Log } from './trust/log.ts'
export type { ConflictKind, Head, Standing } from './trust/log.ts'
export { readPage } from './trust/page.ts'
export type { Page } from './trust/page.ts'
export { readFrame, writeFrame } from './trust/frames.ts'
export type { Frame, Reason } from './trust/frames.ts'
export { Newcomer, STEP_MS, WHOLE_MS } from './trust/newcomer.ts'
export type {
  NewcomerDevice,
  Out as NewcomerOut,
  Start as NewcomerStart,
} from './trust/newcomer.ts'
export { shownCode } from './trust/sas.ts'
export { Refused, deviceByNoise } from './trust/state.ts'
export type { Device as TrustedDevice, Enrolment, Refusal, State } from './trust/state.ts'
export type { Entry } from './trust/entry.ts'
export { commit, deviceKeys, forgetLog, markConflict, snapshot } from './browser/store.ts'
export type { Commit, DeviceKeys, KeptHead, Scope, Snapshot } from './browser/store.ts'
export { StorageError } from './browser/idb.ts'
export { BadPage, acceptPage, catchUp, nextAfter } from './trust/sync.ts'
export type { Catching } from './trust/sync.ts'
export { enroll } from './browser/enroll.ts'
export type { DevicePlatform, EnrollAsk } from './browser/enroll.ts'
export { syncLog } from './browser/log-sync.ts'
export { RelayError } from './browser/relay.ts'
export type { AccountAsks, Given, Reach } from './browser/relay.ts'
export { sessionAsks } from './browser/session-asks.ts'
export { seenOf, watchQuery } from './browser/computers-seen.ts'
export type { Seen } from './browser/computers-seen.ts'
export type { SessionAsks } from './browser/session-asks.ts'
export { START, stepDevice } from './core/device.ts'
export type {
  Checked,
  Device,
  DeviceEffect,
  DeviceEvent,
  DeviceStage,
  DeviceStep,
  Enrolled,
} from './core/device.ts'
export { HandshakeError } from './noise/ik.ts'
export { BrowserConnection } from './browser/connection.ts'
export type { Delivery, RelayEnd, Target } from './browser/connection.ts'
export { DISCONNECTED, stepConnection } from './core/connection.ts'
export type {
  Connection,
  ConnectionEffect,
  ConnectionEvent,
  ConnectionStage,
  Failure,
} from './core/connection.ts'
export { RETRIES } from './core/failure.ts'
export type { FailureKind } from './core/failure.ts'
export { relayTransport } from './transport/relay-transport.ts'
export { LOCAL_ADDRESS, answersHere } from './browser/local.ts'
export { firstHere, machineHere } from './browser/here.ts'
export type { HereAsk, Knock } from './browser/here.ts'
export { PairError, pairThisComputer } from './browser/pair.ts'
export type { PairAsk, PairFailure } from './browser/pair.ts'
export { pairings, unpin } from './browser/paired.ts'
export type { Paired } from './browser/paired.ts'
export { pairedTransport } from './transport/paired-transport.ts'
export { BrowserDevice } from './browser/device.ts'
export type { Account, DeviceHooks } from './browser/device.ts'
