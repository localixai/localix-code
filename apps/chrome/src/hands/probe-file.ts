/**
 * Where the probe is in the extension: the file the build writes (`vite.config.ts`, by the hands'
 * own build) and `probe-link.ts` puts into a tab. Apart from the link, so the build's config reads
 * it without loading the hands.
 */
export const PROBE_FILE = 'hands/probe.js'
