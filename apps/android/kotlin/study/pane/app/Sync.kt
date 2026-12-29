package study.pane.app

import android.annotation.SuppressLint
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.core.content.edit
import java.io.IOException
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import org.json.JSONObject

/**
 * Keeps the app's own folder (Store.here) and OneDrive the same.
 *
 * It brings down what the app shows, and takes up only what you make here: writing on wkshts, and
 * this device's own progress. For each file it knows what both sides had the last time they were
 * the same (Known), so it can tell who changed it (Rules): only here, it goes up; only there, it
 * comes down; both, you choose (Asks), and neither is touched until you have. It never deletes
 * anything in OneDrive. Pass goes through once.
 */
internal object Sync {
  /** What's left free on the device, in bytes. */
  const val ROOM: Long = 200_000_000L

  // Its jobs
  private const val SOON = 1
  private const val HOURLY = 2
  private const val BIG = 3
  private const val LARGE = 4

  private const val HOUR = 3_600_000L
  private const val MINUTE = 60_000L
  private const val LATENCY = 5_000L

  /** How often it goes through in one run, at most. */
  private const val PASSES = 4
  private const val WHERE = "where"
  private const val LAST = "last"
  private const val LEFT = "left"
  private const val VIA = "via"
  private const val TROUBLE = "trouble"

  private val line = Executors.newSingleThreadExecutor()
  private val queued = AtomicBoolean()

  /** Whether it was told to stop. */
  @Volatile
  var isStopped: Boolean = false
    private set

  /** Whether it's at work. */
  @Volatile
  var isRunning: Boolean = false
    private set

  /** What it's doing, in words. */
  @Volatile
  var doing: String = ""
    private set

  /** When it last ran, by this device's clock. */
  @Volatile private var ran = 0L

  /**
   * The wksht that's open, when OneDrive has a newer copy of it.
   *
   * It asks for it again once you've stopped writing.
   */
  @Volatile var newer: String? = null

  /** Those who are told, on any thread, when there's something new to show. */
  val watch: MutableSet<Runnable> = ConcurrentHashMap.newKeySet()

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences("sync", Context.MODE_PRIVATE)

  // ---- where in your OneDrive

  /**
   * Gives the folder with your courses and study.pane in it, from the top of your OneDrive.
   *
   * It's empty until it's known.
   */
  fun where(context: Context): String = saved(context).text(WHERE)

  /** Hears where it is. */
  fun where(context: Context, at: String) {
    val place = at.trim().replace(oldChar = '\\', newChar = '/').trim('/')
    saved(context).edit(commit = true) {
      putString(WHERE, place)
    }
  }

  /**
   * Gives the same, looked for the first time.
   *
   * It's the folder where the pane on your computer keeps its list for this app. Never on the main
   * thread.
   */
  fun place(context: Context): String {
    val known = where(context)
    if (known.isNotEmpty()) return known
    val end = "/${Store.SNAPSHOT}"
    val all =
      Drive.named(context, end.substringAfterLast('/'))
        .filter { it.endsWith(end) }
        .map { it.removeSuffix(end) }
    if (all.size != 1) {
      throw IOException(
        if (all.isEmpty()) {
          "Your courses' folder wasn't found in your OneDrive. Open Study Pane on your computer, " +
            "let OneDrive finish there, and sync again, or type the folder in Settings."
        } else {
          "There's more than one folder with study.pane in your OneDrive: ${all.joinToString()}. " +
            "Type the right one in Settings."
        },
      )
    }
    where(context, all.first())
    return all.first()
  }

  // ---- when

  /**
   * Hears that something was written here.
   *
   * It goes up right away, or as soon as there's a connection to use, even with the app closed. The
   * one you write on goes 10 seconds after the pen rests, and every two minutes while it doesn't
   * (WkshtActivity).
   */
  fun changed(context: Context, path: String?) {
    if (path == null || !Store.ready(context) || !Rules.yours(path)) return
    Asks.waits(context, path, on = true)
    schedule(context)
    if (path != WkshtActivity.open()) kick(context, all = false)
  }

  /** Hears that the app is in front: it looks for news, at most once a minute. */
  fun look(context: Context) {
    if (ran == 0L || SystemClock.elapsedRealtime() - ran > MINUTE) kick(context, all = false)
  }

  /** Has it sync now. All: every folder is read. */
  fun kick(context: Context, all: Boolean) {
    val app = context.applicationContext
    if (!Drive.signedIn(app) || !all && !queued.compareAndSet(false, true)) return
    line.execute {
      queued.set(false)
      run(app, all, isJob = false)
    }
  }

