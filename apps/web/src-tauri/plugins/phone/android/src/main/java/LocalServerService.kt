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
import androidx.core.content.ContextCompat
import app.tauri.plugin.Invoke

/**
 * Keeps the servers this app runs (proot, localixd and the agents, child processes of the app)
 * alive while the app is in the background or the screen is off: a foreground service of the
 * special-use type (a local server has no type of its own, and the data-sync type ends after six
 * hours on Android 15 and later), with a partial wake lock so a turn goes on with the screen off.
 * Its notification says what runs and has Stop, which the Rust side hears through the plugin's
 * pending `waitStop`; the service stops when no holder keeps it (`hold`). A tap on the
 * notification brings the app's own window back, whatever the app's activity is named.
 */
class LocalServerService : Service() {
  private var wake: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == STOP) {
      val waiter = stopWaiter
      stopWaiter = null
      if (waiter != null) {
        waiter.resolve()
      } else {
        synchronized(held) { held.clear() }
        stopSelf()
      }
      return START_NOT_STICKY
    }
    val text = intent?.getStringExtra(TEXT) ?: "Localix server running"
    val notification = notification(text)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(ID, notification)
    }
    // If every holder let go while startForegroundService was in flight, stop cleanly after
    // fulfilling startForeground so Android never throws ForegroundServiceDidNotStartInTimeException.
    if (synchronized(held) { held.isEmpty() }) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (wake == null) {
      val power = getSystemService(PowerManager::class.java)
      wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "localix:server").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    stopWaiter = null
    wake?.let { if (it.isHeld) it.release() }
    wake = null
    super.onDestroy()
  }

  private fun notification(text: String): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, "Servers on this phone", NotificationManager.IMPORTANCE_LOW)
      channel.description = "Shown while a Localix server runs on this phone"
      manager.createNotificationChannel(channel)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val window = packageManager.getLaunchIntentForPackage(packageName)
      ?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val stop = PendingIntent.getService(
      this, 1, Intent(this, LocalServerService::class.java).setAction(STOP), flags
    )
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL)
    } else {
      @Suppress("DEPRECATION") Notification.Builder(this)
    }
    builder
      .setSmallIcon(R.drawable.ic_stat_server)
      .setContentTitle(text)
      .setContentText("Your agents keep working while the app is closed.")
      .setOngoing(true)
      .addAction(Notification.Action.Builder(null, "Stop", stop).build())
    if (window != null) builder.setContentIntent(PendingIntent.getActivity(this, 0, window, flags))
    return builder.build()
  }

  companion object {
    const val TEXT = "text"
    /** The holder of the service: the servers. */
    const val SERVERS = "servers"
    private const val TAG = "LocalServerService"
    private const val STOP = "ai.localix.code.phone.STOP_SERVERS"
    private const val CHANNEL = "servers"
    private const val ID = 7787

    /** The plugin's pending `waitStop`, answered when the person presses Stop. */
    @Volatile var stopWaiter: Invoke? = null

    private val held = LinkedHashMap<String, String>()

    /**
     * Sets what `owner` keeps running (`text`), or that it keeps nothing (`null`). The service
     * runs while any owner keeps something, its notification saying each one's words, and
     * stops when the last one lets go.
     */
    fun hold(context: Context, owner: String, text: String?) {
      val words = synchronized(held) {
        if (text == null) held.remove(owner) else held[owner] = text
        if (held.isEmpty()) null else held.values.joinToString(" · ")
      }
      val service = Intent(context, LocalServerService::class.java)
      if (words == null) {
        context.stopService(service)
      } else {
        service.putExtra(TEXT, words)
        try {
          ContextCompat.startForegroundService(context, service)
        } catch (error: Exception) {
          synchronized(held) { held.remove(owner) }
          // Android 12+ throws ForegroundServiceStartNotAllowedException if a start arrives
          // while backgrounded; log instead of crashing the process.
          Log.w(TAG, "could not start foreground service", error)
        }
      }
    }
  }
}
