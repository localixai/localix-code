/**
 * L2 client view state (docs/STATE.md): the only place that imports zustand (rule S-S1). Stores
 * are made with `defineStore` (`app`, `account`) or `defineChatStore` (`chat`), which register
 * them, so sign-out, an account switch and a chat delete reach every one of them.
 */

export { defineStore } from './define-store.ts'