  /** Says whether there's something newer to do. */
  fun isQueued(): Boolean = queued.get()

  private fun jobs(context: Context): JobScheduler =
    context.getSystemService(JobScheduler::class.java)

  private fun job(context: Context, id: Int) =
    JobInfo.Builder(id, ComponentName(context, SyncJob::class.java))

  @Suppress("DEPRECATION") // the newer way can't tell a job from before a restart
  private fun network(job: JobInfo?): Int? = job?.networkType

  /** Has Android start it when there's a connection to sync over, and once an hour. */
  private fun schedule(context: Context) {
    val jobs = jobs(context)
    val over = Net.job(context)
    val isOver = { id: Int -> network(jobs.getPendingJob(id)) == over }
    if (!isOver(HOURLY)) {
      val hourly = job(context, HOURLY).setRequiredNetworkType(over).setPeriodic(HOUR)
      jobs.schedule(hourly.setPersisted(true).build())
    }
    if (waits(context) && !isOver(SOON)) {
      val soon = job(context, SOON).setRequiredNetworkType(over).setMinimumLatency(LATENCY)
      jobs.schedule(soon.setPersisted(true).build())
    }
    if (hasLeft(context) && jobs.getPendingJob(LARGE) == null) {
      val large = job(context, LARGE).setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
      jobs.schedule(large.setMinimumLatency(LATENCY).setPersisted(true).build())
    }
  }

  /** Hears that you chose what it syncs over. */
  fun over(context: Context) {
    if (Drive.signedIn(context)) schedule(context)
    Live.again()
    if (Net.may(context, large = false)) kick(context, all = false)
  }

  /** Runs for Android (SyncJob), and says when it's done. */
  fun job(context: Context, then: Runnable) {
    line.execute {
      run(context, all = false, isJob = true)
      then.run()
    }
  }

  /** Has it stop. */
  fun stop() {
    isStopped = true
  }

  /** Says whether something you wrote only needs a connection. */
  private fun waits(context: Context): Boolean {
    if (!Drive.signedIn(context)) return false
    val asks = Asks.all(context)
    return Asks.waiting(context).any { !asks.has(it) }
  }

  /** Says whether there's something large left, which needs Wi-Fi. */
  private fun hasLeft(context: Context): Boolean =
    Drive.signedIn(context) && saved(context).getInt(LEFT, 0) > 0

  /** Hears how many large files are left. */
  fun left(context: Context, count: Int) {
    saved(context).edit(commit = true) {
      putInt(LEFT, count)
    }
  }

  /** Says whether Android should start this one again. */
  fun more(context: Context, job: Int): Boolean =
    when (job) {
      HOURLY -> false
      SOON -> waits(context)
      else -> hasLeft(context)
    }

  /** Has Android start nothing anymore. */
  fun forget(context: Context) {
    for (job in listOf(SOON, HOURLY, BIG, LARGE)) jobs(context).cancel(job)
  }

  // ---- what comes down only if you want it

  /** Says whether you want these: Rules.BOOKS or Rules.VIDS. */
  fun wants(context: Context, kind: String): Boolean =
    saved(context).getBoolean("want.$kind", false)

  /** Hears whether you do. */
  fun want(context: Context, kind: String, on: Boolean) {
    saved(context).edit(commit = true) {
      putBoolean("want.$kind", on)
    }
    isStopped = true
    if (on && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      // Android's own way for a long download you asked for: it goes on with the app closed
      val big =
        job(context, BIG)
          .setUserInitiated(true)
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
          .setEstimatedNetworkBytes(max(1, size(context, kind)), 1_000_000)
      jobs(context).schedule(big.build())
    }
    kick(context, all = false)
  }

  /** Hears how much there is of a kind, and how much of it is here. */
  fun sizes(context: Context, kind: String, size: Long, count: Int, have: Long) {
    saved(context).edit(commit = true) {
      putLong("size.$kind", size)
      putInt("count.$kind", count)
      putLong("have.$kind", have)
    }
  }

  /** Gives how big it is in OneDrive, or -1 when that isn't known yet. */
  fun size(context: Context, kind: String): Long = saved(context).getLong("size.$kind", -1)

  /** Gives how many files that is. */
  fun count(context: Context, kind: String): Int = saved(context).getInt("count.$kind", 0)

