package expo.modules.fsremind

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import expo.modules.interfaces.permissions.PermissionsResponseListener
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class RingItem : Record {
  @Field val at: String = ""
  @Field val title: String = ""
  @Field val body: String = ""
  @Field val late: String = ""
  @Field val url: String = ""
}

/** `src/native/notifications.ts` is the other side of this: names and answers must match. */
class FsRemindModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** Tapped while the app was already there. */
  private var tapped: String? = null

  override fun definition() = ModuleDefinition {
    Name("FsRemind")
    Events("tapped")

    // What the reminders are called in the system's settings, in the language of the app.
    Function("name") { name: String -> Rings.name(context, name) }

    AsyncFunction("plan") { items: List<RingItem> ->
      Rings.plan(context, items.map { Ring(it.at, it.title, it.body, it.late, it.url) })
      // Versions before this one kept theirs elsewhere, with the names of documents in them, and had a second channel.
      context.deleteSharedPreferences("expo.modules.notifications.SharedPreferencesNotificationsStore")
      NotificationManagerCompat.from(context).deleteNotificationChannel("expo_notifications_fallback_notification_channel")
    }

    // "yes", "ask": the system has not decided, or would ask once more, or "blocked".
    AsyncFunction("permission") { ask: Boolean, promise: Promise ->
      val on = { Rings.shown(context) }
      val permissions = appContext.permissions
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || permissions == null) {
        promise.resolve(if (on()) "yes" else "blocked")
        return@AsyncFunction
      }
      val answer = PermissionsResponseListener { all ->
        val r = all[Manifest.permission.POST_NOTIFICATIONS]
        val given = r?.status == PermissionsStatus.GRANTED
        promise.resolve(if (given && on()) "yes" else if (!given && r?.canAskAgain == true) "ask" else "blocked")
      }
      if (ask) permissions.askForPermissions(answer, Manifest.permission.POST_NOTIFICATIONS) else permissions.getPermissions(answer, Manifest.permission.POST_NOTIFICATIONS)
    }

    // The system's page with the switches of this app's notifications.
    Function("settings") {
      val page =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
      context.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    // The screen of a tapped reminder, once: the one that came while the app was there, or the one that started it.
    Function("opened") {
      val intent = appContext.currentActivity?.intent
      val url = tapped ?: intent?.getStringExtra(Rings.URL)
      tapped = null
      intent?.removeExtra(Rings.URL)
      url
    }

    OnNewIntent { intent ->
      intent.getStringExtra(Rings.URL)?.let {
        tapped = it
        sendEvent("tapped")
      }
    }
  }
}
