/**
 * Stylesheets are imported for their effect: Vite bundles them into `index.css`.
 */
declare module '*.css'

/** An SVG imported as its text (`?raw`): a mark drawn as a mask in the theme's colour. */
declare module '*.svg?raw' {
  const text: string
  export default text
}