  /** Gives how much of it is here already. */
  fun have(context: Context, kind: String): Long = saved(context).getLong("have.$kind", 0)

  /** Gives how much is free on this device. */
  @SuppressLint("UsableSpace") // without what other apps would have to give up for it
  fun free(context: Context): Long = context.filesDir.usableSpace

  // ---- what to show

  /** Hears what it's doing now. */
  fun tell(what: String) {
    doing = what
    for (watcher in watch) watcher.run()
  }

  /** Gives when it last synced everything. */
  fun last(context: Context): Long = saved(context).getLong(LAST, 0)

  /** Gives what that went over. */
  fun via(context: Context): String = saved(context).text(VIA)

  /** Gives what went wrong the last time. */
  fun trouble(context: Context): String = saved(context).text(TROUBLE)

  /** Hears your choice about a wksht, and says whether it still counts (Asks). */
  fun answer(context: Context, path: String, pick: String, here: String, there: String): Boolean {
    val isTaken =
      Asks.answer(context = context, path = path, pick = pick, here = here, there = there)
    if (isTaken) kick(context, all = false)
    return isTaken
  }

  /** Says how it is, for the main screen's page (apps/android/page/tablet.ts). */
  fun status(context: Context): String {
    val asks = Asks.all(context)
    val open = asks.keys().asSequence().count { asks.optJSONObject(it)?.has("pick") == false }
    return JSONObject()
      .put("on", Drive.signedIn(context))
      .put("ready", Store.ready(context))
      .put("running", isRunning)
      .put("doing", doing)
      .put(LAST, last(context))
      .put(TROUBLE, trouble(context))
      .put("waiting", Asks.waiting(context).size)
      .put("asks", open)
      .toString()
  }

  // ---- one run

  /** Makes both sides the same, as far as it can. There's only ever one at a time (line). */
  private fun run(context: Context, all: Boolean, isJob: Boolean) {
    Unsaved.settle(context) // first, and also offline: it needs only this device
    if (!Drive.signedIn(context)) {
      tell("")
      return
    }
    isRunning = true
    isStopped = false
    newer = null
    ran = SystemClock.elapsedRealtime()
    val wrong = wrong(context, all)
    if (!isStopped) {
      saved(context).edit(commit = true) {
        putString(TROUBLE, wrong)
      }
    }
    if (!isJob) {
      if (!waits(context)) jobs(context).cancel(SOON)
      if (!hasLeft(context)) jobs(context).cancel(LARGE)
      schedule(context)
    }
    isRunning = false
    ran = SystemClock.elapsedRealtime()
    tell("")
    MainActivity.poke()
  }

  /** Goes through, and says in plain words what went wrong, if something did. */
  @Suppress("TooGenericExceptionCaught") // a fault is said here too, and never ends the app
  private fun wrong(context: Context, all: Boolean): String =
    try {
      through(context, all)
      ""
    } catch (e: IOException) {
      plain(e)
    } catch (e: Exception) {
      Log.e("pane", "sync", e)
      "Syncing stopped: $e"
    }

  private fun through(context: Context, all: Boolean) {
    if (context.getSystemService(ConnectivityManager::class.java).activeNetwork == null) {
      throw IOException("This device is offline.")
    }
    Net.use(context, large = false)
    Update.quietly(context)
    tell("Looking through your OneDrive.")
    // again after the first time, or when a file changed meanwhile
    val isDone = (0 until PASSES).any { n -> !Pass(context).go(all && n == 0) }
    if (!isDone) {
      throw IOException("Your OneDrive kept changing meanwhile. It's tried again soon.")
    }
    saved(context).edit(commit = true) {
      putLong(LAST, System.currentTimeMillis())
      putString(VIA, Net.name(context))
    }
    Kept.tidy(context)
  }

  /** Says in plain words what went wrong. */
  fun plain(why: IOException): String {
    val isPlain =
      why is Drive.Trouble || why is Drive.Missing || why.javaClass == IOException::class.java
    return if (isPlain) why.words else "That didn't work: $why"
  }

  /** Writes a size as Android's own settings do: 1500000 is "1.5 MB". */
  fun mb(bytes: Long): String =
    when {
      bytes < 1_000_000 -> "${max(1, bytes / 1000)} KB"
      bytes < 10_000_000 -> "%.1f MB".format(Locale.ROOT, bytes / 1e6)
      bytes < 1_000_000_000 -> "${bytes / 1_000_000} MB"
      else -> "%.1f GB".format(Locale.ROOT, bytes / 1e9)
    }
}
