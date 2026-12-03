//! A web link in the chat, clicked (an answer's link, any http or https address): its address is
//! handed to the window, which opens it where the person's Open links setting says, or asks,
//! as a terminal's link is. The chat's own page goes nowhere, so a link left to the page would do
//! nothing. Other links (a path the chat opens itself, an anchor) are the page's, and so is a
//! click a handler of the chat already took.

/** The web address `target` is a link to, when it is inside one. */
function webAddressOf(target: EventTarget | null): string | null {
  const element = target && 'closest' in target ? (target as Element) : null
  const link = element?.closest('a[href]')
  const href = link?.getAttribute('href') ?? ''
  return /^https?:\/\//i.test(href) ? href : null
}

/** Hands every web link clicked in `doc` to `follow`, the page kept where it is. */
export function followWebLinks(doc: Document, follow: (url: string) => void): void {
  doc.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return
    const url = webAddressOf(event.target)
    if (url === null) return
    event.preventDefault()
    follow(url)
  })
}
