package study.pane.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.util.Log
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.UnknownHostException
import java.security.MessageDigest
import kotlin.math.abs
import org.json.JSONException
import org.json.JSONObject

/**
 * Newer versions of this app.
 *
 * They come from GitHub, where the newest one is for everyone, without a sign-in: a sync looks for
 * one, also with the app closed (SyncJob), and Settings can look right away. Only Android installs
 * it, once you say so, and only when it's signed with the same key as this one.
 */
internal object Update {
  /** Where the pane is on GitHub. */
  const val REPO: String = "https://github.com/ArrowOfTruth/study.pane"

  /** What's there: version.json has its version, size, and SHA-256. */
  private const val LATEST = "$REPO/releases/latest/download"

  /** Where it's kept until it's installed: not in what syncs. */
  const val OURS: String = "update/study.pane.apk"
  private const val OFTEN = 1_800_000L
  private const val MOST = 300_000_000L
  private const val LOOKED = "github"
  private const val UNREACHED = "GitHub can't be reached now. Try again later."

  /** Held while one is looked for and fetched. */
  private val getting = Any()

  /** A newer version that's here. */
  data class Newer(val versionName: String, val code: Long)

  /** Which file it was read from: reading it takes a moment, and Settings asks often. */
  private var of = ""
  private var its: PackageInfo? = null

  /** Gives the version that's here, if it's newer than this one, or nothing. */
  @Synchronized
  fun newer(context: Context): Newer? {
    val file = Store.file(context, OURS) ?: return null
    val now = "${file.lastModified()},${file.length()}"
    if (of != now) {
      its = context.packageManager.getPackageArchiveInfo(file.path, 0)
      of = now
    }
    val found = its?.takeIf { it.packageName == context.packageName } ?: return null
    if (found.longVersionCode <= code(context)) return null
    return Newer(versionName = found.versionName.orEmpty(), code = found.longVersionCode)
  }

  private fun mine(context: Context): PackageInfo? =
    try {
      context.packageManager.getPackageInfo(context.packageName, 0)
    } catch (_: PackageManager.NameNotFoundException) {
      null
    }

  /** Gives this version's number. */
  fun code(context: Context): Long = mine(context)?.longVersionCode ?: 0

  /** Gives this version's name. */
  fun version(context: Context): String = mine(context)?.versionName ?: "?"

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences("sync", Context.MODE_PRIVATE)

  /** Gives when it was last looked for: by a sync, or from Settings. It's 0 when it never was. */
  fun looked(context: Context): Long = saved(context).getLong(LOOKED, 0)

  /** Looks now. Never on the main thread. */
  fun look(context: Context) {
    val net = context.getSystemService(ConnectivityManager::class.java)
    if (net.activeNetwork == null) throw IOException("This device is offline.")
    Net.use(context, large = false)
    github(context)
  }

  /**
   * Looks with a sync, before anything else.
   *
   * So a version that puts syncing right arrives even when syncing doesn't work. When this doesn't
   * work, nothing is said: the next sync tries again.
   */
  fun quietly(context: Context) {
    if (abs(System.currentTimeMillis() - looked(context)) < OFTEN) return
    try {
      github(context)
    } catch (e: IOException) {
      Log.w("pane", "GitHub: ${e.words}")
    }
  }

  /**
   * Gets the version that's on GitHub, if it's newer than this one and the one that's here.
   *
   * What came has to be exactly what version.json says. One at a time, with a lock of its own: the
   * screens ask for newer() meanwhile, and never wait for GitHub or the disk.
   */
  private fun github(context: Context) = synchronized(getting) { get(context) }

  private fun get(context: Context) {
    val to = File(context.filesDir, OURS)
    val part = File(context.cacheDir, "update.part")
    val have = newer(context)
    val newest = have?.code ?: code(context)
    if (have == null) to.delete() // it was installed
    val at = Drive.server(context, LATEST)
    try {
      get(context = context, from = "$at/version.json", to = part, most = 10_000)
      val its = JSONObject(part.readText())
      if (its.getLong("version") > newest) {
        get(context = context, from = "$at/study.pane.apk", to = part, most = MOST)
        if (part.length() != its.getLong("size") || sha(part) != its.getString("sha256")) {
          throw IOException("The new version came through damaged. Try again in a moment.")
        }
        to.makeFolder()
        Store.settle(part)
        Store.put(from = part, to = to)
        to.parentFile?.let(Store::settleNames) // or it's gone after a crash, and not looked for
      }
      saved(context).edit(commit = true) {
        putLong(LOOKED, System.currentTimeMillis())
      }
    } catch (e: JSONException) {
      throw IOException("GitHub's answer couldn't be read.", e)
    } finally {
      part.delete()
    }
  }

  /** Gets a file, saying in plain words why when it can't. */
  private fun get(context: Context, from: String, to: File, most: Long) {
    val wrong =
      try {
        fetch(context = context, from = from, to = to, most = most)
        return
      } catch (e: UnknownHostException) {
        e
      } catch (e: SocketException) {
        e
      } catch (e: SocketTimeoutException) {
        e
      }
    throw IOException(UNREACHED, wrong)
  }

  private fun fetch(context: Context, from: String, to: File, most: Long) {
    val net = Net.use(context, large = false)
    // It goes on where GitHub points, only ever encrypted
    val line = net.openConnection(URI(from).toURL()) as HttpURLConnection
    var all = 0L
    try {
      line.connectTimeout = 15_000
      line.readTimeout = 30_000
      line.useCaches = false
      if (line.responseCode != HttpURLConnection.HTTP_OK) {
        throw IOException("GitHub has no newer version to give now (${line.responseCode}).")
      }
      to.outputStream().use { out ->
        line.inputStream.use { its ->
          val bytes = ByteArray(1 shl 16)
          var count = its.read(bytes)
          while (count > 0) {
            all += count
            if (all > most) throw IOException("GitHub's answer is too big.")
            Net.stay(context, net, large = false)
            out.write(bytes, 0, count)
            count = its.read(bytes)
          }
        }
      }
    } finally {
      line.disconnect()
      Net.count(context, net, all)
    }
  }

  private fun sha(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.forEachBlock { bytes, count -> digest.update(bytes, 0, count) }
    return digest.digest().toHexString()
  }

  /**
   * Asks whether to install the newer version, and says whether it does ask.
   *
   * closed: hears that the question is closed, and whether that's to install it.
   */
  fun ask(activity: Activity, closed: (isInstalled: Boolean) -> Unit = {}): Boolean {
    val its = newer(activity)
    if (its == null || activity.isFinishing || activity.isDestroyed) return false
    var isInstalled = false
    val dialog =
      AlertDialog.Builder(activity)
        .setTitle("Update Study Pane?")
        .setMessage(
          listOf(
              "A newer version is here: ${its.versionName}\nYou have: ${version(activity)}",
              "Android will ask you to confirm. Your progress stays.",
            )
            .joinToString("\n\n"),
        )
        .setPositiveButton("Install") { _, _ ->
          isInstalled = true
          Opener.open(activity, OURS)
        }
        .setNegativeButton("Later", null)
        .setOnDismissListener { closed(isInstalled) }
        .create()
    Opener.still(dialog)
    Opener.onlyItsOwn(dialog)
    return true
  }
}
