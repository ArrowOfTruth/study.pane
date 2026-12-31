package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.DialogInterface
import android.content.DialogInterface.BUTTON_NEGATIVE
import android.content.DialogInterface.BUTTON_NEUTRAL
import android.content.DialogInterface.BUTTON_POSITIVE
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.view.ViewConfiguration
import android.widget.Toast
import androidx.core.net.toUri
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread
import org.json.JSONObject

/** Opens a file where it should open. */
internal object Opener {
  private const val NOT_HERE = "That wksht isn't on this device yet."
  private const val NO_APP = "No app on this device opens that kind of file."

  /** What a question says about which of the two is damaged (Asks). */
  private const val DAMAGED = "damaged"

  /** This device's own, and OneDrive's: when each is from, and which one you chose (Asks). */
  private const val MINE = "mine"
  private const val THEIRS = "theirs"

  /** Opens a file, with nothing more to say about it. */
  fun open(activity: Activity, path: String) {
    open(activity, path, Intent())
  }

  /**
   * Opens a file: a PDF or a map right here, and any other kind in the app Android uses for it.
   *
   * There can be more, for a PDF: its title, the page to start on, and the item its Mark completed
   * button marks, with whether that's done now.
   */
  fun open(activity: Activity, path: String, more: Intent) {
    when {
      Store.file(activity, path) == null -> lend(activity, path, more)
      path.endsWith(".html") ->
        activity.startActivity(
          Intent(activity, MapActivity::class.java)
            .putExtra("path", path)
            .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION),
        )
      Store.writable(path) ->
        wksht(
          activity = activity,
          path = path,
          key = null,
          done = false,
          vid = false,
          more = Intent(),
        )
      else -> show(activity, path, more)
    }
  }

  /** Shows a PDF here, and hands another file to the app Android uses for its kind. */
  private fun show(activity: Activity, path: String, more: Intent) {
    if (path.endsWith(".pdf") && ReadActivity.can()) {
      read(activity, path, more)
      return
    }
    start(
      activity,
      Intent(Intent.ACTION_VIEW)
        .setDataAndType(Files.uri(path), Store.type(path))
        .addFlags(
          Intent.FLAG_GRANT_READ_URI_PERMISSION or
            Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_NO_ANIMATION,
        ),
    )
  }

  /** Fetches a file that isn't kept here from OneDrive, and opens it. */
  private fun lend(activity: Activity, path: String, more: Intent) {
    if (Rules.kind(path).isNullOrEmpty() || !Drive.signedIn(activity)) {
      say(activity, "That file isn't on this device yet.")
      return
    }
    say(activity, "Getting it from OneDrive.")
    thread {
      try {
        val file = Lent.lend(activity, path)
        val at = "lent/${checkNotNull(file.parentFile).name}/${file.name}"
        activity.runOnUiThread {
          // or you went on to something else
          if (!activity.isDestroyed && activity.hasWindowFocus()) show(activity, at, more)
        }
      } catch (e: IOException) {
        say(activity, Sync.plain(e))
      }
    }
  }

  private fun read(activity: Activity, path: String, more: Intent) {
    val beside =
      if (more.getBooleanExtra("apart", false)) {
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_NEW_DOCUMENT or
          Intent.FLAG_ACTIVITY_MULTIPLE_TASK or
          Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT
      } else {
        0
      }
    activity.startActivity(
      Intent(activity, ReadActivity::class.java)
        .putExtras(more)
        .putExtra("path", path)
        .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION or beside),
    )
  }

  /** Gives the wksht of a vid, or of a book's wksht's own key, if it's on this device. */
  fun wkshtOf(activity: Activity, key: String): String? =
    Store.vid(activity, key)?.optString("wksht").orEmpty().takeIf {
      it.isNotEmpty() && Store.writable(it) && Store.file(activity, it) != null
    }

  /**
   * Goes from a vid or book by itself to its wksht, with it beside that.
   *
   * For a book there's the wksht's page, or 0 to go by the book's, and the book's page.
   */
  fun beside(activity: Activity, key: String, page: Int, book: Int) {
    val path = wkshtOf(activity, key)
    if (path == null) {
      say(activity, NOT_HERE)
      return
    }
    val more = Intent().putExtra("beside", true).putExtra("page", page).putExtra("book", book)
    val isDone = Store.vid(activity, key)?.optBoolean("done") == true
    wksht(activity = activity, path = path, key = key, done = isDone, vid = isVid(key), more = more)
    if (WkshtActivity.can()) activity.finish()
  }

  /** The same for a vid. */
  fun beside(activity: Activity, key: String, page: Int) {
    beside(activity = activity, key = key, page = page, book = 0)
  }

  private fun isVid(key: String) = key.contains("|vid:")

  /**
   * Opens a wksht to write on.
   *
   * With the item its Mark completed button marks, whether that's done now, and whether it's the
   * vid it goes with. There can be more: the page to start on.
   */
  fun wksht(
    activity: Activity,
    path: String,
    key: String?,
    done: Boolean,
    vid: Boolean,
    more: Intent,
  ) {
    if (Store.file(activity, path) == null) {
      say(activity, NOT_HERE)
      return
    }
    if (!WkshtActivity.can()) {
      old(activity)
      return
    }
    activity.startActivity(
      Intent(activity, WkshtActivity::class.java)
        .putExtras(more)
        .putExtra("path", path)
        .putExtra("key", key)
        .putExtra("done", done)
        .putExtra("vid", vid)
        .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION),
    )
  }

  /** Plays a vid by itself, on the whole screen, from where you were. */
  fun vid(activity: Activity, key: String) {
    vid(activity, key, at = -1.0)
  }

  /** Plays it from a flashcard's place in it, to look at, or from where you were (-1). */
  fun vid(activity: Activity, key: String, at: Double) {
    activity.startActivity(
      Intent(activity, VidActivity::class.java)
        .putExtra("key", key)
        .putExtra("look", at)
        .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION),
    )
  }

  /** Opens the wksht of the vid or book that was opened on the computer. */
  fun follow(activity: Activity, its: Follow.Vid?): Boolean {
    if (its == null || its.key == Follow.acted || !Follow.wanted(activity)) return false
    val isHere = Store.file(activity, its.path) != null && Store.writable(its.path)
    if (!isHere || !WkshtActivity.can()) return false
    Follow.acted = its.key
    val more = Intent().putExtra("followed", true)
    wksht(
      activity = activity,
      path = its.path,
      key = its.key,
      done = its.isDone,
      vid = isVid(its.key),
      more = more,
    )
    return true
  }

  /** Opens a page of the web in the browser. */
  fun web(activity: Activity, url: String) {
    if (!url.matches(Regex("(?i)https?://.*"))) return
    val flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION
    start(activity, Intent(Intent.ACTION_VIEW, url.toUri()).addFlags(flags))
  }

  private fun start(activity: Activity, intent: Intent) {
    try {
      activity.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
      say(activity, NO_APP)
    } catch (_: SecurityException) {
      say(activity, NO_APP)
    }
  }

  /** Says that this device's Android can't do it yet. */
  fun old(activity: Activity) {
    still(
      AlertDialog.Builder(activity)
        .setTitle("Not on this device yet")
        .setMessage(
          "Writing on wkshts here needs version ${WkshtActivity.NEEDS} of Android's PDF part, and " +
            "this device has ${WkshtActivity.has()}. It comes with Google Play system updates " +
            "(Settings > Security and privacy > Updates).",
        )
        .setPositiveButton("OK", null)
        .create(),
    )
  }

  /** Has you try the pen on a copy of a wksht, kept in this app and never synced. */
  fun penTest(activity: Activity) {
    if (!WkshtActivity.can()) {
      old(activity)
      return
    }
    thread {
      try {
        val copy = forPen(activity)
        activity.runOnUiThread {
          if (copy == null) {
            say(activity, "No wksht has synced to this device yet.")
          } else if (!activity.isDestroyed) {
            showCopy(activity, copy)
          }
        }
      } catch (e: IOException) {
        say(activity, "The copy couldn't be made: ${e.words}")
      }
    }
  }

  /** Gives the copy for the pen test, made once, or nothing when there's no wksht to copy yet. */
  private fun forPen(context: Context): File? {
    val copy = File(context.filesDir, "pen.test/pen.test.wksht.pdf")
    if (copy.isFile) return copy
    val from = Store.anyWksht(context) ?: return null
    copy.makeFolder()
    val part = File("${copy.path}.tmp")
    from.copyTo(part, overwrite = true)
    Store.settle(part)
    Store.put(from = part, to = copy)
    return copy
  }

  private fun showCopy(activity: Activity, copy: File) {
    say(
      activity,
      "This is a copy, for trying the pen. Nothing you write here reaches your wkshts.",
    )
    activity.startActivity(
      Intent(activity, WkshtActivity::class.java)
        .putExtra("copy", copy.path)
        .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION),
    )
  }

  /**
   * Asks about a wksht that changed here and in OneDrive.
   *
   * Nothing happens to either one until you choose. Going back leaves it for later. closed: hears
   * that the question is closed, and whether that's to compare the two.
   */
  fun choose(
    activity: Activity,
    path: String,
    question: JSONObject? = Asks.all(activity).optJSONObject(path),
    closed: (isCompared: Boolean) -> Unit = {},
  ) {
    if (question?.has("pick") != false) return
    var isCompared = false
    val name = path.substringAfterLast('/')
    val here = question.optString("here")
    val there = question.optString("there")
    val mine = whenIn(question.optLong(MINE))
    val theirs = whenIn(question.optLong(THEIRS))
    val builder = AlertDialog.Builder(activity)
    if (question.optString(DAMAGED).isNotEmpty()) {
      damaged(builder, path, question)
    } else if (there.isEmpty()) {
      builder
        .setTitle("This ${Note.word(path)} is gone from OneDrive")
        .setMessage(
          "$name\n\nThe one on this device$mine may have writing that's nowhere else. Keeping it " +
            "puts it back in OneDrive. If you delete it, a copy with writing on it stays in " +
            "Settings for ${Kept.DAYS} days.",
        )
        .setPositiveButton("Keep it") { _, _ ->
          Sync.answer(context = activity, path = path, pick = MINE, here = here, there = there)
        }
        .setNeutralButton("Delete it here") { _, _ ->
          Sync.answer(context = activity, path = path, pick = THEIRS, here = here, there = there)
        }
    } else {
      builder
        .setTitle("This ${Note.word(path)} changed in two places")
        .setMessage(
          listOf(
              name,
              "It changed on this device$mine and in OneDrive$theirs. Nothing happens to either one " +
                "until you choose.",
              "Compare shows them side by side, and there you can keep one. Keep both puts this " +
                "device's beside the other, under a name of its own.",
            )
            .joinToString("\n\n"),
        )
        .setPositiveButton("Compare") { _, _ ->
          isCompared = true
          CompareActivity.ask(activity, path)
        }
        .setNegativeButton("Later", null)
        .setNeutralButton("Keep both") { _, _ ->
          Sync.answer(context = activity, path = path, pick = "both", here = here, there = there)
        }
    }
    val dialog = builder.setOnDismissListener { closed(isCompared) }.create()
    still(dialog)
    onlyItsOwn(dialog)
  }

  /** Asks about a file that a crash or a full disk left broken, here or in OneDrive (Damage). */
  private fun damaged(builder: AlertDialog.Builder, path: String, question: JSONObject) {
    val here = question.optString("here")
    val there = question.optString("there")
    val isHere = question.optString(DAMAGED) == Damage.HERE
    val fault = if (question.optString("fault") == Damage.EMPTY) "is empty" else "can't be read"
    val isWksht = Rules.yours(path) && !Rules.added(path) && path.endsWith(".pdf")
    val word = if (isWksht) Note.word(path) else "file"
    val pick = { pick: String ->
      DialogInterface.OnClickListener { _, _ ->
        Sync.answer(
          context = builder.context,
          path = path,
          pick = pick,
          here = here,
          there = there,
        )
      }
    }
    val says =
      when {
        !isHere ->
          "OneDrive's $fault. The one on this device is whole" + whenIn(question.optLong(MINE))
        there.isEmpty() -> "The one on this device $fault, and OneDrive has none"
        else ->
          "The one on this device $fault. OneDrive's is whole" + whenIn(question.optLong(THEIRS))
      }
    builder
      .setTitle("This $word is damaged" + if (isHere) "" else " in OneDrive")
      .setMessage(
        listOf(
            path.substringAfterLast('/'),
            "$says. Nothing is sent or replaced until you choose.",
            "A crash or a full disk can leave a file empty or cut short.",
          )
          .joinToString("\n\n"),
      )
      .setNegativeButton("Later", null)
    when {
      !isHere ->
        builder
          .setPositiveButton("Send this device's", pick(MINE))
          .setNeutralButton("Take OneDrive's", pick(THEIRS))
      there.isEmpty() -> builder.setPositiveButton("Send it anyway", pick(MINE))
      else ->
        builder
          .setPositiveButton("Get OneDrive's back", pick(THEIRS))
          .setNeutralButton("Send it anyway", pick(MINE))
    }
  }

  /**
   * Leaves out a second tap that was meant for the question before, at the same place.
   *
   * It goes by when the finger came down, so a slow device never takes one for the other.
   */
  @SuppressLint("ClickableViewAccessibility") // a tap that counts still gets to the button
  private fun onlyItsOwn(dialog: AlertDialog) {
    val from = SystemClock.uptimeMillis() + ViewConfiguration.getDoubleTapTimeout()
    for (which in listOf(BUTTON_POSITIVE, BUTTON_NEGATIVE, BUTTON_NEUTRAL)) {
      dialog.getButton(which)?.setOnTouchListener { _, touch -> touch.downTime < from }
    }
  }

  private fun whenIn(time: Long) = if (time > 0) " (${Kept.time(time)})" else ""

  /** Asks about a wksht that was replaced and is still kept (Kept). */
  fun kept(activity: Activity, one: Kept.One) {
    val isThere = Store.file(activity, one.path) != null
    val whose = if (one.isTheirs) "This was OneDrive's version" else "This was on this device"
    val what =
      if (isThere) {
        "Putting it back replaces the one there now, here and in OneDrive. That one is kept in " +
          "turn, if there's writing on it."
      } else {
        "That wksht isn't here anymore. Putting it back puts it in OneDrive again too."
      }
    still(
      AlertDialog.Builder(activity)
        .setTitle("Put this ${Note.word(one.path)} back?")
        .setMessage("${one.name}\n\n$whose until ${one.time}. $what")
        .setPositiveButton("Put it back") { _, _ -> back(activity, one) }
        .setNegativeButton("Cancel", null)
        .setNeutralButton(if (isThere) "Compare" else "Look at it") { _, _ ->
          if (isThere) {
            CompareActivity.look(activity, one)
          } else {
            val now = Kept.find(activity, one.file.name) ?: one
            read(activity, now.place, Intent().putExtra("title", one.name))
          }
        }
        .create(),
    )
  }

  /** Puts such a one back, and says how that went once it did: also when you've left the screen. */
  fun back(activity: Activity, one: Kept.One) {
    thread {
      val said =
        try {
          if (Kept.back(activity, one)) "It's back." else "That wksht is open. Close it first."
        } catch (e: IOException) {
          "It couldn't be put back: ${e.words}"
        }
      say(activity, said)
    }
  }

  /** Shows a dialog with no animation. */
  fun still(dialog: AlertDialog) {
    val context = dialog.context
    still(
      dialog = dialog,
      fill = Look.color(context, R.color.card),
      edge = Look.color(context, R.color.line),
    )
  }

  /** The same, in other colors. */
  fun still(dialog: AlertDialog, fill: Int, edge: Int) {
    dialog.window?.let { window ->
      window.setWindowAnimations(0)
      Look.glass(window, fill, edge)
    }
    dialog.show()
  }

  /** Closes a screen with no animation: as the last thing it does. */
  fun still(activity: Activity) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      activity.overrideActivityTransition(Activity.OVERRIDE_TRANSITION_CLOSE, 0, 0)
    } else {
      @Suppress("DEPRECATION") // an older Android has only this
      activity.overridePendingTransition(0, 0)
    }
  }

  /** Says that what you wrote is beside a newer one, under this name. */
  fun aside(activity: Activity, path: String?, name: String) {
    say(
      activity,
      "This ${Note.word(path)} changed on another device while it was open. Your writing " +
        "is in a copy beside it: $name",
    )
  }

  /** Says the same of what only got there after its screen was gone (Unsaved). */
  fun aside(activity: Activity) {
    for (path in Unsaved.aside(activity)) aside(activity, path, path.substringAfterLast('/'))
  }

  /** Says something at the bottom of the screen. */
  fun say(activity: Activity, text: String) {
    activity.runOnUiThread { Toast.makeText(activity, text, Toast.LENGTH_LONG).show() }
  }
}
