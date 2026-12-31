/**
 * A Chrome tab's key, the one place a key and every word that names one are made: `w` and its
 * number (`w1`), under the prefix its caller's tabs have. A chat of Localix Code calls Chrome with
 * its scope, and there the tabs are keyed under the window's own prefix (the runtime's
 * `CHROME_TAB_PREFIX`, `c:w1`), so the agent reads in Chrome's answers the keys it gives, and
 * nothing between rewrites them; the side panel's own chat and another client have none (`w1`).
 */
import type { CHROME_TAB_PREFIX } from '@localix-code/runtime'

/** What a tab's key starts with: the window's prefix for a scoped chat's tabs, or nothing. */
export type KeyPrefix = '' | typeof CHROME_TAB_PREFIX

/** The key of tab `n` (from 1) under `prefix`. */
export const tabKey = (prefix: KeyPrefix, n: number): string => `${prefix}w${n}`

/** Whether `word` is a tab's key, never a ref (`e12`): with `prefix` or bare, so that a bare key
 *  under a prefix is still taken as a tab and refused by its name. */
export const isTabWord = (word: string, prefix: KeyPrefix): boolean =>
  /^[a-df-z]\d+$/.test(word.startsWith(prefix) ? word.slice(prefix.length) : word)
