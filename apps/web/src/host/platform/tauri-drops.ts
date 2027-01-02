/**
 * Files dropped from the Finder with their real places (`computer-files`, the macOS shell's
 * `drop.rs`): the page's drop asks the shell where the files it got are, and the shell reads a
 * dropped file's bytes and a dropped folder's contents for it, and brings the window forward.
 */
import type { ComputerFiles, ComputerPlace, Walked } from '@localix-code/ui'
import { invoke } from '@tauri-apps/api/core'

export const tauriComputerFiles: ComputerFiles = {
  dropped: (names) => invoke<ComputerPlace[]>('dropped', { names }),
  read: (path) => invoke<string>('dropped_read', { path }),
  walk: (path) => invoke<Walked[]>('dropped_walk', { path }),
  takesKeys: () => void invoke('dropped_here'),
}
