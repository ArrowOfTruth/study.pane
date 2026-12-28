package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.SharedPreferences
import android.net.Network
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.edit
import java.io.IOException
import java.net.Socket
import java.net.URI
import java.time.DateTimeException
import java.time.Instant
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.math.min
import org.json.JSONException
import org.json.JSONObject

/**
 * What goes on by itself while any screen of the app is in front (App).
 *
 * It looks for news once a minute. And it keeps a line open to OneDrive, which says on it that
 * something changed, as soon as it did. It doesn't say what, so the same look as always follows.
 * The line is only a quicker sign: nothing depends on it, and one that breaks is opened again. It's
 * only on a connection it may use (Net). It's Microsoft's own offer for this
 * (/me/drive/root/subscriptions/socketIo), and speaks Socket.IO 4 over a WebSocket (Wire), of which
 * this is the little that's needed.
 */
@SuppressLint("StaticFieldLeak") // it's the app itself, which is there all along
internal object Live {
  // In ms: how often it's seen whether the minute is over; between two screens of the app; and for
  // several messages at once
  private const val LOOK = 15_000L
  private const val LEAVING = 3_000L
  private const val GATHER = 1_000L

  // In ms before it's tried again: at first, at most, and after OneDrive said no
  private const val FIRST = 5_000L
  private const val MOST = 120_000L
  private const val LATER = 600_000L

  // In ms: how long an address is used when OneDrive doesn't say, and how long before its end
  // there's a new one
  private const val ANEW = 3_600_000L
  private const val EARLY = 120_000L
  private const val TOLD = "told"

  private val main = Handler(Looper.getMainLooper())

  /** The line, while a screen is in front. */
  private var line: Line? = null
  private var app: Context? = null

  private val look =
    object : Runnable {
      override fun run() {
        app?.let(Sync::look)
        line?.stay()
        main.removeCallbacks(this)
        main.postDelayed(this, LOOK)
      }
    }
  private val away = Runnable {
    main.removeCallbacks(look)
    line?.end()
    line = null
  }
  private val news = Runnable { app?.let { Sync.kick(it, all = false) } }

  /** Hears that a screen came to the front, or left it. On the main thread. */
  fun front(context: Context, on: Boolean) {
    app = context
    main.removeCallbacks(away)
    if (!on) {
      main.postDelayed(away, LEAVING)
    } else if (line == null) {
      line = Line(context).apply { start() }
      main.post(look)
    }
  }

  /**
   * Hears that you chose what it syncs over.
   *
   * The line ends if it may not go on, and one that waited tries again.
   */
  fun again() {
    main.post {
      line?.stay()
      line?.interrupt()
    }
  }

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences("sync", Context.MODE_PRIVATE)

  /** Says how it's going, for Settings. */
  fun going(context: Context): String {
    if (line?.isOn != true) return ""
    val told = saved(context).getLong(TOLD, 0)
    val last = if (told == 0L) "" else ", the last time on ${Kept.time(told)}"
    return " OneDrive tells this device when something changes$last."
  }

  /** The line, on a thread of its own. */
  private class Line(private val context: Context) : Thread("live") {
    @Volatile private var isOver = false

    /** Whether it's open. */
    @Volatile
    var isOn = false
      private set

    @Volatile private var socket: Socket? = null
    @Volatile private var net: Network? = null

    init {
      isDaemon = true
    }

    /** Ends it for good. */
    fun end() {
      isOver = true
      close()
      interrupt()
    }

    private fun close() {
      isOn = false
      val its = socket ?: return
      socket = null
      // It can wait for the network
      thread(name = "live ends") {
        try {
          its.close()
        } catch (e: IOException) {
          Log.i("pane", "the line was gone already", e)
        }
      }
    }

    /** Ends it when its connection may cost something by now. */
    fun stay() {
      val its = net
      if (its == null || socket == null) return
      try {
        Net.stay(context, its, large = false)
      } catch (e: IOException) {
        Log.i("pane", "the line may not go on", e)
        close()
      }
    }

    override fun run() {
      var wait = FIRST
      while (!isOver) {
        val began = SystemClock.elapsedRealtime()
        val isRefused = isRefused()
        close()
        if (SystemClock.elapsedRealtime() - began > MOST) wait = FIRST // it worked for a while
        wait = if (rests(if (isRefused) LATER else wait)) min(MOST, 2 * wait) else FIRST
      }
    }

    /** Waits, and says whether it could do so in peace. */
    private fun rests(time: Long): Boolean =
      try {
        if (!isOver) sleep(time)
        true
      } catch (_: InterruptedException) {
        false
      }

    /** Keeps the line open as long as it goes, and says whether OneDrive doesn't want one now. */
    private fun isRefused(): Boolean {
      if (!Drive.signedIn(context) || !Store.ready(context)) return false
      val wrong =
        try {
          listen()
          return false
        } catch (_: Drive.Missing) {
          return true
        } catch (e: Drive.Trouble) {
          return e.wait < 0 && Drive.signedIn(context) && Net.may(context, false)
        } catch (e: IOException) {
          e
        } catch (e: JSONException) {
          e
        } catch (e: IllegalArgumentException) {
          e
        } catch (e: IllegalStateException) {
          e
        } catch (e: SecurityException) {
          e
        }
      if (!isOver) Log.i("pane", "the line to OneDrive ended: $wrong")
      return false
    }

    /** Opens it, and hears what comes, until its address is about to end or something breaks. */
    private fun listen() {
      val its = Drive.live(context)
      val at = URI.create(its.optString("notificationUrl"))
      val end = SystemClock.elapsedRealtime() + max(EARLY, left(its))
      val on = Net.use(context, large = false)
      net = on
      Wire.open(on, at) { opened ->
          socket = opened
          if (isOver) close()
        }
        .use { wire ->
          val space = at.rawPath.orEmpty().ifEmpty { "/" }
          while (!isOver && SystemClock.elapsedRealtime() < end) hear(wire, wire.read(), space)
        }
    }

    /** Gives how long its address is good for, less a little. */
    private fun left(its: JSONObject): Long =
      try {
        val end = Instant.parse(its.optString("expirationDateTime")).toEpochMilli()
        min(ANEW, end - System.currentTimeMillis() - EARLY)
      } catch (_: DateTimeException) {
        ANEW // it didn't say
      }

    private fun hear(wire: Wire, words: String, space: String) {
      val here = if (space == "/") "" else space
      when {
        words.isEmpty() -> Unit
        words.startsWith("0") -> begin(wire, words, here)
        words.startsWith("2") -> { // still here
          wire.write("3" + words.drop(1))
          Net.count(context, net, 200)
        }
        words.startsWith("1") || words.startsWith("41") || words.startsWith("44$space") ->
          throw IOException("OneDrive closed it: $words")
        words.startsWith("40$here") -> { // what came meanwhile is looked for now
          isOn = true
          main.post(news)
          for (watcher in Sync.watch) watcher.run()
        }
        words.startsWith("42") -> {
          saved(context).edit {
            putLong(TOLD, System.currentTimeMillis())
          }
          Log.i("pane", "OneDrive says that something changed")
          if (!main.hasCallbacks(news)) main.postDelayed(news, GATHER)
        }
      }
    }

    /**
     * Answers that it's there, and hears how often it asks whether this device is.
     *
     * After that long without a word, it's gone.
     */
    private fun begin(wire: Wire, words: String, space: String) {
      val its = JSONObject(words.drop(1))
      wire.patience(its.optInt("pingInterval", 25_000) + its.optInt("pingTimeout", 60_000))
      wire.write("40")
      if (space.isNotEmpty()) wire.write("40$space,")
    }
  }
}
