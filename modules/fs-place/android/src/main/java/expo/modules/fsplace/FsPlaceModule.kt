package expo.modules.fsplace

import android.annotation.SuppressLint
import android.content.Context
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.core.location.LocationCompat
import androidx.core.location.LocationManagerCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * Where the phone is, from the system itself. The usual library asks a closed one of Google's instead, which phones
 * without Google's services don't have.
 *
 * This only asks and passes on. Which answer to believe is decided in `src/lib/pictures/position.ts`; `src/native/position.ts`
 * is the other side: names and answers must match.
 */
class FsPlaceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val manager: LocationManager
    get() = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager

  /** A source that was asked and has not answered. `look`: the search it belongs to. */
  private class Question(val look: Int, val promise: Promise, val signal: CancellationSignal = CancellationSignal())
  private val open: MutableSet<Question> = ConcurrentHashMap.newKeySet()

  /** Once, whoever comes first: the source, or the end of the search. */
  private fun answer(q: Question, found: Location?) {
    if (open.remove(q)) q.promise.resolve(found?.let(::fix))
  }

  private fun end(which: (Question) -> Boolean) {
    for (q in open.filter(which)) {
      q.signal.cancel()
      answer(q, null)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FsPlace")

    // The switch of the whole phone.
    Function("enabled") { LocationManagerCompat.isLocationEnabled(manager) }

    Function("sources") { SOURCES.filter(manager::isProviderEnabled) }

    // What the phone found out last, for whichever app.
    AsyncFunction("known") { manager.getProviders(true).mapNotNull(::last).map(::fix) }

    // One position from one source, measured now; null when it has none, or the search was ended meanwhile.
    AsyncFunction("ask") { look: Int, source: String, promise: Promise -> ask(Question(look, promise), source) }

    Function("stop") { look: Int -> end { it.look == look } }

    // The address, in the language of the app (which need not be that of the phone), from whatever service the phone has
    // for it. Null without one, without a network, and where there is no address.
    AsyncFunction("address") { lat: Double, lon: Double, language: String, promise: Promise ->
      if (!Geocoder.isPresent()) {
        promise.resolve(null)
        return@AsyncFunction
      }
      val service = Geocoder(context, Locale.forLanguageTag(language))
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        service.getFromLocation(
          lat, lon, 1,
          object : Geocoder.GeocodeListener {
            override fun onGeocode(found: MutableList<Address>) = promise.resolve(found.firstOrNull()?.let(::address))
            override fun onError(message: String?) = promise.resolve(null)
          },
        )
      } else {
        // Waits for the network, for a minute if need be: not on the thread that all modules share.
        thread {
          @Suppress("DEPRECATION")
          val found = runCatching { service.getFromLocation(lat, lon, 1) }.getOrNull()
          promise.resolve(found?.firstOrNull()?.let(::address))
        }
      }
    }

    // Nothing runs on behind the app.
    OnActivityEntersBackground { end { true } }
    OnDestroy { end { true } }
  }

  // Without the permission for a source (satellites, when only "approximate" was given on an older phone) that source has nothing to say.
  @SuppressLint("MissingPermission")
  private fun last(source: String): Location? = runCatching { manager.getLastKnownLocation(source) }.getOrNull()

  @SuppressLint("MissingPermission")
  private fun ask(q: Question, source: String) {
    open.add(q)
    runCatching {
      LocationManagerCompat.getCurrentLocation(manager, source, q.signal, ContextCompat.getMainExecutor(context)) { answer(q, it) }
    }.onFailure { answer(q, null) }
  }

  private companion object {
    /** The system's own mixture of all it has, the satellites, and masts with Wi-Fi around. */
    val SOURCES = listOfNotNull(
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) LocationManager.FUSED_PROVIDER else null,
      LocationManager.GPS_PROVIDER,
      LocationManager.NETWORK_PROVIDER,
    )

    fun fix(l: Location): Map<String, Any?> = mapOf(
      "lat" to l.latitude,
      "lon" to l.longitude,
      "accuracy" to if (l.hasAccuracy()) l.accuracy.toDouble() else null,
      // Above the sea, where the phone knows that: what satellites measure is tens of metres off it.
      "altitude" to if (LocationCompat.hasMslAltitude(l)) LocationCompat.getMslAltitudeMeters(l) else if (l.hasAltitude()) l.altitude else null,
      // By the clock that only runs forward: the one on the wall may have been set meanwhile.
      "at" to (System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000).toDouble(),
    )

    fun address(a: Address): Map<String, Any?> = mapOf(
      "adminArea" to a.adminArea,
      "subAdminArea" to a.subAdminArea,
      "locality" to a.locality,
      "subLocality" to a.subLocality,
      "thoroughfare" to a.thoroughfare,
      "subThoroughfare" to a.subThoroughfare,
      "featureName" to a.featureName,
      "lines" to (0..a.maxAddressLineIndex).mapNotNull(a::getAddressLine),
    )
  }
}
