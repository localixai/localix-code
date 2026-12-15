/**
 * What the agent reads when Chrome cannot take a tab's picture. Chrome draws only what is on the
 * screen: a window another app covers, minimized or off screen gives no picture, and its own
 * words for that ("image readback failed") tell the agent nothing it can act on.
 */

/** How long Chrome is given to draw a tab for its picture: a window it does not draw (covered,
 *  minimized) may give no frame at all, and the agent's call must not wait for its own limit. */
export const FRAME_MS = 10_000

/** What a picture with no frame within \`FRAME_MS\` fails with. */
export const NO_FRAME = `no frame drawn within ${FRAME_MS / 1000} s`

/** What a picture of the tab fails with while the person looks at another tab of its window:
 *  their screen is theirs, so the tab is not brought back for it. */
export const BEHIND =
  'the person is on another tab now, and their screen is not moved for a picture. Read the page with `interact` with `read` instead, or ask them to come back to it.'

/** What a picture fails with when the tab in front of its window changed while it was taken:
 *  Chrome draws whatever is in front, so it could be the person's own page, and is not given. */
export const MOVED =
  'the person switched tabs while the picture was taken, so it is not given: it could show their own page. Take it again, or read the page with `interact` with `read` instead.'

const UNDRAWN = /image readback failed|readback|not visible|no frame drawn/i

/** The error a screenshot answers with, in words the agent can act on. */
export function shotFailed(chromeSaid: string): Error {
  if (UNDRAWN.test(chromeSaid))
    return new Error(
      "Chrome could not draw the tab: its window is covered, minimized or off screen. Ask the person to bring Chrome's window to the front, or read the page with `interact` with `read` instead.",
    )
  return new Error(`Chrome could not take the picture: ${chromeSaid}`)
}
