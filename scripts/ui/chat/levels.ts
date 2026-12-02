//! Reasoning levels in rank order, least first, whatever order an agent lists them in, as the
//! model's menu lists them.
import { nth } from '../shared/nth'

/** A level as an agent names it: its value and its name, either read as a word. */
export interface Level {
  readonly value?: unknown
  readonly name?: unknown
}

const ranks = ['none', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const rankOf = (level: Level): number => {
  for (const word of [level.value, level.name]) {
    const at = ranks.indexOf(String(word ?? '').toLowerCase().replace(/[\s_-]+/g, ''))
    if (at >= 0) return at
  }
  return -1
}

/** `levels` with the ones it knows sorted least to most in the places they held; a level it does
 *  not know (a "Default") keeps its own place. */
export function inRankOrder<L extends Level>(levels: readonly L[]): L[] {
  const known = levels.filter((level) => rankOf(level) >= 0).sort((a, b) => rankOf(a) - rankOf(b))
  let next = 0
  return levels.map((level) => rankOf(level) >= 0 ? nth(known, next++) : level)
}

/** The agent's own word for "no choice made", which the status row does not show. */
export const isDefault = (level: Level | null | undefined): boolean => /^default$/i.test(String(level?.value ?? '')) ||
  /^default$/i.test(String(level?.name ?? ''))
