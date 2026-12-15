/**
 * A link's ask as a person meets it (`?dialog=link`, TERM-136): a line of the chat with a link, and
 * the ui's own menu at it, open, as a click on the link opens it (`LinkMenu` of `link-leave.tsx`):
 * the address as a small line with Copy at its end, then where it goes. `inside` is a window that
 * shows web pages of its own; a mail link has one way. Presses go nowhere.
 */
import { LinkMenu } from '@localix-code/ui/catalog'
import { useLayoutEffect, useRef, useState } from 'react'

const none = () => undefined

export function LinkStory(props: { readonly url: string; readonly inside: boolean }) {
  const link = useRef<HTMLAnchorElement>(null)
  const [at, setAt] = useState<DOMRect | null>(null)
  useLayoutEffect(() => setAt([...(link.current?.getClientRects() ?? [])].at(-1) ?? null), [])
  return (
    <div className="catalog-link-story">
      <p>
        The review left one thread open on the save button,{' '}
        <a ref={link} href={props.url}>
          see the comment
        </a>{' '}
        before merging.
      </p>
      {at === null ? null : (
        <LinkMenu
          asked={{ url: props.url, at, inside: props.inside ? none : null, ask: { asked: none } }}
          pick={none}
          copy={none}
        />
      )}
    </div>
  )
}
