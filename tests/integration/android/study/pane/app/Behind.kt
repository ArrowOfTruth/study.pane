package study.pane.app

import android.content.Intent
import android.os.Handler
import android.os.SystemClock
import androidx.pdf.annotation.content.StampAnnotation
import java.io.File
import kotlin.math.abs

/**
 * A save that fails once you've pressed Home: it's tried again without the screen.
 *
 * It fails for real here, in both ways it can: nothing can be written at all, as when the storage
 * is full, or it can be written, but not put in its place. Then it's kept (Unsaved).
 */
internal class Behind(private val on: Inside) {
  private var its = Penned(on)
  private val context = on.targetContext
  private val place = File(Store.here(context), Inside.WKSHT)

  /** Where a save is written first, and kept when it can't get into its place. */
  private val unsaved = File(context.filesDir, "unsaved")

  /** Does all of it. */
  fun run() {
    kept()
    full()
    front()
    closes()
    on.close(its.screen)
  }

  /** Has nothing be written, or lets it again. */
  private fun blocks(on: Boolean) {
    check(unsaved.isDirectory && unsaved.setWritable(!on))
  }

  private fun home() {
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    context.startActivity(home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    on.wait("Home") { !its.screen.isFront }
  }

  private fun saved(what: String) {
    on.wait(what) { its.desk.saves.isDone() && !its.sheet.isChanged() }
  }

  /** Writes at a height, without waiting for anything. */
  private fun writes(at: Float) {
    on.main { its.undo.add(listOf(its.stroke(x = 100f, y = at))) }
  }

  /** Checks at which heights there's something. */
  private fun has(what: String, vararg y: Float) {
    its.has(y.size)
    val there = its.all().map { (it.annotation as StampAnnotation).bounds.centerY() }.sorted()
    val isSame = there.zip(y.toList()).all { (one, other) -> abs(one - other) < NEAR }
    check(isSame) { "$what: there's something at $there, and not at ${y.toList()}" }
  }

  private fun again() {
    on.close(its.screen)
    its = Penned(on)
  }

  private fun waits(): Boolean =
    Its(its.desk.saves).run { get<Handler>("main").hasCallbacks(get("later")) }

  /** How many in a row have failed in the back. */
  private fun fails(): Int = Its(its.desk.saves).get("fails")

  /**
   * It can't get into its place: what came while it was under way is kept too, right away.
   *
   * Android can end the app at any time then. Once it can, it's all in its place, by itself.
   */
  private fun kept() {
    val folder = checkNotNull(place.parentFile)
    writes(at = 300f)
    synchronized(Store.lock) {
      on.main { its.desk.saves.save() }
      on.wait("a save") {
        its.desk.saves.isWriting && !its.sheet.isApplyEditsInProgress && !its.undo.isBusy
      }
      writes(at = 340f)
      home()
      check(folder.setWritable(false))
    }
    val copy = File(context.cacheDir, "kept.pdf")
    try {
      SystemClock.sleep(SOON)
      check(!on.main(its.desk.saves::isDone)) { "it got into its place" }
      check(!on.has("Try again")) { "it asks from the back" }
      val all = unsaved.listFiles().orEmpty()
      all.single().copyTo(copy, overwrite = true)
    } finally {
      check(folder.setWritable(true))
    }
    saved("it's in its place by itself")
    check(!its.screen.isFront) { "it came back" }
    check(unsaved.listFiles().orEmpty().isEmpty())
    on.close(its.screen)
    its = Penned(on) { putExtra("copy", copy.path) }
    has("kept", 300f, 340f)
    again()
    has("in its place", 300f, 340f)
  }

  /** The storage is full: it's tried until there's room, less and less often. */
  private fun full() {
    writes(at = 380f)
    blocks(on = true)
    home()
    SystemClock.sleep(SOON)
    check(!on.main(its.desk.saves::isDone)) { "it was written after all" }
    blocks(on = false)
    saved("it's saved in the back")
    check(!its.screen.isFront && !waits()) { "it came back, or is still tried" }
    again()
    has("once there was room", 300f, 340f, 380f)
  }

  /**
   * You come back: from then on it's tried as always.
   *
   * And when you leave again, it starts over: the next try is right away, and not after the longer
   * pause it had come to.
   */
  private fun front() {
    writes(at = 420f)
    blocks(on = true)
    home()
    on.wait("it's failed more than once") { fails() > 1 }
    back()
    on.wait("in front") { its.screen.isFront && !waits() && fails() == 0 }
    home()
    SystemClock.sleep(SOON)
    check(on.main(::fails) == 2) { "it failed ${on.main(::fails)} times, not at once and again" }
    back()
    blocks(on = false)
    saved("it's saved in front")
    again()
    has("once you were back", 300f, 340f, 380f, 420f)
  }

  private fun back() {
    val back = Intent(context, WkshtActivity::class.java)
    context.startActivity(
      back.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
    )
    on.wait("in front", its.screen::isFront)
  }

  /** It's closed: nothing is tried anymore. Here the next time would be in ten minutes. */
  private fun closes() {
    writes(at = 460f)
    blocks(on = true)
    home()
    on.wait("it's tried again") { waits() }
    on.main { Its(its.desk.saves).set("fails", MANY) }
    on.wait("the longest pause") { fails() > MANY && waits() }
    on.main(its.screen::finish)
    on.wait("closed", its.screen::isDestroyed)
    check(!on.main(::waits)) { "it's tried without its screen" }
    blocks(on = false)
    its = Penned(on)
  }

  private companion object {
    /** How far off a height can be, in points. */
    const val NEAR = 6f

    /** Long enough for the first two tries, and not for the one after them, in ms. */
    const val SOON = 3000L

    /** So many failed that it waits the longest (Saves). */
    const val MANY = 8
  }
}
