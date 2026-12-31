package study.pane.app

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONArray

/**
 * A part of the main screen's panel, such as the calendar, on a screen of its own.
 *
 * It's the same page, with only that part on it (apps/shared/page/apart.ts). On a tablet Android
 * puts it beside the main one, and you move the line between them. Each part has one at most, and
 * it's a task of its own, so Android's list of open apps has it too.
 */
internal class PartActivity : MainActivity() {
  /** What was asked of it before it had everything. */
  private val calls = mutableListOf<String>()
  private var hasBegun = false
  private var isTold = false

  /** Where you are in it, each time you leave. */
  @Volatile private var where = "null"
  private var part = ""
  private val half = Half(this)

  /** Its page didn't answer: it closes without. */
  private val silent = Runnable { if (!isFinishing && !isDestroyed) close() }

  override fun part(): String = part

  override fun onCreate(savedInstanceState: Bundle?) {
    part = intent.data?.schemeSpecificPart.orEmpty()
    super.onCreate(savedInstanceState)
    if (!part.matches(Regex("[a-z.]+")) || open.containsKey(part)) {
      isTold = true
      finish()
      return
    }
    open[part] = this
    half.begins()
    val name =
      if (part == "cards") {
        "Flashcards"
      } else {
        part.replaceFirstChar(Char::uppercaseChar).replace(oldChar = '.', newChar = ' ')
      }
    setTaskDescription(
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        ActivityManager.TaskDescription.Builder().setLabel(name).build()
      } else {
        @Suppress("DEPRECATION") // an older Android has only this
        ActivityManager.TaskDescription(name)
      },
    )
    title = name
    tell("null")
  }

  private fun called(what: String) {
    run("window.called && called($what)")
  }

  override fun began() {
    hasBegun = true
    calls.forEach(::called)
    calls.clear()
  }

  override fun mine(): String = was.remove(part) ?: "null"

  override fun where(at: String) {
    where = at
  }

  override fun left(at: String) {
    window.decorView.removeCallbacks(silent)
    where = at
    close()
  }

  /**
   * Closes it. If it has to wait, its page saves again: you may have done more meanwhile.
   *
   * A wksht or notes you opened from it are on top of it, and go with it: so they leave first.
   */
  private fun close() {
    if (!half.isReady()) {
      half.close(::save)
      return
    }
    WkshtActivity.leaves(taskId) { wasThere ->
      if (wasThere) half.shown()
      finish()
    }
  }

  /** Closes it: its page saves first. If it can't, it closes all the same. */
  override fun away() {
    half.close(::save)
  }

  private fun save() {
    run("pane.back('$part')")
    window.decorView.removeCallbacks(silent)
    window.decorView.postDelayed(silent, 1500)
  }

  override fun onStart() {
    super.onStart()
    half.shown()
  }

  override fun placed() {
    half.placed()
  }

  override fun hidden() {
    half.hidden()
  }

  override fun finish() {
    half.goes()
    if (!isTold && open.remove(part, this)) {
      isTold = true
      tell("""{"id":"$part","where":$where}""")
    }
    finishAndRemoveTask()
  }

  override fun onDestroy() {
    if (!isTold && open.remove(part, this)) tell("null") // Android closed it
    super.onDestroy()
    half.gone()
  }

  companion object {
    private val open = ConcurrentHashMap<String, PartActivity>()

    /** Where you were in each in the panel, until its page asks. */
    private val was = ConcurrentHashMap<String, String>()

    /**
     * Tells the main page which parts have a screen, and where you were in one that just closed.
     */
    private fun tell(back: String) {
      main()?.run("window.apartNow && apartNow(${parts()},$back)")
    }

    /** Gives the parts that have a screen. */
    fun parts(): String = JSONArray(open.keys).toString()

    /** Gives a part its own screen, or goes to the one it has. */
    fun show(activity: Activity, id: String, at: String) {
      val its = open[id]
      if (its?.on() == true) return
      if (its == null) was[id] = at
      val part =
        Intent(activity, PartActivity::class.java)
          .setData(Uri.fromParts("pane", id, null))
          .addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT or
              Intent.FLAG_ACTIVITY_NO_ANIMATION,
          )
      Half.open(activity) { activity.startActivity(part) }
    }

    /** Closes a part's screen. */
    fun shut(id: String) {
      val its = open[id] ?: return
      its.runOnUiThread { its.away() }
    }

    /** Asks something of a part's page: { what, args, where the main one is }. */
    fun call(activity: Activity, id: String, what: String) {
      val its = open[id] ?: return
      if (!its.on()) show(activity, id, "null")
      if (its.hasBegun) its.called(what) else its.calls.add(what)
    }

    /** Has every part's page run this. */
    fun all(script: String) {
      for (its in open.values) its.run(script)
    }
  }
}
