/**
 * Stylesheets are imported for their effect: Vite bundles them, and gives one asked for `?raw` as text.
 */
declare module '*.css'
declare module '*.css?raw' {
  const text: string
  export default text
}
