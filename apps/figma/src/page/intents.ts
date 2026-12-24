/**
 * What Figma's page answers its own way over the shared page intents (the runtime's `pageIntents`):
 * a chip of the selection is read as its layers' outline and shows them in the file when pressed,
 * Open Folder… is the ui's own dialog, a file is attached with the browser's chooser, and a page
 * that comes up opens the chat it was kept on.
 */
import type { ContextRef, Route, ViewId } from '@localix-code/contracts'
import type { HostIntents, Log, PageIntentDeps } from '@localix-code/runtime'
import { attachAnswers, pageIntents, pageReaders } from '@localix-code/runtime'
import { pickFiles } from '@localix-code/ui/pick-files'

import type { Selection } from '../bridge.ts'
import { copy } from './copying.ts'
import type { PluginPort } from './plugin-port.ts'

/** The selection as the message's context: a chip that names the layers by their ids. */
export const refOf = ({ ids, label }: Selection): ContextRef => ({
  kind: 'view',
  at: ids.join(' '),
  label,
})

const idsOf = (at: string): readonly string[] => at.split(' ').filter((id) => id !== '')

const readers = (plugin: PluginPort) => ({
  view: (at: string): Promise<string> => plugin.ask('outline', { of: idsOf(at) }),
})

export const figmaReaders = (plugin: PluginPort, log: Log) => pageReaders(log, readers(plugin))

export function figmaIntents(
  deps: Omit<PageIntentDeps, 'readers' | 'own' | 'copy' | 'actions'>,
  parts: {
    readonly plugin: PluginPort
    readonly openFolder: () => void
    /** Where the page stands as it comes up. */
    readonly route: () => Route
  },
  view: ViewId,
): HostIntents {
  const { plugin, openFolder, route } = parts
  const { post, log, request } = deps
  return pageIntents(
    {
      ...deps,
      readers: readers(plugin),
      copy,
      own: () => ({
        ready: () => deps.feed({ kind: 'view.opened', view, route: route() }),
        'folder.open': openFolder,
        'ref.show': (_view, { ref }) => {
          if ('at' in ref) plugin.post({ type: 'show', ids: idsOf(ref.at) })
        },
        ...attachAnswers({
          request,
          post,
          log,
          pick: pickFiles,
          said: (text) => post({ type: 'said', text }),
        }),
      }),
    },
    view,
  )
}
