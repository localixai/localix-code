/**
 * An act on a server of this phone: what it did shows in the server's own state, which the phone
 * tells; one the phone refused is said, since nothing of that state would say it.
 */
import { showToast } from '../toast/store.ts'
import { whyOf } from './server-words.ts'

export const attempt = (act: Promise<void>): void =>
  void act.catch((error: unknown) => showToast(whyOf(error), 'error'))
