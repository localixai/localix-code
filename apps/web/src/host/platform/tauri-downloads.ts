/**
 * Streams downloaded remote files straight to the native shell's Downloads folder (Android's
 * `MediaStore.Downloads` via the phone plugin, macOS's `~/Downloads` via app commands) and binds
 * the returned URI/path to Open, Share, and Show in Finder actions.
 */
import type { FileSaver, SavedFile } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'

interface NativeSaved {
  readonly name: string
  readonly uri: string
  readonly mime: string
  readonly place: string
}

export interface TauriSaverOptions {
  /** Command prefix (`plugin:localix-phone|` on Android, empty on macOS). */
  readonly prefix: string
  /** Whether the shell can reveal saved files in a file manager. */
  readonly canReveal: boolean
  /** Whether the shell offers a native Share sheet for saved files. */
  readonly canShare: boolean
  /** Logs failures of post-save actions without throwing into click handlers. */
  readonly warn: (text: string) => void
}

/** Creates a `FileSaver` backed by the shell's streaming download commands. */
export function createTauriFileSaver(options: TauriSaverOptions): FileSaver {
  const call = <T>(name: string, args: Record<string, unknown>): Promise<T> =>
    invoke<T>(`${options.prefix}${name}`, args)
  return {
    begin: async (name, mime, _size) => {
      const id = await call<string>('download_begin', { name, mime })
      return {
        write: async (data) => {
          await call('download_write', { id, data })
        },
        finish: async (): Promise<SavedFile> => {
          const saved = await call<NativeSaved>('download_finish', { id })
          return {
            name: saved.name,
            place: saved.place,
            open: () => {
              void call('download_open', { uri: saved.uri, mime: saved.mime }).catch(
                (error: unknown) => options.warn(`Open download: ${String(error)}`),
              )
            },
            ...(options.canShare
              ? {
                  share: () => {
                    void call('download_share', {
                      uri: saved.uri,
                      mime: saved.mime,
                      name: saved.name,
                    }).catch((error: unknown) => options.warn(`Share download: ${String(error)}`))
                  },
                }
              : {}),
            ...(options.canReveal
              ? {
                  reveal: () => {
                    void call('download_reveal', { uri: saved.uri }).catch((error: unknown) =>
                      options.warn(`Show download: ${String(error)}`),
                    )
                  },
                }
              : {}),
          }
        },
        abort: async () => {
          await call('download_abort', { id })
        },
      }
    },
  }
}
