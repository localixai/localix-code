/**
 * The kit's motion class.
 *
 * The pages' shared kit (the phone's, the web's), first made for Localix Remote's web client.
 */

/** The turn of an inline disclosure's chevron, on the soft ease written out because the app's
 *  default transition ease is another; none under reduced motion. */
export const CHEVRON_TURN =
  'transition-transform duration-(--duration-normal) ease-(--ease-soft) motion-reduce:transition-none'
