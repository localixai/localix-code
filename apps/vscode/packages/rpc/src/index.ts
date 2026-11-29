/**
 * JSON-RPC 2.0 over lines, sans I/O: a framer for text cut anywhere, and a peer that gives ids,
 * correlates answers with the requests they settle and parses every line into a closed union.
 */
export type { FrameBuffer, Framed } from './frame.ts'
export { EMPTY_BUFFER, frame, MAX_LINE } from './frame.ts'
export type { Incoming, Peer, Pending, RequestId, RpcError } from './peer.ts'
export {
  createPeer,
  failure,
  forgetPending,
  INCOMING_KINDS,
  notification,
  receive,
  request,
  result,
} from './peer.ts'
