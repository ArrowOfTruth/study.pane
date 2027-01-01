package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import android.net.wifi.WifiManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.format.DateFormat
import android.util.Log
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.security.GeneralSecurityException
import java.util.Date
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * The vid or book that's open on your computer, straight from it over your own Wi-Fi.
 *
 * The pane there (follow.ts) sends a small packet each second while one is open. This listens while
 * the app is in front, and never answers. The packets are encrypted with a key that only the synced
 * folder has, so nothing else on the network can read one or make one up.
 */
internal object Follow {
  /**
   * What's open: its key in the pane, its wksht, and the page that goes with where the vid is.
   *
   * The page is 0 if it has none. A book goes by its wksht's key.
   */
  data class Vid(val key: String, val path: String, val page: Int, val isDone: Boolean)

  /** Where the key is, and each device's address. */
  const val LINK: String = "study.pane/cloud.sync/tablet/link"
  private const val PORT = 47_402

  /** How long it's silent before the vid counts as gone, in ms. */
  private const val SILENT = 8_000
  private const val KEY = "key"
  private const val TAG = "pane"
  private const val WANTED = "follow"

  private val main = Handler(Looper.getMainLooper())
  @SuppressLint("StaticFieldLeak") // it has the app itself, which is there all along
  private var ear: Ear? = null
  private var heard: Runnable? = null
  private var now: Vid? = null

  /** The vid whose wksht was last opened for you, so leaving it doesn't bring it back. */
  var acted: String? = null

  /** When the computer was last heard, by this device's clock. */
  @Volatile private var word = 0L
  @Volatile private var isKeyed = false

  private val stop = Runnable {
    if (heard == null) {
      ear?.end()
      ear = null
      now = null
    }
  }

  /** Gives what's open there now, or nothing. */
  fun vid(): Vid? = now

  /** Says how it's going, in plain words, for Settings. */
  fun going(context: Context): String {
    val its = now
    return when {
      its != null -> (if ("|vid:" in its.key) "a vid" else "a book") + " is open there now."
      word != 0L -> "last heard from it at ${DateFormat.getTimeFormat(context).format(Date(word))}."
      !isKeyed -> "not ready yet. Open a vid or book on the computer once, then sync."
      else ->
        "nothing heard yet. Both need to be on the same Wi-Fi, with a vid or book open on the " +
          "computer. Some school networks don't let devices reach each other."
    }
  }

  private fun settings(context: Context): SharedPreferences =
    context.getSharedPreferences("settings", Context.MODE_PRIVATE)

  /** Says whether you want it. */
  fun wanted(context: Context): Boolean = settings(context).getBoolean(WANTED, true)

  /** Turns it on or off. */
  fun want(context: Context, on: Boolean) {
    settings(context).edit {
      putBoolean(WANTED, on)
    }
  }

  /** Hears that a screen is in front: it's told whenever something changes. */
  fun start(activity: Activity, then: Runnable) {
    main.removeCallbacks(stop)
    heard = then
    if (ear == null) ear = Ear(activity.applicationContext).apply { start() }
    then.run()
  }

  /** Hears that a screen went away. If no other one comes, it stops listening. */
  fun stop(then: Runnable) {
    if (heard === then) heard = null
    main.removeCallbacks(stop)
    main.postDelayed(stop, 3000)
  }

  private class Ear(private val context: Context) : Thread("follow") {
    @Volatile private var isOver = false
    @Volatile private var socket: DatagramSocket? = null
    private var key: SecretKeySpec? = null
    private var keyAt = 0L

    /**
     * When the newest message was sent.
     *
     * An older one is late, or was sent again by someone else.
     */
    private var latest = 0L

    init {
      isDaemon = true
    }

    /** Gives the link's folder, but not before the first sync. */
    private fun folder(): File? = Store.root(context)?.let { File(it, LINK) }

    fun end() {
      isOver = true
      interrupt()
      socket?.close()
    }

    /** Says what's open there, or that nothing is. */
    private fun tell(its: Vid?, isClosed: Boolean) {
      main.post {
        if (!isOver) {
          if (isClosed) acted = null // closed there, so opening it again counts as new
          if (its != now) {
            now = its
            heard?.run()
          }
        }
      }
    }

