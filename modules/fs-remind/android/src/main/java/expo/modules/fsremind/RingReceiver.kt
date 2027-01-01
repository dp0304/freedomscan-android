package expo.modules.fsremind

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.AtomicFile
import androidx.core.app.AlarmManagerCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.io.File
import java.util.TimeZone

/**
 * Wakes up for the next reminder, and whenever the system has forgotten it or the clock was set: after the phone was
 * switched on, after an update of the app, in another time zone.
 */
class RingReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = Rings.ring(context)
}

/** The reminders to come, in a file of the app: whoever wakes up later has nothing else. */
internal object Rings {
  /** The screen that a tapped reminder opens. */
  const val URL = "fs.remind.url"
  /** Android sorts notifications by channel, and shows its name in the system's settings. */
  private const val CHANNEL = "reminders"
  private const val GREEN = 0xFF2F6112.toInt()

  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "reminders"))

  /** Other reminders than before. None: nothing rings any more. */
  @Synchronized
  fun plan(context: Context, rings: List<Ring>) {
    keep(context, rings)
    ring(context)
  }

  /** Says what is due, and sets the alarm for the next one. */
  @Synchronized
  fun ring(context: Context) {
    val zone = TimeZone.getDefault()
    val now = System.currentTimeMillis()
    val all = runCatching { file(context).openRead().use(::read) }.getOrDefault(emptyList())
    val due = due(all, now, zone)
    // First the file: a reminder that can't be shown must not come again and again.
    if (due.now.isNotEmpty()) keep(context, due.later)
    for (r in due.now) runCatching { show(context, r, now, zone) }

    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val wake = PendingIntent.getBroadcast(context, 0, Intent(context, RingReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val next = due.later.firstOrNull()?.millis(zone)
    when {
      next == null || next == Long.MAX_VALUE -> alarms.cancel(wake)
      // To the minute only where that takes no permission of its own; a few minutes after nine is early enough.
      Build.VERSION.SDK_INT < Build.VERSION_CODES.S -> AlarmManagerCompat.setExactAndAllowWhileIdle(alarms, AlarmManager.RTC_WAKEUP, next, wake)
      else -> AlarmManagerCompat.setAndAllowWhileIdle(alarms, AlarmManager.RTC_WAKEUP, next, wake)
    }
  }

  private fun keep(context: Context, rings: List<Ring>) {
    val file = file(context)
    if (rings.isEmpty()) return file.delete()
    val out = file.startWrite()
    runCatching { write(rings, out) }.onSuccess { file.finishWrite(out) }.onFailure { file.failWrite(out); throw it }
  }

  fun name(context: Context, name: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_DEFAULT))
  }

  /** Neither the app's notifications nor its reminders alone are switched off in the system. */
  fun shown(context: Context): Boolean {
    val all = NotificationManagerCompat.from(context)
    return all.areNotificationsEnabled() && all.getNotificationChannelCompat(CHANNEL)?.importance != NotificationManagerCompat.IMPORTANCE_NONE
  }

  // Without the permission the system shows nothing, and says nothing.
  @SuppressLint("MissingPermission")
  private fun show(context: Context, r: Ring, now: Long, zone: TimeZone) {
    val words = r.wordsAt(now, zone)
    val id = r.hashCode()
    val app = context.packageManager.getLaunchIntentForPackage(context.packageName)?.putExtra(URL, r.url) ?: return
    val note = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.fs_remind)
      .setColor(GREEN)
      .setContentTitle(r.title)
      .setContentText(words)
      .setStyle(NotificationCompat.BigTextStyle().bigText(words))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setContentIntent(PendingIntent.getActivity(context, id, app, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      .setAutoCancel(true)
      .build()
    NotificationManagerCompat.from(context).notify(id, note)
  }
}
