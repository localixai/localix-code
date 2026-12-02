//! A style sheet a script takes into its bundle as text (`with {type: "text"}`).

declare module '*.css' {
  const sheet: string
  export default sheet
}
