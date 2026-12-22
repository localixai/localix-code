package ai.localix.code.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.tauri.plugin.Channel
import app.tauri.plugin.JSObject
import java.lang.ref.WeakReference

/**
 * Native Android notifications for waiting agent questions, completed replies, and terminals.
 *
 * Keeps three notification channels (`agent_replies`, `agent_questions`, `terminals`), posts new
 * notices only while the app is in the background, groups notices by chat/thread, automatically
 * cancels notifications whose keys leave the active list, and routes taps back into the app via
 * the registered Tauri channel so the page navigates to the exact chat or terminal; the answers
 * drawn on a notice (`NoticeAnswers`) go the same way. While the person is away it also shows what
 * the agents do, by the service that keeps the app linked (`KeepAliveService`). Android 13+
 * notification permission is never requested on cold launch; it is only requested lazily after
 * the first real notice arrives while away.
 */
class Notices(private val activity: Activity) {
  private data class Posted(val id: Int, val group: String, val said: String)

  private val appContext = activity.applicationContext
  private val manager = NotificationManagerCompat.from(appContext)
  /** What each notice said when the page last told it, by its key. */
  private val known = HashMap<String, String>()
  private val posted = LinkedHashMap<String, Posted>()
  private val groupSummaries = HashMap<String, Int>()

  @Volatile private var foreground = true
  @Volatile private var channelsReady = false
  @Volatile private var askedPermission = false
  @Volatile private var pendingPermission = false
  @Volatile private var tapChannel: Channel? = null
  @Volatile private var pendingPress: JSObject? = null
  private var work: Work? = null
  private var synced = false

  init {
    current = WeakReference(this)
  }

  /** Updates whether the app's main activity is currently in the foreground. */
  fun setForeground(active: Boolean) {
    foreground = active
    followWork()
    if (active && pendingPermission && !askedPermission) {
      pendingPermission = false
      requestPermissionOnce()
    }
  }

  /** Takes what the agents do now; shown while the person is away. */
  fun working(now: Work?) {
    synchronized(this) { work = now }
    followWork()
  }

  private fun followWork() {
    val now = synchronized(this) { if (foreground) null else work }
    KeepAliveService.work(appContext, now)
  }

  /** Registers the Tauri channel used to emit pressed notices and their answers to Rust/JS. */
  fun listen(channel: Channel) {
    val queued: JSObject?
    synchronized(this) {
      tapChannel = channel
      queued = pendingPress
      pendingPress = null
    }
    if (queued != null) send(channel, queued)
  }

  /** Releases the channel and in-memory notice tracking when the activity is destroyed. */
  fun detach() {
    synchronized(this) {
      tapChannel = null
      pendingPress = null
      work = null
      known.clear()
      posted.clear()
      groupSummaries.clear()
      pendingPermission = false
    }
  }

  /** Checks an activity launch or new intent for a press on a notice and forwards it. */
  fun handleIntent(intent: Intent?) {
    val told = NoticeAnswers.read(intent) ?: return
    intent?.let(NoticeAnswers::clear)
    press(told)
  }

  /** Tells the page what was pressed, or keeps it until the page listens. */
  private fun press(told: JSObject) {
    synchronized(this) {
      val key = told.getString("key")
      cancelPostedKey(key)
      // Answered or not, what the page still tells under this key is news again.
      known.remove(key)
      val channel = tapChannel
      if (channel != null) send(channel, told) else pendingPress = told
    }
  }

  /**
   * Syncs the system notification tray with the page's active waiting notices, returning whether
   * a tap channel is currently attached.
   */
  fun sync(items: List<NoticeArg>): Boolean {
    synchronized(this) {
      val listening = tapChannel != null
      if (!synced) clearEarlier()
      synced = true
      val nextKeys = items.mapTo(HashSet()) { it.key }
      for (key in posted.keys.toList()) {
        if (key !in nextKeys) cancelPostedKey(key)
      }
      val incoming = items.filter { known[it.key] != saidBy(it) }
      known.clear()
      items.forEach { known[it.key] = saidBy(it) }
      if (foreground || incoming.isEmpty()) return listening
      if (!hasPermission()) {
        if (!askedPermission) pendingPermission = true
        return listening
      }
      ensureChannels()
      for (item in incoming) postOne(item)
      return listening
    }
  }

