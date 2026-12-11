/**
 * One of the app's pages (the plan usage, the agents, localixd) as a tab of the centre: the page
 * the chat's panels show, here a document like a file, so nothing lies over the workspace. Its
 * links to another page open that page's tab.
 */
import { AppPageBody } from '../home/app-page.tsx'
import type { PageStore } from '../page/store.ts'
import type { AppPage } from '../slots.tsx'
import { usePageSnapshot } from './snapshot.ts'

export function PageDoc(props: {
  readonly store: PageStore
  readonly page: AppPage
  readonly open: (page: AppPage) => void
}) {
  const { view } = usePageSnapshot(props.store)
  return (
    <div className="lx-page-doc absolute inset-0 overflow-y-auto">
      <div className="lx-page-doc-body">
        <AppPageBody page={props.page} state={view} go={props.open} />
      </div>
    </div>
  )
}
