/**
 * The `owner/name` of a remote on github.com, pure.
 */

const GITHUB_URL = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/

/** `owner/name` of a github.com URL (https or ssh); null for any other. */
export function githubOf(url: string): string | null {
  const match = GITHUB_URL.exec(url.trim())
  return match === null ? null : `${match[1] ?? ''}/${match[2] ?? ''}`
}
