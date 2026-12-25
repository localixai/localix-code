package ai.localix.code.phone

import android.os.Build
import android.view.HapticFeedbackConstants as Feedback
import android.view.View

/**
 * The page's touches (the hand's vocabulary, `@localix-code/ui`'s `feel.ts`) played as Android's
 * own feedback, through `View.performHapticFeedback`: the phone's maker tunes each one to its motor, so a tick is a
 * crisp tick of a few milliseconds and never a buzz, and the person's system setting for touch
 * feedback is kept. A raw waveform (a length and a strength per step) is never played: on most
 * motors it is a dull hum. Where an older Android lacks the precise kind, the nearest it has is
 * played. A touch the page names that is not here plays nothing.
 */
object Haptics {
  /** Plays `touch` on `view`, the page's own view. */
  fun play(view: View, touch: String) {
    val kind = kindOf(touch) ?: return
    view.performHapticFeedback(kind)
  }

  /** The feedback each touch is, by its name in `feel.ts`. */
  private fun kindOf(touch: String): Int? =
    when (touch) {
      // Picking one of a few: the lightest tick a segment or a wheel gives.
      "choice" -> since(Build.VERSION_CODES.UPSIDE_DOWN_CAKE, Feedback.SEGMENT_TICK, Feedback.CLOCK_TICK)
      "toggle" -> since(Build.VERSION_CODES.UPSIDE_DOWN_CAKE, Feedback.TOGGLE_ON, Feedback.CONTEXT_CLICK)
      // The one primary action of a screen: a key's firm click.
      "press" -> Feedback.VIRTUAL_KEY
      // One part of a long task is in: lighter than the end of it all.
      "landed" -> Feedback.CONTEXT_CLICK
      "threshold" ->
        since(
          Build.VERSION_CODES.UPSIDE_DOWN_CAKE,
          Feedback.GESTURE_THRESHOLD_ACTIVATE,
          Feedback.CLOCK_TICK,
        )
      "send" -> Feedback.CONTEXT_CLICK
      "reply" -> Feedback.CLOCK_TICK
      "done", "success" -> since(Build.VERSION_CODES.R, Feedback.CONFIRM, Feedback.VIRTUAL_KEY)
      // Android has no warning of its own: the heavier click a long press gives, short of an error.
      "stopped", "ask", "warning" -> Feedback.LONG_PRESS
      "error" -> since(Build.VERSION_CODES.R, Feedback.REJECT, Feedback.LONG_PRESS)
      else -> null
    }

  private fun since(level: Int, newer: Int, older: Int): Int =
    if (Build.VERSION.SDK_INT >= level) newer else older
}
