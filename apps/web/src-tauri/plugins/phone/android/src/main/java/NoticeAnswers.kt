package ai.localix.code.phone

import android.app.KeyguardManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import app.tauri.plugin.JSObject

/**
 * The buttons on a notice (`WaitingNotice.answers`): Allow and Deny on what an agent may do, each
 * choice of a question it asks, Reply on either that takes words and on a finished chat. A press comes to the receiver with the app still out of sight, goes on to the
 * page as the notice's own press does (`Notices`), and the page answers the chat. All but Deny ask
 * for the phone to be unlocked first: each makes an agent act on the person's computer, and Deny
 * only stops one.
 */
object NoticeAnswers {
  private const val PREFIX = "ai.localix.code.phone."
  const val KEY = PREFIX + "NOTICE_KEY"
  /** The id of an answer kept for the notice (`KeptAnswers`). */
  const val KEPT = PREFIX + "NOTICE_KEPT"
  private const val ANSWER = PREFIX + "NOTICE_ANSWER"
  private const val ASK = PREFIX + "NOTICE_ASK"
  private const val TEXT = PREFIX + "NOTICE_TEXT"
  private const val REPLY = "reply"

  private const val REFUSE = "refuse"
  private const val PICK = "pick"

  /** The most buttons the system draws, and so the span of a notice's own press numbers. */
  private const val MOST = 3

  private data class Button(val answer: String, val label: String, val text: String? = null)

  /** The notice's buttons in their order; an answer the app does not know has none. */
  private fun buttonsOf(item: NoticeArg): List<Button> = item.answers.flatMap { answer ->
    when (answer) {
      "allow" -> listOf(Button(answer, "Allow"))
      REFUSE -> listOf(Button(answer, "Deny"))
      PICK -> item.picks.map { Button(answer, it.label, it.value) }
      REPLY -> listOf(Button(answer, "Reply"))
      else -> emptyList()
    }
  }.take(MOST)

  /** Adds the notice's buttons. */
  fun draw(context: Context, builder: NotificationCompat.Builder, item: NoticeArg, id: Int) {
    buttonsOf(item).forEachIndexed { at, button ->
      val press = Intent(context, NoticeAnswerReceiver::class.java)
        .setAction("$PREFIX${button.answer}")
        .putExtra(KEY, item.key)
        .putExtra(ANSWER, button.answer)
        .putExtra(ASK, item.ask)
        .putExtra(TEXT, button.text)
      val pressed = pending(context, press, id * MOST + at, button.answer)
      val action = NotificationCompat.Action.Builder(0, button.label, pressed)
        .setAuthenticationRequired(button.answer != REFUSE)
        .setAllowGeneratedReplies(false)
      if (button.answer == REPLY) {
        action.addRemoteInput(RemoteInput.Builder(TEXT).setLabel("Message the agent").build())
      }
      builder.addAction(action.build())
    }
  }

  private fun pending(context: Context, press: Intent, number: Int, answer: String): PendingIntent {
    // The system writes the reply's words into the intent; every other one is sealed.
    val change = when {
      answer != REPLY -> PendingIntent.FLAG_IMMUTABLE
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> PendingIntent.FLAG_MUTABLE
      else -> 0
    }
    return PendingIntent.getBroadcast(
      context, number, press, PendingIntent.FLAG_UPDATE_CURRENT or change
    )
  }

  /**
   * Whether `answer`, pressed on Android `sdk` with the phone `locked` or not, may go on at once.
   * From Android 12 the system asks for the unlock before it tells the press (`draw`).
   */
  fun mayAct(sdk: Int, answer: String, locked: Boolean): Boolean {
    return sdk >= Build.VERSION_CODES.S || answer == REFUSE || !locked
  }

  /** The notice an intent is about; null for an intent of anything else. */
  fun keyOf(intent: Intent?): String? = intent?.getStringExtra(KEY)?.trim()?.ifEmpty { null }

  /**
   * What was pressed, as the page reads it (`NoticePress`); null for an intent of anything else.
   * For the receiver's intents alone, which only the app's own notices send.
   */
  fun read(intent: Intent): JSObject? {
    val key = keyOf(intent) ?: return null
    val told = JSObject().put("key", key)
    val answer = intent.getStringExtra(ANSWER) ?: return told
    val written = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(TEXT)
      ?: intent.getCharSequenceExtra(TEXT)
    return told.put("answer", answer)
      .put("ask", intent.getStringExtra(ASK))
      .put("text", written?.toString())
  }

  /** Takes what was pressed off an intent, so the same one is not heard twice. */
  fun clear(intent: Intent) = listOf(KEY, KEPT).forEach(intent::removeExtra)
}

/**
 * Hears a press on a notice's button. One that makes an agent act and was given on a locked phone
 * whose Android does not ask for the unlock itself stays on the notice: its tap opens the app,
 * which Android does only once the phone is unlocked.
 */
class NoticeAnswerReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val told = NoticeAnswers.read(intent) ?: return
    val app = context.applicationContext
    val locked = app.getSystemService(KeyguardManager::class.java)?.isDeviceLocked != false
    if (!NoticeAnswers.mayAct(Build.VERSION.SDK_INT, told.getString("answer"), locked)) {
      return Notices.keepUnsent(app, told)
    }
    if (!Notices.answered(app, told)) return
    // The press lets the app start its service from the background: it stays up while the page
    // links again and the answer goes out.
    KeepAliveService.hold(app, KeepAliveService.ANSWER, KeptWords("Sending your answer"))
    Handler(Looper.getMainLooper()).postDelayed(
      { KeepAliveService.hold(app, KeepAliveService.ANSWER, null) }, SENDING_MS
    )
  }

  private companion object {
    /** A little past the page's own wait for its chat (`notice-answers.ts`). */
    const val SENDING_MS = 32_000L
  }
}
