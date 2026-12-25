/**
 * What a panel tells the worker once localixd answered it: installed or updated by now, so that the
 * worker, waiting to try it again, need not wait (`machine/worker.ts`).
 */
export const REACHED = 'localixd reached'
