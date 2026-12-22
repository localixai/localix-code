/**
 * A web page's state as the ui follows it (`WebPages.follow`): until the platform tells one, the
 * page is loading at the address it was opened at.
 */
import { useEffect, useState } from 'react'

import type { PageState, WebPages } from './web-pages.ts'

const opening = (url: string): PageState => ({
  url,
  title: '',
  loading: true,
  back: false,
  forward: false,
  failed: null,
  epoch: null,
})

/** Page `id`'s state as it changes, opened at `url`; following it opens nothing. */
export function usePageState(pages: WebPages | null, id: string, url: string): PageState {
  const [state, setState] = useState(() => opening(url))
  useEffect(() => pages?.follow(id, setState), [pages, id])
  return state
}
