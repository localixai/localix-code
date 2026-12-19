package ai.localix.code.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.tauri.plugin.Channel
import app.tauri.plugin.JSObject

/**
 * Native Android notifications for waiting agent questions, completed replies, and terminals.
 *
 * Keeps three notification channels (`agent_replies`, `agent_questions`, `terminals`), posts new
 * notices only while the app is in the background, groups notices by chat/thread, automatically
 * cancels notifications whose keys leave the active list, and routes taps back into the app via
 * the registered Tauri channel so the page navigates to the exact chat or terminal. Android 13+
 * notification permission is never requested on cold launch; it is only requested lazily after
 * the first real notice arrives while away.
 */
class Notices(private val activity: Activity) {
  private data class Posted(val id: Int, val group: String)

  private val appContext = activity.applicationContext
  private val manager = NotificationManagerCompat.from(appContext)
  private val knownKeys = HashSet<String>()
  private val posted = LinkedHashMap<String, Posted>()
  private val groupSummaries = HashMap<String, Int>()

  @Volatile private var foreground = true
  @Volatile private var channelsReady = false
  @Volatile private var askedPermission = false
  @Volatile private var pendingPermission = false
  @Volatile private var tapChannel: Channel? = null
  @Volatile private var pendingTap: String? = null

  /** Updates whether the app's main activity is currently in the foreground. */
  fun setForeground(active: Boolean) {
    foreground = active
    if (active && pendingPermission && !askedPermission) {
      pendingPermission = false
      requestPermissionOnce()
    }
  }

  /** Registers the Tauri channel used to emit tapped notification keys to Rust/JS. */
  fun listen(channel: Channel) {
    val queued: String?
    synchronized(this) {
      tapChannel = channel
      queued = pendingTap
      pendingTap = null
    }
    if (queued != null) sendTap(channel, queued)
  }

  /** Releases the channel and in-memory notice tracking when the activity is destroyed. */
  fun detach() {
    synchronized(this) {
      tapChannel = null
      pendingTap = null
      knownKeys.clear()
      posted.clear()
      groupSummaries.clear()
      pendingPermission = false
    }
  }

  /** Checks an activity launch or new intent for a notification tap extra and forwards its key. */
  fun handleIntent(intent: Intent?) {
    val key = intent?.getStringExtra(EXTRA_NOTICE_KEY)?.trim().orEmpty()
    if (key.isEmpty()) return
    intent?.removeExtra(EXTRA_NOTICE_KEY)
    synchronized(this) {
      cancelPostedKey(key)
      val channel = tapChannel
      if (channel != null) {
        sendTap(channel, key)
      } else {
        pendingTap = key
      }
    }
  }

  /**
   * Syncs the system notification tray with the page's active waiting notices, returning whether
   * a tap channel is currently attached.
   */
  fun sync(items: List<NoticeArg>): Boolean {
    synchronized(this) {
      val listening = tapChannel != null
      val nextKeys = items.mapTo(HashSet()) { it.key }
      for (key in posted.keys.toList()) {
        if (key !in nextKeys) cancelPostedKey(key)
      }
      val incoming = items.filter { it.key !in knownKeys }
      knownKeys.clear()
      knownKeys.addAll(nextKeys)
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
      putExtra(EXTRA_NOTICE_KEY, item.key)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val builder = NotificationCompat.Builder(appContext, channelId)
      .setSmallIcon(R.drawable.ic_stat_server)
      .setContentTitle(item.title)
      .setContentText(item.body)
      .setAutoCancel(true)
      .setGroup(group)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setPriority(priorityOf(channelId))
    if (launch != null) {
      builder.setContentIntent(PendingIntent.getActivity(appContext, id, launch, flags))
    }
    runCatching { manager.notify(id, builder.build()) }.onSuccess {
      posted[item.key] = Posted(id, group)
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
    manager.cancel(entry.id)
    val remaining = posted.values.count { it.group == entry.group }
    if (remaining < 2) {
      groupSummaries.remove(entry.group)?.let { manager.cancel(it) }
    }
  }

  private fun sendTap(channel: Channel, key: String) {
    runCatching { channel.send(JSObject().put("key", key)) }
  }

  companion object {
    const val EXTRA_NOTICE_KEY = "ai.localix.code.phone.NOTICE_KEY"
    private const val CHANNEL_REPLIES = "agent_replies"
    private const val CHANNEL_QUESTIONS = "agent_questions"
    private const val CHANNEL_TERMINALS = "terminals"
    private const val GROUP_DEFAULT = "ai.localix.code.NOTICES"
    private const val PERMISSION_REQUEST_CODE = 8
    private const val NOTICE_ID_BASE = 20000
    private const val NOTICE_ID_SPAN = 4096
    private const val SUMMARY_ID_BASE = 30000
    private const val SUMMARY_ID_SPAN = 1024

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
