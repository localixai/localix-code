/**
 * The view state's reducer and the state before anything is known, and the words of usage every
 * host shows. Pure: the core and every page apply the same ops by it.
 */
export { apply, applyAll, EMPTY_STATE } from './apply.ts'
export { applyFrame, terminalNames } from './terminal.ts'
export * from './usage.ts'
export type { RouteTitle } from './route-title.ts'
export { allowedActions, routeIn, routeTitle } from './route-title.ts'