    override fun run() {
      // Or Wi-Fi drops what's sent to everyone
      val everyone =
        context.getSystemService(WifiManager::class.java).createMulticastLock("study.pane")
      everyone.setReferenceCounted(false)
      try {
        everyone.acquire()
      } catch (e: UnsupportedOperationException) {
        Log.i(TAG, "only what's sent to this device alone is heard", e)
      }
      while (!isOver) {
        try {
          DatagramSocket(null).use(::hear)
        } catch (e: IOException) {
          Log.i(TAG, "nothing can be heard yet", e) // no network
        }
        rest()
      }
      if (everyone.isHeld) everyone.release()
    }

    private fun rest() {
      try {
        if (!isOver) sleep(3_000)
      } catch (_: InterruptedException) {
        isOver = true
      }
    }

    /** Hears what comes, until it's over or the network goes. */
    private fun hear(its: DatagramSocket) {
      socket = its
      its.reuseAddress = true
      its.bind(InetSocketAddress(PORT))
      its.soTimeout = 2_000
      val packet = DatagramPacket(ByteArray(4096), 4096)
      var last = SystemClock.elapsedRealtime()
      var said = 0L
      while (!isOver) {
        val time = SystemClock.elapsedRealtime()
        if (said == 0L || time - said > 30_000) {
          said = time
          here()
          key()
        }
        if (comes(its, packet)) last = SystemClock.elapsedRealtime()
        if (SystemClock.elapsedRealtime() - last > SILENT) tell(null, isClosed = false)
      }
    }

    /** Waits a moment for a packet, and says whether one of ours came. */
    private fun comes(its: DatagramSocket, packet: DatagramPacket): Boolean {
      packet.length = packet.data.size
      try {
        its.receive(packet)
        val said = open(packet) ?: return false
        val isOpen = said.has(KEY)
        tell(if (isOpen) vid(said) else null, isClosed = !isOpen)
        return true
      } catch (_: SocketTimeoutException) {
        return false // nothing now
      } catch (_: JSONException) {
        return false // not ours
      } catch (_: GeneralSecurityException) {
        return false
      }
    }

    private fun vid(said: JSONObject) =
      Vid(
        key = said.getString(KEY),
        path = said.getString("path"),
        page = said.optInt("page"),
        isDone = said.optBoolean("done"),
      )

    /**
     * Opens a packet: 12 random bytes, then the text encrypted with AES-256-GCM.
     *
     * A changed or made-up one fails. It gives nothing for an old one, or as long as there's no
     * key.
     */
    private fun open(packet: DatagramPacket): JSONObject? {
      val key = key()
      if (packet.length < 29 || key == null) return null
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, packet.data, 0, 12))
      val said = JSONObject(String(cipher.doFinal(packet.data, 12, packet.length - 12)))
      val time = said.getLong("at")
      if (time <= latest) return null
      latest = time
      word = System.currentTimeMillis()
      return said
    }

    /** Gives the key, read again when its file changed. */
    private fun key(): SecretKeySpec? {
      val file = folder()?.let { File(it, "key.json") }
      val time = file?.lastModified() ?: 0
      if (file == null || time == keyAt) return key
      try {
        val bytes = JSONObject(Store.text(file)).getString(KEY).hexToByteArray()
        if (bytes.size == 32) {
          key = SecretKeySpec(bytes, "AES")
          keyAt = time
          isKeyed = true
        }
      } catch (_: IOException) {
        return key // half synced
      } catch (_: JSONException) {
        return key
      } catch (_: IllegalArgumentException) {
        return key
      }
      return key
    }

    /** Leaves this device's address for the computer, once the folder is there. */
    private fun here() {
      val folder = folder()?.takeIf(File::isDirectory) ?: return
      try {
        val at = addresses()
        val file = File(folder, "at.${Store.device()}.json")
        val text = JSONObject().put("at", JSONArray(at)).toString()
        if (at.isEmpty() || file.isFile && Store.text(file) == text) return
        val part = File(context.cacheDir, "at.part")
        part.writeText(text)
        Store.settle(part)
        Store.put(from = part, to = file)
        Sync.changed(context, "$LINK/${file.name}")
      } catch (e: IOException) {
        Log.i(TAG, "the computer isn't told where this device is", e)
      }
    }

    /** Gives this device's addresses at home, in order. */
    private fun addresses(): List<String> =
      NetworkInterface.getNetworkInterfaces()
        ?.asSequence()
        .orEmpty()
        .filter { it.isUp && !it.isLoopback && !it.isPointToPoint }
        .flatMap { it.inetAddresses.asSequence() }
        .filter { it is Inet4Address && it.isSiteLocalAddress }
        .mapNotNull { it.hostAddress }
        .distinct()
        .sorted()
        .toList()
  }
}
