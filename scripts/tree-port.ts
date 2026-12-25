/**
 * The port a tree's own test server listens on. Several worktrees are tested on one machine, and
 * Playwright takes a server that already answers for its own: on one fixed port a tree's tests ran
 * against another tree's page, and failed or passed for it. A port drawn from the tree's path is
 * the same in every process of a run and another in every tree.
 */
import { createHash } from 'node:crypto'

/** Below the ports a system hands out by itself (32768 and up). */
const FIRST = 20_000
const ROOM = 10_000

/** The port for `use`, a word for the server, in the tree this file is in. */
export const treePort = (use: string): number =>
  FIRST +
  (createHash('sha256')
    .update(`${import.meta.dirname}\0${use}`)
    .digest()
    .readUInt32BE(0) %
    ROOM)
