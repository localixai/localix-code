/**
 * A program an agent writes, read and run with nothing but what it is given: plain JavaScript, checked whole before its first
 * step, every call waited for where it stands, its time and its end in the hands of whoever runs it. It evaluates the program's
 * tree itself, so it needs no leave to run code from a text, and no name leads out of it to the page it runs in.
 */
export { Refused } from './check.ts'
export type { Fault } from './check.ts'
export { Session, Stop, Unmet } from './session.ts'
export type { Outcome, Ports } from './session.ts'
export { Live, TOLD } from './given.ts'
export type { Reach } from './given.ts'
export { toldOf } from './text.ts'
export { isOfLists } from './values.ts'
export { near } from './words.ts'
