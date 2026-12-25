/** Stylesheets are imported for their effect: Vite bundles them. */
declare module '*.css'
/** A picture by its address in the bundle. */
declare module '*.webp?url' {
  const address: string
  export default address
}
