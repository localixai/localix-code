package ai.localix.code.servers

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
import app.tauri.annotation.InvokeArg
import app.tauri.plugin.Channel
import app.tauri.plugin.JSObject

/** What the service's notice says, and whether it offers Stop. */
@InvokeArg
data class KeptWords(var text: String = "", var detail: String = "", var stop: Boolean = false)

/**
 * Keeps the servers of this app running while the person is elsewhere (proot, localixd and the
 * agents, child processes of the app), with a partial wake lock, so a turn goes on with the screen
 * off. What its notification says, and whether it offers Stop, is the Rust side's, which hears each
 * press (`stops`) and lets the service go once nothing runs.
 *
 * A foreground service of the special-use type: running a server has no type of its own, and the
 * data-sync type ends after six hours on Android 15 and later. A tap on the notification brings the
 * app's window back.
 */
class ServerService : Service() {
  private var wake: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == STOP) {
      stops?.send(JSObject())
      // A press on a notice that outlived what it was about started the service for nothing.
      if (words == null) stopSelf(startId)
      return START_NOT_STICKY
    }
    val now = words
    val notice = notice(now ?: KeptWords())
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(ID, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(ID, notice)
    }
    // Let go while the start was on its way: Android still wants `startForeground`, and then its end.
    if (now == null) stopSelf(startId) else stayAwake()
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    wake?.let { if (it.isHeld) it.release() }
    wake = null
    super.onDestroy()
  }

  private fun stayAwake() {
    if (wake != null) return
    val power = getSystemService(PowerManager::class.java)
    wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "localix:server").apply {
      setReferenceCounted(false)
      acquire()
    }
  }

  private fun notice(now: KeptWords): Notification {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel =
        NotificationChannel(CHANNEL, "Server on this phone", NotificationManager.IMPORTANCE_LOW)
      channel.description = "Shown while a server runs on this phone"
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
    val built = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_localix_server)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentTitle(now.text)
      .setContentText(now.detail)
    val window = packageManager.getLaunchIntentForPackage(packageName)
      ?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (window != null) built.setContentIntent(PendingIntent.getActivity(this, 0, window, FLAGS))
    if (now.stop) {
      val stop = Intent(this, ServerService::class.java).setAction(STOP)
      built.addAction(0, "Stop", PendingIntent.getService(this, 1, stop, FLAGS))
    }
    return built.build()
  }

  companion object {
    private const val TAG = "ServerService"
    private const val STOP = "ai.localix.code.STOP_SERVERS"
    private const val CHANNEL = "servers"
    private const val ID = 7788
    private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    /**
     * Where each press of Stop is told. It is the Rust side's, given before any server is kept and
     * good as long as the app's process lives: the service and the activity come and go and never
     * drop it, or the next Stop would reach nobody.
     */
    @Volatile var stops: Channel? = null

    /** What the service says now; none while nothing keeps it. */
    @Volatile private var words: KeptWords? = null

    /** Keeps the service on with the words `now`, or lets it go with none. */
    fun keep(context: Context, now: KeptWords?) {
      if (words == now) return
      words = now
      if (now == null) context.stopService(Intent(context, ServerService::class.java))
      else again(context)
    }

    /** Shows what the service says anew, while it says anything. */
    fun again(context: Context) {
      if (words == null) return
      try {
        ContextCompat.startForegroundService(context, Intent(context, ServerService::class.java))
      } catch (error: IllegalStateException) {
        // Android 12 and later lets no app start one from the background; the next word tries again.
        words = null
        Log.w(TAG, "could not keep the servers running", error)
      }
    }
  }
}
