package ai.localix.code.phone

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import app.tauri.plugin.Invoke

/** What the agents do now, as the page tells it (`WorkNow`). */
data class Work(val title: String, val detail: String, val done: Int, val all: Int)

/**
 * Keeps the app running while the person is elsewhere, for one of two reasons, with one
 * notification that says which:
 *
 *  - the servers this app runs (proot, localixd and the agents, child processes of the app): kept
 *    with a partial wake lock, so a turn goes on with the screen off. The notification has Stop,
 *    which the Rust side hears through the plugin's pending `waitStop`;
 *  - an agent at work on any computer (`Work`): without the service Android freezes the app
 *    seconds after it leaves the screen, the link dies, and what the agent asks is not heard. Its
 *    notification is the system's live one where there is such (Android 16): the chat's title, the
 *    step of its plan, the steps done. No wake lock: a message from the computer wakes the phone.
 *
 * A foreground service of the special-use type (neither has a type of its own, and the data-sync
 * type ends after six hours on Android 15 and later). It stops when nothing keeps it. A tap on the
 * notification brings the app's own window back, whatever the app's activity is named.
 */
class KeepAliveService : Service() {
  private var wake: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == STOP) {
      val waiter = stopWaiter
      stopWaiter = null
      if (waiter != null) waiter.resolve() else hold(this, SERVERS, null)
      return START_NOT_STICKY
    }
    val kept = kept()
    val notification = when {
      kept.work != null -> workNotice(kept.work)
      kept.servers -> serverNotice(kept.words)
      else -> workNotice(Work(kept.words, "", 0, 0))
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(ID, notification)
    }
    // If every holder let go while startForegroundService was in flight, stop cleanly after
    // fulfilling startForeground so Android never throws ForegroundServiceDidNotStartInTimeException.
    if (kept.none) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    holdAwake(kept.servers)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    stopWaiter = null
    holdAwake(false)
    super.onDestroy()
  }

  private fun holdAwake(on: Boolean) {
    if (!on) {
      wake?.let { if (it.isHeld) it.release() }
      wake = null
    } else if (wake == null) {
      val power = getSystemService(PowerManager::class.java)
      wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "localix:server").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
  }

  private fun builder(channel: String, name: String, about: String): NotificationCompat.Builder {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val made = NotificationChannel(channel, name, NotificationManager.IMPORTANCE_LOW)
      made.description = about
      getSystemService(NotificationManager::class.java).createNotificationChannel(made)
    }
    val built = NotificationCompat.Builder(this, channel)
      .setSmallIcon(R.drawable.ic_stat_server)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
    val window = packageManager.getLaunchIntentForPackage(packageName)
      ?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (window != null) built.setContentIntent(PendingIntent.getActivity(this, 0, window, FLAGS))
    return built
  }

  private fun serverNotice(words: String): Notification {
    val stop = PendingIntent.getService(
      this, 1, Intent(this, KeepAliveService::class.java).setAction(STOP), FLAGS
    )
    return builder(CHANNEL, "Servers on this phone", "Shown while a Localix server runs on this phone")
      .setContentTitle(words)
      .setContentText("Your agents keep working while the app is closed.")
      .addAction(0, "Stop", stop)
      .build()
  }

  private fun workNotice(work: Work): Notification {
    val built = builder(WORK_CHANNEL, "Agents at work", "Shown while an agent works and the app is not open")
      .setContentTitle(work.title)
      .setContentText(work.detail)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setRequestPromotedOngoing(true)
    if (work.all > 0) {
      built.setShortCriticalText("${work.done}/${work.all}")
      val style = NotificationCompat.ProgressStyle().setProgress(work.done)
      repeat(work.all) { style.addProgressSegment(NotificationCompat.ProgressStyle.Segment(1)) }
      built.setStyle(style)
    } else {
      built.setStyle(NotificationCompat.ProgressStyle().setProgressIndeterminate(true))
    }
    return built.build()
  }

  /** What keeps the service, read at once. */
  private class Kept(val words: String, val servers: Boolean, val work: Work?) {
    val none get() = work == null && words.isEmpty()
  }

  companion object {
    /** The holder of the service: the servers. */
    const val SERVERS = "servers"
    /** The holder of the service: an answer given on a notice, on its way to its chat. */
    const val ANSWER = "answer"
    private const val TAG = "KeepAliveService"
    private const val STOP = "ai.localix.code.phone.STOP_SERVERS"
    private const val CHANNEL = "servers"
    private const val WORK_CHANNEL = "agents_work"
    private const val ID = 7787
    private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    /** The plugin's pending `waitStop`, answered when the person presses Stop. */
    @Volatile var stopWaiter: Invoke? = null

    private val held = LinkedHashMap<String, String>()
    private var working: Work? = null

    private fun kept(): Kept = synchronized(held) {
      Kept(held.values.joinToString(" · "), held.containsKey(SERVERS), working)
    }

    /** Sets what `owner` keeps running, in words, or that it keeps nothing (`null`). */
    fun hold(context: Context, owner: String, text: String?) {
      val changed = synchronized(held) {
        if (text == null) held.remove(owner) != null else held.put(owner, text) != text
      }
      if (changed && !follow(context)) synchronized(held) { held.remove(owner) }
    }

    /** Sets what the agents do while the person is away, or that nothing of theirs is waited for. */
    fun work(context: Context, now: Work?) {
      val changed = synchronized(held) {
        val before = working
        working = now
        before != now
      }
      if (changed && !follow(context)) synchronized(held) { working = null }
    }

    /**
     * Brings the service to what keeps it now: on, its notification anew, or off. False when the
     * system does not let it start (Android 12 and later, from the background).
     */
    private fun follow(context: Context): Boolean {
      val service = Intent(context, KeepAliveService::class.java)
      if (kept().none) {
        context.stopService(service)
        return true
      }
      return try {
        ContextCompat.startForegroundService(context, service)
        true
      } catch (error: Exception) {
        Log.w(TAG, "could not start foreground service", error)
        false
      }
    }
  }
}
