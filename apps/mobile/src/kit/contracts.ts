/**
 * The protocol types the parts taken from Localix Remote name (`@localix-remote/acp-contracts`
 * there): a folder's entry and a file's git state, the same shapes localixd's own SDK gives, so
 * the parts read what the daemon answers.
 */
import type { FilesListResult, GitStatusResult } from '@localix-ai/localixd-sdk'

export type FileEntry = FilesListResult['entries'][number]
export type GitFile = GitStatusResult['files'][number]
export type GitState = GitFile['index']
