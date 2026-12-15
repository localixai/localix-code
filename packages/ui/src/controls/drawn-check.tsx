/**
 * The check an act leaves as it is done (a hold that confirmed, a summary dialog), drawn stroke
 * first as it appears (`lx-drawn`: its `pathLength` is 1), in the text's colour. Under Reduce
 * Motion it stands drawn.
 */
export function DrawnCheck({ size = 14 }: { readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        className="lx-drawn"
        d="M3 8.5l3.2 3.2L13 4.8"
        pathLength={1}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
