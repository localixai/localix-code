/**
 * Why a registry agent cannot be installed here, in words a person reads: the daemon's reason
 * (`RegistryAgentView.unavailable`, written for its log and CLI) said plainly, with every fact it
 * holds kept (which build, what is missing). A reason it gives in other words is said as it is.
 * Pure.
 */

/** The daemon's lead before its reason: "<id> cannot be installed here: ". */
const LEAD = /^\S+ cannot be installed here: /

/** Its known reasons, each said plainly; `$1` is the build's platform where it names one. */
const PLAIN: readonly (readonly [RegExp, string])[] = [
  [
    /^its (\S+) build has no checksum, so it is not used, and no npm package$/,
    'its build for this computer ($1) has no checksum to verify it, and it has no npm package.',
  ],
  [/^it has no build for (\S+), and no npm package$/, 'it has no build for $1 and no npm package.'],
  [
    /^it has no musl build, and a glibc build may not run here, and no npm package$/,
    'its only build for this computer may not run here, and it has no npm package.',
  ],
]

/** The daemon's words for an agent that comes only as a Python package. */
const PYTHON = / is only a Python package run by uvx/

/** The same in a few words, for a row under a heading that says what to do about it. */
export const shortWhy = (unavailable: string): string =>
  PYTHON.test(unavailable)
    ? 'Comes as a Python package'
    : LEAD.test(unavailable)
      ? 'No build that can be verified here'
      : unavailable

export function plainWhy(unavailable: string): string {
  if (PYTHON.test(unavailable)) {
    return (
      'Can’t be installed for you: it comes only as a Python package whose dependencies are ' +
      'not pinned. Install it yourself, then add it by command.'
    )
  }
  if (!LEAD.test(unavailable)) return unavailable
  const reason = unavailable.replace(LEAD, '')
  const plain = PLAIN.find(([form]) => form.test(reason))
  return `Can’t be installed here: ${plain ? reason.replace(plain[0], plain[1]) : `${reason}.`}`
}
