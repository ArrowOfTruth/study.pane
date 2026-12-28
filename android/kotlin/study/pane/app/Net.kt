package study.pane.app

import android.app.job.JobInfo
import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import java.io.IOException
import java.time.YearMonth

/**
 * Which connections this device syncs over.
 *
 * Yours to choose in Settings: mobile data too, or only what's free. The books and vids you chose
 * to keep on this device, and a vid that plays from OneDrive, wait for Wi-Fi either way, and so
 * does everything while roaming (the user's choice, 2026.12.27). Nothing else has an exception.
 *
 * Everything the app fetches or sends asks here first, each time, since the Wi-Fi can go in the
 * middle of a sync.
 */
internal object Net {
  private const val MOBILE = "mobile"
  private const val MONTH = "month"
  private const val USED = "used"

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences("sync", Context.MODE_PRIVATE)

  private fun connections(context: Context): ConnectivityManager =
    context.getSystemService(ConnectivityManager::class.java)

  /** Says whether it syncs over mobile data too. */
  @JvmStatic fun mobile(context: Context): Boolean = saved(context).getBoolean(MOBILE, true)

  /** Keeps that choice. */
  @JvmStatic
  fun mobile(context: Context, on: Boolean) {
    saved(context).edit().putBoolean(MOBILE, on).commit()
    Sync.over(context)
  }

  /** Says whether nobody charges for this one. */
  @JvmStatic
  fun free(can: NetworkCapabilities): Boolean =
    can.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ||
      can.hasCapability(NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED)

  /**
   * Gives the connection to use now, if this may go over it.
   *
   * What's opened on it stays on it: it ends with it, and never goes on over another.
   */
  @JvmStatic
  @Throws(IOException::class)
  fun use(context: Context, large: Boolean): Network {
    val network = connections(context).activeNetwork ?: throw Drive.offline()
    stay(context, network, large)
    return network
  }

  /** Ends something long when that connection is gone, or isn't one to use by now. */
  @JvmStatic
  @Throws(IOException::class)
  fun stay(context: Context, network: Network, large: Boolean) {
    val can = connections(context).getNetworkCapabilities(network) ?: throw Drive.offline()
    if (free(can)) return
    val wrong =
      when {
        !mobile(context) -> "This connection may charge for data, so syncing waits for Wi-Fi."
        !can.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING) ->
          "This device is roaming, so syncing waits for Wi-Fi."
        large -> "That's large, so it waits for Wi-Fi."
        else -> return
      }
    throw Drive.Trouble(wrong)
  }

  /** Says whether this may go over the connection there is. */
  @JvmStatic
  fun may(context: Context, large: Boolean): Boolean =
    try {
      use(context, large)
      true
    } catch (_: IOException) {
      false
    }

  /** Gives the kind of connection Android has to wait for, when it starts a sync by itself. */
  @JvmStatic
  fun job(context: Context): Int =
    if (mobile(context)) JobInfo.NETWORK_TYPE_NOT_ROAMING else JobInfo.NETWORK_TYPE_UNMETERED

  /** Says what it is, in a word or two. */
  @JvmStatic
  fun name(context: Context): String {
    val can = connections(context).run { getNetworkCapabilities(activeNetwork) }
    return when {
      can == null -> ""
      can.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile data"
      can.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
      else -> "a cable"
    }
  }

  private fun month() = YearMonth.now().toString()

  /** Counts what went over it, or came, where that may cost something. */
  @JvmStatic
  @Synchronized
  fun count(context: Context, network: Network?, bytes: Long) {
    if (network == null || bytes <= 0) return
    val can = connections(context).getNetworkCapabilities(network)
    if (can == null || free(can)) return
    saved(context).edit().putLong(USED, used(context) + bytes).putString(MONTH, month()).apply()
  }

  /** Gives what this app used of it this month, in bytes. */
  @JvmStatic
  @Synchronized
  fun used(context: Context): Long {
    val saved = saved(context)
    return if (saved.getString(MONTH, "") == month()) saved.getLong(USED, 0) else 0
  }
}
