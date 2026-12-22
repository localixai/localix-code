/**
 * A web page's name in the head of a phone's sheet: its title and, under it, the site it is of,
 * which says that nothing is encrypted where that is so. A tap turns the two into the address,
 * whole and chosen, to read, copy or type over; Go or a tap elsewhere turns them back. The sheet's
 * Close stays beside it.
 */
import { useState } from 'react'

import { AddressField } from './address-field.tsx'
import { hostOf, openlySent } from './page-address.ts'
import { usePageState } from './page-state.ts'
import { useWebPages } from './web-context.ts'

export function PageHead(props: { readonly id: string; readonly url: string }) {
  const pages = useWebPages()
  const { url, title } = usePageState(pages, props.id, props.url)
  const [editing, setEditing] = useState(false)
  const host = hostOf(url)
  const open = openlySent(url) ? 'Not Encrypted' : ''
  const under = title === '' ? open : [open, host].filter(Boolean).join(' · ')
  if (pages !== null && editing)
    return (
      <AddressField
        url={url}
        go={(where) => pages.go(props.id, where)}
        fresh
        done={() => setEditing(false)}
      />
    )
  return (
    <button
      type="button"
      className="lx-web-name"
      aria-label={`${title || host}, change the address`}
      onClick={() => setEditing(true)}
    >
      <span className="lx-web-title">{title || host}</span>
      {under === '' ? null : <span className="lx-web-host">{under}</span>}
    </button>
  )
}
