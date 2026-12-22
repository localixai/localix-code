/**
 * A picture an answer shows. One the web serves is drawn where it stands; one that does not come
 * leaves its own words as a link to where it was to come from. A picture on the computer's disk
 * is not the page's to load, so its words are a link to the file, which opens drawn in a tab.
 * Neither ever shows the browser's mark for a broken picture.
 */
import type { ComponentPropsWithoutRef } from 'react'
import { useState } from 'react'

import { EnlargingPicture } from '../../controls/picture-view.tsx'
import { linkTarget } from '../../lib/linkify.ts'
import { basename } from '../../lib/paths.ts'
import { PathLink } from '../links/path-link.tsx'
import { useMaybeSessionScope } from '../session-context.tsx'

type PictureProps = ComponentPropsWithoutRef<'img'> & { readonly node?: unknown }

/** An address of the web, which a link can lead to; a picture written into the text has none. */
const ON_THE_WEB = /^https?:/i

export function Picture({ node: _node, src, alt = '', ...props }: PictureProps) {
  const inSession = useMaybeSessionScope() !== null
  const [failed, setFailed] = useState<string | null>(null)
  if (typeof src !== 'string' || src === '') return alt
  const file = linkTarget(src)
  if (file !== null) {
    const words = alt === '' ? basename(file) : alt
    return inSession ? (
      <PathLink text={file} label={words}>
        {words}
      </PathLink>
    ) : (
      words
    )
  }
  if (failed !== src)
    return <EnlargingPicture {...props} src={src} alt={alt} onError={() => setFailed(src)} />
  return ON_THE_WEB.test(src) ? <a href={src}>{alt === '' ? src : alt}</a> : alt
}
