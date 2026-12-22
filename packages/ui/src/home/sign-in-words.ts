/**
 * What a refused sign-in says, in words a person can act on. The agent's own message reaches the
 * page as it was written for a log: a protocol's lead before it ("Internal error: "), or the name
 * of a variable that is not set, which says nothing of what to do. Any other reason is said as it
 * is. Pure.
 */

const LEAD = /^(?:(?:internal|server|unknown) error|error)\s*:\s*/iu

/** Names of environment variables, one or several, that the agent found unset. */
const UNSET =
  /^((?:[A-Z][A-Z0-9]*_[A-Z0-9_]+)(?:(?:, | or | and )[A-Z][A-Z0-9_]+)*) (?:is|are) not set\b/u

export function plainRefusal(message: string): string {
  const said = message.trim().replace(LEAD, '')
  const unset = UNSET.exec(said)?.[1]
  if (unset !== undefined)
    return (
      `This way takes its key from ${unset} on the computer, and it is not set there. ` +
      'Choose another way, or set it and try again.'
    )
  return said === '' ? message : said
}
