/**
 * The servers a device runs for itself (TERM-120), as the ui draws them for a host that has them
 * (the shell's `servers` capability, the app on Android now): adding one, its sheet, its keys, the
 * agents it may still take, the cover over a chat whose server stands stopped, and their words. A
 * host without them shows none.
 */
export { AddPlaces, AddServer } from './add-server.tsx'
export type { AddPlace, AddServerProps } from './add-server.tsx'
export type { AgentMarks } from './server-new.tsx'
export { PhoneAgentsOffer } from './agents-offer.tsx'
export { ServerKeys } from './server-keys.tsx'
export { ServerActs, ServerPower, ServerState, useServer } from './server-own.tsx'
export { ServerSheet } from './server-sheet.tsx'
export type { ServerSheetProps } from './server-sheet.tsx'
export type { AgentNames } from './server-versions.tsx'
export { StoppedCover } from './server-stopped.tsx'
export { cueOf, statusOf } from './server-words.ts'
