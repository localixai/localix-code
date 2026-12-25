/**
 * The window's new work session given to the parts drawn inside it (`new-work.ts`): the side's
 * list and the phone's drawer read whether it holds something, the new chat's first prompt tells
 * it when its chat exists. Its documents are followed as they change; its unsent words are read
 * as the window draws, which it does as the route moves away from it.
 */
import type { ComponentProps, ReactNode } from 'react'
import { useMemo, useSyncExternalStore } from 'react'

import { PageScope } from '../page/page.tsx'
import type { PageStore } from '../page/store.ts'
import { DeviceKeeper } from '../device/device-keeper.tsx'
import { PageKeeper } from '../web/page-keeper.tsx'
import type { DocsStore } from './docs-store.ts'
import type { NewWork } from './new-work.ts'
import { NEW_CHAT_DRAFT, NEW_WORK, NewWorkContext, adoptNewWork, newWorkHolds } from './new-work.ts'

function NewWorkScope(props: {
  readonly docs: DocsStore
  readonly store: PageStore
  readonly children: ReactNode
}) {
  const { docs, store } = props
  const openDocs = useSyncExternalStore(docs.subscribe, () => docs.get(NEW_WORK).docs)
  const holds = newWorkHolds(store.host.readDraft(NEW_CHAT_DRAFT), docs)
  const value = useMemo<NewWork>(
    () => ({
      holds,
      docs: openDocs,
      launched: (session) => adoptNewWork(docs, session),
      removed: (session) => docs.remove(session),
    }),
    [holds, openDocs, docs],
  )
  return <NewWorkContext.Provider value={value}>{props.children}</NewWorkContext.Provider>
}

/** The window's scope: the page's (`PageScope`), its new work session over its documents, and its
 *  web pages and devices' screens kept in step with them. */
export function WindowScope(
  props: ComponentProps<typeof PageScope> & { readonly docs: DocsStore },
) {
  const { docs, children, ...page } = props
  return (
    <PageScope {...page}>
      <NewWorkScope docs={docs} store={page.store}>
        <PageKeeper docs={docs} />
        <DeviceKeeper docs={docs} />
        {children}
      </NewWorkScope>
    </PageScope>
  )
}
