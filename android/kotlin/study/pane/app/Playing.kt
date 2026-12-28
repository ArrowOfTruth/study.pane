package study.pane.app

import android.app.Activity
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import java.io.File
import java.io.IOException
import java.util.function.BiConsumer
import kotlin.concurrent.thread
import kotlin.math.roundToLong
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * What the two ways to play a vid have in common: where it comes from, and how far you got.
 *
 * It plays by itself (VidActivity), or in a window with its wksht (Vid).
 */
internal object Playing {
  /** What's said when the Wi-Fi went. */
  const val COSTS: String =
    "This connection may charge for data, so the vid stopped. It goes on from here on Wi-Fi."

  private const val PIECES = "pieces"

  private fun path(activity: Activity, key: String): String =
    Store.vid(activity, key)?.optString("file").orEmpty()

  /** Gives the copy on this device, or nothing. */
  @JvmStatic
  fun here(activity: Activity, key: String): File? = Store.file(activity, path(activity, key))

  /**
   * Finds where in OneDrive it can be played from, for a while, or what's wrong, in words.
   *
   * Only where that's free.
   */
  @JvmStatic
  fun far(activity: Activity, key: String, then: BiConsumer<String?, String?>) {
    val path = path(activity, key)
    val net = activity.getSystemService(ConnectivityManager::class.java)
    val wrong =
      when {
        path.isEmpty() -> "There's no saved copy of this vid."
        !Drive.signedIn(activity) ->
          "This vid isn't on this device. Sign in to OneDrive in Settings to play it from there, " +
            "or to download it."
        net.activeNetwork == null ->
          "This vid isn't on this device, and there's no connection. Settings can download the " +
            "vids while you have one."
        net.isActiveNetworkMetered ->
          "This vid isn't on this device, and this connection may charge for data. It plays on " +
            "Wi-Fi."
        else -> null
      }
    if (wrong != null) {
      then.accept(null, wrong)
      return
    }
    thread {
      val (address, no) = address(activity, path)
      activity.runOnUiThread {
        when {
          activity.isDestroyed -> Unit
          // it can have changed meanwhile
          address != null && net.isActiveNetworkMetered -> far(activity, key, then)
          else -> then.accept(address, if (address == null) no else null)
        }
      }
    }
  }

  /** Asks OneDrive for the vid's address. Gives that, or what's wrong. */
  private fun address(activity: Activity, path: String): Pair<String?, String> =
    try {
      val item = Lent.seen(activity, path)
      if (item == null) {
        null to "This vid isn't in your OneDrive."
      } else {
        Drive.address(activity, item.optString("id")) to ""
      }
    } catch (e: IOException) {
      null to Sync.plain(e)
    }

  /**
   * Stops a vid that comes from OneDrive when the Wi-Fi goes in the middle of it.
   *
   * The player would go on over the phone's data by itself.
   */
  @JvmStatic
  fun costs(activity: Activity, stop: Runnable): ConnectivityManager.NetworkCallback {
    val callback =
      object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(
          network: Network,
          networkCapabilities: NetworkCapabilities,
        ) {
          if (!Net.free(networkCapabilities)) activity.runOnUiThread(stop)
        }
      }
    activity
      .getSystemService(ConnectivityManager::class.java)
      .registerDefaultNetworkCallback(callback)
    return callback
  }

  /**
   * Keeps how far you got, for the main screen's page to write down.
   *
   * The pieces are those that were played since the last time: [[from, to], ...], in seconds.
   */
  @JvmStatic
  fun told(activity: Activity, key: String, at: Double, length: Double, pieces: JSONArray) {
    val all = waiting(activity, key)
    for (i in 0 until pieces.length()) all.put(pieces.get(i))
    val spot =
      JSONObject()
        .put("at", tenth(at))
        .put("length", tenth(length))
        .put(PIECES, all)
        .put("when", System.currentTimeMillis())
    Store.spot(activity, key, spot.toString())
    MainActivity.poke()
  }

  /** Rounds it. A vid's length isn't a number until the player knows it, and counts as none. */
  private fun tenth(seconds: Double) =
    if (seconds.isNaN()) 0.0 else (seconds * 10).roundToLong() / 10.0

  /** Gives the pieces that aren't written down yet. */
  private fun waiting(activity: Activity, key: String): JSONArray =
    try {
      JSONObject(Store.spot(activity, key)).getJSONArray(PIECES)
    } catch (_: JSONException) {
      JSONArray()
    }
}