  /**
   * Takes away what an earlier run of the app left in the shade: it no longer says what waits, and
   * the page tells the list anew.
   */
  private fun clearEarlier() {
    val mine = NOTICE_ID_BASE until SUMMARY_ID_BASE + SUMMARY_ID_SPAN
    runCatching { manager.activeNotifications }.getOrNull()
      ?.filter { it.id in mine }
      ?.forEach { manager.cancel(it.id) }
  }

  private fun hasPermission(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
    return ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) ==
      PackageManager.PERMISSION_GRANTED
  }

  private fun requestPermissionOnce() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || askedPermission) return
    if (hasPermission()) return
    askedPermission = true
    activity.runOnUiThread {
      ActivityCompat.requestPermissions(
        activity,
        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
        PERMISSION_REQUEST_CODE,
      )
    }
  }

  private fun ensureChannels() {
    if (channelsReady || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val system = activity.getSystemService(NotificationManager::class.java) ?: return
    val replies = NotificationChannel(
      CHANNEL_REPLIES,
      "Agent replies",
      NotificationManager.IMPORTANCE_DEFAULT,
    ).apply { description = "Finished agent replies while you are away from a chat" }
    val questions = NotificationChannel(
      CHANNEL_QUESTIONS,
      "Agent questions",
      NotificationManager.IMPORTANCE_HIGH,
    ).apply { description = "Questions and access requests waiting for your answer" }
    val terminals = NotificationChannel(
      CHANNEL_TERMINALS,
      "Terminals",
      NotificationManager.IMPORTANCE_DEFAULT,
    ).apply { description = "Terminal prompts, errors and finished commands" }
    system.createNotificationChannels(listOf(replies, questions, terminals))
    channelsReady = true
  }

  @SuppressLint("MissingPermission")
  private fun postOne(item: NoticeArg) {
    val id = posted[item.key]?.id ?: noticeId(item.key)
    val channelId = channelOf(item.category)
    val group = item.group?.takeIf { it.isNotBlank() } ?: GROUP_DEFAULT
    val launch = appContext.packageManager.getLaunchIntentForPackage(appContext.packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      putExtra(NoticeAnswers.KEY, item.key)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val builder = NotificationCompat.Builder(appContext, channelId)
      .setSmallIcon(R.drawable.ic_stat_server)
      .setContentTitle(item.title)
      // Shut, a notice has one line: the question and what it is about on it.
      .setContentText(item.body.replace("\n", " "))
      .setStyle(NotificationCompat.BigTextStyle().bigText(item.body))
      .setAutoCancel(true)
      .setOnlyAlertOnce(true)
      .setGroup(group)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setPriority(priorityOf(channelId))
    if (launch != null) {
      builder.setContentIntent(PendingIntent.getActivity(appContext, id, launch, flags))
    }
    NoticeAnswers.draw(appContext, builder, item, id)
    runCatching { manager.notify(id, builder.build()) }.onSuccess {
      posted[item.key] = Posted(id, group, item.title)
      updateGroupSummary(group, channelId)
    }
  }

  @SuppressLint("MissingPermission")
  private fun updateGroupSummary(group: String, channelId: String) {
    val count = posted.values.count { it.group == group }
    if (count < 2) {
      groupSummaries.remove(group)?.let { manager.cancel(it) }
      return
    }
    val summaryId = groupSummaries.getOrPut(group) { summaryId(group) }
    val summary = NotificationCompat.Builder(appContext, channelId)
      .setSmallIcon(R.drawable.ic_stat_server)
      .setContentTitle("Localix Code")
      .setContentText("$count notifications")
      .setGroup(group)
      .setGroupSummary(true)
      .setAutoCancel(true)
      .build()
    runCatching { manager.notify(summaryId, summary) }
  }

  private fun cancelPostedKey(key: String) {
    val entry = posted.remove(key) ?: return
    settle(appContext, entry.id, entry.said)
    val remaining = posted.values.count { it.group == entry.group }
    if (remaining < 2) {
      groupSummaries.remove(entry.group)?.let { manager.cancel(it) }
    }
  }

  private fun send(channel: Channel, told: JSObject) {
    runCatching { channel.send(told) }
  }

  companion object {
    /** The notices of the app's window, while there is one. */
    @Volatile private var current = WeakReference<Notices>(null)

    /**
     * An answer given on a notice: the page's, or, with no window, kept on the notice itself.
     * Whether a page took it.
     */
    fun answered(context: Context, told: JSObject): Boolean {
      val live = current.get()?.takeIf { it.tapChannel != null }
      if (live != null) live.press(told) else keepUnsent(context, told)
      return live != null
    }

    private const val CHANNEL_REPLIES = "agent_replies"
    private const val CHANNEL_QUESTIONS = "agent_questions"
    private const val CHANNEL_TERMINALS = "terminals"
    private const val GROUP_DEFAULT = "ai.localix.code.NOTICES"
    private const val PERMISSION_REQUEST_CODE = 8
    private const val NOTICE_ID_BASE = 20000
    private const val NOTICE_ID_SPAN = 4096
    private const val SUMMARY_ID_BASE = 30000
    private const val SUMMARY_ID_SPAN = 1024

    /** What a notice says: a change of any of it makes it news. */
    private fun saidBy(item: NoticeArg): String =
      listOf(item.title, item.body, item.ask.orEmpty(), item.answers.joinToString()).joinToString("\t")

    /**
     * Takes notice `id` away. One the person replied on stays up by the system's rule until it is
     * posted again, so it is posted once more, quietly, to go by itself.
     */
    @SuppressLint("MissingPermission")
    private fun settle(context: Context, id: Int, title: String) {
      val manager = NotificationManagerCompat.from(context)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        val replied = manager.activeNotifications.any { it.id == id && it.notification.flags and REPLIED != 0 }
        if (replied) {
          val last = NotificationCompat.Builder(context, CHANNEL_REPLIES)
            .setSmallIcon(R.drawable.ic_stat_server)
            .setContentTitle(title)
            .setSilent(true)
            .setTimeoutAfter(1)
          runCatching { manager.notify(id, last.build()) }
        }
      }
      manager.cancel(id)
    }

    /**
     * An answer that came with no window of the app to take it (Android closed the app): the notice
     * says so, and a tap on it opens the app, which then sends it.
     */
    @SuppressLint("MissingPermission")
    private fun keepUnsent(context: Context, told: JSObject) {
      val key = told.getString("key")
      val id = noticeId(key)
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
      launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      val open = PendingIntent.getActivity(
        context, id, NoticeAnswers.carry(launch, told),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      val kept = NotificationCompat.Builder(context, CHANNEL_QUESTIONS)
        .setSmallIcon(R.drawable.ic_stat_server)
        .setContentTitle("Your answer was not sent")
        .setContentText("Tap to open Localix Code and send it.")
        .setContentIntent(open)
        .setAutoCancel(true)
      runCatching { NotificationManagerCompat.from(context).notify(id, kept.build()) }
    }

    /** `Notification.FLAG_LIFETIME_EXTENDED_BY_DIRECT_REPLY` (Android 15). */
    private const val REPLIED = 0x00010000

    private fun noticeId(key: String): Int =
      NOTICE_ID_BASE + ((key.hashCode() and 0x7fffffff) % NOTICE_ID_SPAN)

    private fun summaryId(group: String): Int =
      SUMMARY_ID_BASE + ((group.hashCode() and 0x7fffffff) % SUMMARY_ID_SPAN)

    private fun channelOf(category: String?): String = when (category) {
      "ask", "access" -> CHANNEL_QUESTIONS
      "terminal", "error" -> CHANNEL_TERMINALS
      else -> CHANNEL_REPLIES
    }

    private fun priorityOf(channelId: String): Int = when (channelId) {
      CHANNEL_QUESTIONS -> NotificationCompat.PRIORITY_HIGH
      else -> NotificationCompat.PRIORITY_DEFAULT
    }
  }
}
