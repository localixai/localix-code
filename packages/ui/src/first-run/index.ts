/**
 * The ways to a machine before a window has one (TERM-120, TERM-122), on every host: the first
 * screen and its steps (a server of this device where the host runs one, how a computer joins
 * the account, the install), also a new chat's with no machine, and an account whose machines
 * are all off. A host shows the places it has; one with no server of its own shows none of those.
 */
export { FirstHint, FirstHow, FirstMore, FirstPage, FirstStarting } from './first-parts.tsx'
export { FirstLook, FirstScreen } from './first-screen.tsx'
export type { FirstScreenProps, OnThisPhone } from './first-screen.tsx'
export type { FirstStep } from './first-steps.tsx'
export { InstallFirst } from './install-first.tsx'
