/**
 * What a chat asks, at a glance: the question, and what it is about on one line, the home folder as
 * `~`. For the toast over the window (`follow-events.ts`), which only calls the person over: the
 * whole of what would be allowed is read in the chat, and a long command there says less, not more.
 * Pure.
 */

/** `body` is a notice's words: the question first, then what it is about, a line each. */
export function glanceOf(
  body: string,
  home: string | null,
): { readonly detail: string; readonly glance: string } {
  const [detail = '', about = ''] = body.split('\n').filter((line) => line.trim() !== '')
  return { detail, glance: home === null ? about : about.replaceAll(`${home}/`, '~/') }
}
