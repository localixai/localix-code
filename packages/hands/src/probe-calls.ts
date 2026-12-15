/**
 * What every host's link to the probe holds the same way: which of the probe's calls change the
 * page, so are never made twice when their outcome is unknown (their document went away while
 * they ran, and they may have done their work before it went), and what the agent is told then.
 */

/** The probe's calls that change the page. */
export const MUTATING: ReadonlySet<string> = new Set(['act', 'keys', 'settled'])

/** What a call that changes the page fails with when its page went away before it answered. */
export const unknownOutcome = (name: string): string =>
  `the page went on to another document while \`${name}\` ran, so whether it took effect is unknown; it is not done again: read the page before acting again`
