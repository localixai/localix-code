/**
 * Where an action begins: a document it replaces is noticed from here (`changes.ts`), and what the
 * page announces from here on is the action's (`told.ts`).
 */
import { stay } from './changes'
import { listen } from './told'

/** An action starts. */
export function begin(): void {
  stay()
  listen()
}
