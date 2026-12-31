package study.pane.app

import android.content.Context
import android.content.res.Configuration.ORIENTATION_LANDSCAPE
import android.content.res.Configuration.ORIENTATION_PORTRAIT
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.PdfEditApplyException
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.RemoveDraftEditOperation
import androidx.pdf.annotation.content.StampAnnotation
import java.io.File
import java.io.IOException
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlinx.coroutines.runBlocking

/**
 * A lot is erased, and taken out of the PDF a little at a time before the next save (Erased).
 *
 * Whatever comes between two of those steps, it ends with the same page and the same file as when
 * the save does all of it at once, and the pen can be used all the while.
 */
internal class Erasing(private val on: Inside) {
  private var its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)

  private val erased: Erased
    get() = Its(its.sheet).get(PART)

  private val steady: Steady
    get() = Its(its.sheet).get("steady")

  /** How many saves of the series came after two steps or more, which is what they're for. */
  private var deep = 0

  /** What's in the file while they're taken out. */
  private var was = ByteArray(0)

  /** The same, for the test after the app was ended. */
  private val kept = File(on.targetContext.filesDir, "erasing.pdf")

  /** Has the save do all of it by itself, as with a few. */
  private fun alone() = Its(its.sheet).set(PART, null)

  /** Something comes in the middle of it. */
  fun run() {
    pen()
    others()
    again()
    wrong()
    full()
    twice()
    leaves()
    on.close(its.screen)
  }

  // ---- strokes in a column, numbered from 0. The first of them are erased

  private fun y(which: Int) = TOP + APART * which

  private fun writes(which: Int) {
    its.write(its.stroke(x = LEFT, y = y(which)))
  }

  private fun rubs(which: IntRange) {
    val from = LEFT + 10 to y(which.first) - 6
    val to = LEFT + 10 to y(which.last) + 8
    its.drag(from, to, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    on.wait(RUBBED) { !its.desk.rub.isBusy() && !its.undo.isBusy }
  }

  private fun saves(what: String) {
    on.main { its.desk.saves.save() }
    on.wait("$what: it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
  }

  private fun step(forward: Boolean) {
    on.main { its.sheet.step(forward) }
    on.wait("the step") { !its.sheet.isWaiting() }
    its.rests()
  }

  /** Takes so many out of the PDF, as one step before a save does. */
  private fun takes(most: Int): Boolean {
    val erased = Its(its.sheet).find(PART) ?: return false // the save does all of it
    Its(erased).set("size", most)
    val isOn = on.main { its.sheet.takesOut(isNow = false) {} }
    on.wait("the end of it") { !its.sheet.isTakingOut() }
    return isOn
  }

  private fun out() = steady.taken().values.sumOf { it.size }

  /** Has all but the last two erased, and half of those taken out. */
  private fun starts() {
    while (its.all().isNotEmpty()) rubs(0..ALL + 4)
    saves(EMPTY)
    for (which in 0 until ALL) writes(which)
    saves("the strokes")
    Its(steady).get<MutableList<Long>>("began").clear() // here it's started more often than ever
    was = file.readBytes()
    rubs(0..ALL - 3)
    repeat(2) { takes(STEP) }
    check(out() == 2 * STEP) { "${out()} are taken out" }
    has("half taken out", ALL - 2, ALL - 1, isSaved = false)
  }

  /** The page has just these, in this order, and so does the file, or it's as it was before. */
  private fun has(what: String, vararg which: Int, isSaved: Boolean = true) {
    val there = its.all().map { (it.annotation as StampAnnotation).bounds.top }
    same("$what, on the page", there, which)
    if (isSaved) {
      same("$what, in the file", Held.written(file).map { it.place.top }, which)
    } else {
      check(file.readBytes().contentEquals(was)) { "$what: the file isn't as it was" }
    }
  }

  private fun same(what: String, there: List<Float>, which: IntArray) {
    val isSame =
      there.size == which.size &&
        there.zip(which.toList()).all { (at, its) -> abs(at - y(its)) < NEAR }
    check(isSame) { "$what: strokes at $there, and not ${which.map(::y)}" }
  }

  private fun ends(what: String, vararg which: Int) {
    has(what, *which, isSaved = false)
    saves(what)
    has(what, *which)
    check(out() == 0) { "$what: ${out()} still count as taken out" }
  }

  // ---- what comes in between

  /** What the pen, the eraser, and Undo do. */
  private fun pen() {
    starts()
    ends("nothing", ALL - 2, ALL - 1)
    starts()
    writes(ALL)
    takes(1)
    writes(ALL + 1)
    ends("two that were written", ALL - 2, ALL - 1, ALL, ALL + 1)
    starts()
    rubs(ALL - 2..ALL - 2)
    takes(1)
    ends("one more that was erased", ALL - 1)
    starts()
    step(forward = false)
    ends("an Undo", *IntArray(ALL) { it })
    starts()
    step(forward = false)
    takes(1)
    step(forward = true)
    takes(STEP)
    ends("an Undo and a Redo", ALL - 2, ALL - 1)
  }

  /** What isn't writing. */
  private fun others() {
    starts()
    kills()
    takes(1)
    ends("the PDF's program ended", ALL - 2, ALL - 1)
    starts()
    turn(1)
    takes(1)
    turn(0)
    ends("the tablet turned", ALL - 2, ALL - 1)
    starts()
    on.main { its.sheet.go(1) }
    on.wait("the other page") { its.sheet.page() == 1 }
    takes(1)
    on.main { its.sheet.go(0) }
    on.wait("the first page") { its.sheet.page() == 0 && its.sheet.isSized() }
    ends("another page", ALL - 2, ALL - 1)
  }

  /** It isn't put back again and again: then the save does it, as it does with a few. */
  private fun again() {
    starts()
    repeat(BACKS) {
      step(forward = false)
      check(takes(STEP)) { "nothing was put back" }
      check(out() == 0) { "${out()} weren't put back" }
      step(forward = true)
      takes(STEP)
    }
    step(forward = false)
    takes(STEP)
    step(forward = true)
    check(!takes(STEP)) { "it goes on and on" }
    ends("Undo again and again", ALL - 2, ALL - 1)
  }

  /** A step that fails, one too many, and a save that comes though something isn't erased. */
  private fun wrong() {
    starts()
    Its(steady).set(NAMES, mapOf(0 to emptyMap<String, String>()))
    check(takes(STEP) && steady.isGone()) { "it goes on, with what it doesn't know" }
    ends("a step that failed", ALL - 2, ALL - 1)
    starts()
    goesOnSince(LONGEST)
    check(takes(STEP) && out() == ALL - 2) { "after a while, ${out()} are taken out" }
    ends("it took long", ALL - 2, ALL - 1)
    starts()
    goesOnSince(LATEST)
    check(!takes(STEP)) { "it takes as long as it likes" }
    ends("it took too long", ALL - 2, ALL - 1)
    starts()
    val none = runCatching { runBlocking { steady.applyEdits(EditsDraft(emptyList())) } }
    check(none.exceptionOrNull() is IOException) { "one that isn't erased is gone: $none" }
    ends("nothing was erased any more", ALL - 2, ALL - 1)
    starts()
    val all = its.undo.erased().getValue(0) + NONE
    val names = Its(steady).get<Map<Int, Map<String, String>>>(NAMES)
    Its(steady).set(NAMES, mapOf(0 to names.getValue(0) + (NONE to NONE)))
    val part = runCatching {
      runBlocking { steady.applyEdits(EditsDraft(all.map { RemoveDraftEditOperation(it, 0) })) }
    }
    val at = (part.exceptionOrNull() as? PdfEditApplyException)?.failureIndex
    check(at == all.lastIndex) { "it took in ${at ?: "all"} of ${all.size}: $part" }
    ends("only a part was taken in", ALL - 2, ALL - 1)
  }

  /** It's as if the first step of this save had begun so many ms ago. */
  private fun goesOnSince(ms: Long) = Its(erased).set("began", SystemClock.uptimeMillis() - ms)

  /** The storage is full when it's to be written, and then the PDF's program ends, too. */
  private fun full() {
    starts()
    val held = Held(on, its)
    held.hold(Held.Step.WRITE) { throw IOException("no space left") }
    on.main { its.desk.saves.save() }
    on.wait(NOT_SAVED) { !its.desk.saves.isBusy() && !its.sheet.isTakingOut() }
    has("a full disk", ALL - 2, ALL - 1, isSaved = false)
    held.hold(null)
    kills()
    writes(ALL)
    rubs(ALL - 2..ALL - 2)
    saves("after a full disk")
    has("after a full disk", ALL - 1, ALL)
    held.ends()
  }

  /**
   * Two saves in a row don't get into the file, and more was erased before each of them.
   *
   * The PDF's program that's started then gets all of it once more, one after the other, and every
   * stroke has another name after each (Ended.later).
   */
  private fun twice() {
    starts()
    val held = Held(on, its)
    held.hold(Held.Step.WRITE) { throw IOException("no space left") }
    on.main { its.desk.saves.save() }
    held.comes(Held.Step.WRITE)
    on.wait(NOT_SAVED) { !its.desk.saves.isBusy() }
    its.rests()
    for (which in ALL until ALL + STEP) writes(which)
    rubs(ALL - 2..ALL)
    takes(1)
    check(out() == 1) { "${out()} are taken out for the second one" }
    held.hold(Held.Step.WRITE, does = ::kills)
    saves("after two that failed")
    held.ends()
    has("after two that failed", ALL + 1, ALL + 2)
    rubs(ALL + 1..ALL + 1)
    saves("one more after two that failed")
    has("one more after two that failed", ALL + 2)
  }

  /**
   * You leave it, or go Home. It's saved all the same, and opens so.
   *
   * What's left is taken out in one step then, before the save. If that fails, the save does it.
   */
  private fun leaves() {
    for (way in listOf("Home", "Back", "Home, and a step that fails")) {
      starts()
      if (way.endsWith("fails")) {
        Its(steady).set(NAMES, mapOf(0 to emptyMap<String, String>()))
      }
      val most = Most()
      on.main(most::begins)
      if (way == "Back") {
        on.main(its.screen::leave)
        on.wait("the wksht closed", its.screen::isDestroyed)
      } else {
        its.home()
        on.wait("$way: it's saved", its::isSaved)
        on.close(its.screen)
      }
      on.main(most::ends)
      val goal = if (way.endsWith("fails")) 2 * STEP else ALL - 2
      check(most.out == goal) { "$way: ${most.out} were taken out before the save" }
      its = Penned(on)
      has(way, ALL - 2, ALL - 1)
    }
  }

  private fun kills() {
    on.asks("shell kill -9 \$(pgrep -f app:androidx.pd[f])")
  }

  private fun turn(to: Int) {
    on.asks("shell wm user-rotation lock $to")
    val way = if (to == 0) ORIENTATION_LANDSCAPE else ORIENTATION_PORTRAIT
    on.wait("the tablet turned") { its.screen.resources.configuration.orientation == way }
    on.wait("the page in its place") { its.sheet.isSized() }
  }

  // ---- the app itself is ended

  /**
   * That happens with half of them taken out, and two that were written since.
   *
   * It's run twice. The first time it ends the app. The second time it sees what's there then: what
   * was saved before, whole. What wasn't saved yet is gone, as in any save.
   */
  fun stopped() {
    if (!kept.exists()) {
      starts()
      writes(ALL)
      writes(ALL + 1)
      kept.writeBytes(was)
      Process.killProcess(Process.myPid())
    }
    was = kept.readBytes()
    kept.delete()
    has("after the app was ended", *IntArray(ALL) { it }, isSaved = false)
    rubs(0..ALL - 3)
    takes(STEP)
    ends("the save after that", ALL - 2, ALL - 1)
    on.close(its.screen)
  }

  // ---- the same series of actions, both ways

  /**
   * Made by chance, but the same each time: with steps in between, and with the save alone.
   *
   * More of them would take longer than one test may.
   */
  fun chance(first: Int) {
    val inks = inks()
    on.close(its.screen)
    val empty = file.readBytes()
    deep = 0
    for (seed in first until first + SERIES) {
      val (atOnce, steps) =
        listOf(false, true).map { isTaking ->
          file.writeBytes(empty)
          its = Penned(on)
          its.rests()
          if (!isTaking) alone()
          plays(Random(seed), inks).also { on.close(its.screen) }
        }
      val at = atOnce.zip(steps).indexOfFirst { (one, other) -> one != other }
      check(at < 0) { "series $seed, action $at: ${atOnce[at]}\nbut in steps: ${steps[at]}" }
    }
    check(deep > 0) { "no save came after several steps" }
    its = Penned(on)
    on.close(its.screen)
  }

  /** Draws one with each kind of pen, with and without pressure, and gives their pieces. */
  private fun inks(): List<List<StampAnnotation>> {
    val kept = on.targetContext.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE)
    val level = Press.level()
    val all = PRESSES.flatMap { press ->
      PENS.map { pen ->
        on.main {
          Press.set(kept, press)
          use(pen)
        }
        val before = its.all().size
        val way = Array(LONG) { LEFT + 14 * it to TOP + it % 5 * 3 }
        its.pen(*way, end = MotionEvent.ACTION_UP)
        on.wait("$pen on its page") { !its.sheet.isDrawing() }
        its.all().drop(before).map { it.annotation as StampAnnotation }
      }
    }
    on.main { Press.set(kept, level) }
    check(all.none { it.isEmpty() }) { "one of them drew nothing" }
    check(all.any { it.size > 1 }) { "none of them has pieces" }
    repeat(all.size) { step(forward = false) }
    saves(EMPTY)
    return all
  }

  /** Does them all, and gives what's on the page after each, and in the file at the end. */
  private fun plays(by: Random, inks: List<List<StampAnnotation>>): List<String> {
    val seen = mutableListOf<String>()
    var steps = 0
    repeat(ACTIONS) { _ ->
      Its(its.desk.saves).set("firstInk", SystemClock.uptimeMillis()) // none comes by itself
      val x = by.nextInt(from = 10, until = 70) * 10f
      val y = by.nextInt(from = 10, until = 60) * 10f
      val count = by.nextInt(from = 1, until = 6)
      val what = CHANCES[by.nextInt(CHANCES.length)]
      when (what) {
        'w' -> {
          val pieces = inks[by.nextInt(inks.size)]
          val first = pieces.first().bounds
          val all = pieces.map { moved(it, right = x - first.left, down = y - first.top) }
          its.write(*all.toTypedArray())
        }
        'e' -> {
          val way = arrayOf(x to y, x + 40 to y + 60 * count)
          its.drag(*way, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
          on.wait(RUBBED) { !its.desk.rub.isBusy() && !its.undo.isBusy }
        }
        'u' -> step(forward = false)
        'r' -> step(forward = true)
        's' -> {
          if (steps > 1) deep++
          saves("a save")
        }
        else -> if (takes(count)) steps++
      }
      if (out() == 0) steps = 0 // it's saved, or something was undone
      seen += "$what ${its.all().map { place(it.annotation as StampAnnotation) }}"
    }
    saves("the last one")
    return seen + "the file: ${Held.written(file).map { place(it.place) }}"
  }

  private fun place(its: StampAnnotation) = "${place(its.bounds)} ${its.pdfObjects.size}"

  private fun place(its: RectF) =
    listOf(its.left, its.top, its.right, its.bottom).joinToString(":") { "${it.roundToInt()}" }

  // ---- the pen meanwhile

  /** While they're taken out you can write, and it's there after the save. */
  fun pause() {
    on.main { use("PENCIL 12 #0000DD") }
    val lines = List(LINES) { 200f + APART * it }
    for (y in lines) {
      its.pen(*Array(LONG) { 20f + 14f * it to y + it % 5 * 3 }, end = MotionEvent.ACTION_UP)
    }
    on.wait("all on its page") { !its.sheet.isDrawing() }
    saves("the pencil")
    wipes(lines.flatMap { listOf(10f to it + 6, 300f to it + 6) })
    on.main { use("PEN 2 #000000") }
    writes(0)
    val pulse = Pulse()
    on.main {
      its.desk.rest.forget() // it's as if you had stopped a while ago
      pulse.begins()
      its.desk.saves.save()
    }
    var count = 1
    while (on.main { its.sheet.isTakingOut() }) {
      val y = y(count % ALL)
      its.pen(700f to y, 740f to y, 780f to y, end = MotionEvent.ACTION_UP)
      count++
    }
    on.wait("it's saved") { its.desk.saves.isDone() && !its.desk.isOnItsWay() }
    on.main(pulse::ends)
    check(pulse.steps > 1) { "there were ${pulse.steps} steps" }
    check(!pulse.isHeld) { "the pen had to wait while they were taken out" }
    check(count > 1) { "nothing was written while they were taken out" }
    saves("what was written since")
    val there = its.all().size
    check(there == count) { "$there strokes are on the page, and not $count" }
    val written = Held.written(file).size
    check(written == count) { "$written strokes are in the file, and not $count" }
    on.close(its.screen)
  }

  private fun use(pen: String) {
    Its(its.desk.pens).call("use", Ink.of(pen))
  }

  /** Erases all that lies on this way. */
  private fun wipes(way: List<Pair<Float, Float>>) {
    its.drag(*way.toTypedArray(), end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    on.wait(RUBBED) { !its.desk.rub.isBusy() && !its.undo.isBusy }
    its.rests()
  }

  /**
   * What the strokes that are left are called after a step, which Erased has to keep to.
   *
   * A stroke's name is its place among all on the page. Each step has them count anew, so from the
   * front a second step takes out strokes nobody erased. From the back the names stay right.
   */
  fun names() {
    its.write(*Array(PIECES) { its.stroke(x = LEFT, y = y(it)) })
    saves("the strokes")
    on.close(its.screen)
    val back = left(isBack = true)
    val front = left(isBack = false)
    check(back == listOf(6, 7)) { "from the back, these are left: $back" }
    check(front == listOf(2, 3, 6, 7)) { "from the front, these are left: $front" }
  }

  /** Takes out the first six of the eight, two at a time, and gives which are left. */
  private fun left(isBack: Boolean): List<Int> {
    its = Penned(on)
    its.rests()
    val real = Its(steady).get<EditablePdfDocument>("real")
    val names = runBlocking { real.getAnnotationsForPage(0) }.map { it.key }.take(PIECES - 2)
    for (some in (if (isBack) names.reversed() else names).chunked(2)) {
      val draft = EditsDraft(some.map { RemoveDraftEditOperation(it, 0) })
      try {
        runBlocking { real.applyEdits(draft) }
      } catch (e: PdfEditApplyException) {
        Log.i(TAG, "$some can't be taken out, from the back: $isBack", e)
      }
    }
    val there = runBlocking {
      real.getAnnotationsForPage(1) // or it gives page 1 as it was before
      real.getAnnotationsForPage(0)
    }
    on.close(its.screen)
    return there.map {
      ((it.annotation as StampAnnotation).bounds.top - TOP).roundToInt() / APART.toInt()
    }
  }

  private fun moved(of: StampAnnotation, right: Float, down: Float): StampAnnotation {
    val shapes =
      of.pdfObjects.filterIsInstance<PathPdfObject>().map { shape ->
        val places =
          shape.inputs.map { PathInput(x = it.x + right, y = it.y + down, command = it.command) }
        PathPdfObject(shape.brushColor, shape.brushWidth, places)
      }
    return StampAnnotation(0, RectF(of.bounds).apply { offset(right, down) }, shapes)
  }

  /** Looks all the time how many were taken out, and whether the pen has to wait meanwhile. */
  private inner class Pulse : Runnable {
    private val main = Handler(Looper.getMainLooper())
    private var gone = 0

    /** How many times some more of them were taken out. */
    var steps = 0
      private set

    var isHeld = false
      private set

    fun begins() {
      main.post(this)
    }

    fun ends() {
      main.removeCallbacks(this)
    }

    override fun run() {
      val out = out()
      if (out > gone) steps++
      gone = out
      val isHolding = Its(its.desk.hand).get<Boolean>("isHolding")
      isHeld = isHeld || its.sheet.isTakingOut() && isHolding
      main.post(this)
    }
  }

  /** Looks all the time how many are taken out, and keeps the most. */
  private inner class Most : Runnable {
    private val main = Handler(Looper.getMainLooper())
    private val steady = this@Erasing.steady

    var out = 0
      private set

    fun begins() {
      main.post(this)
    }

    fun ends() {
      main.removeCallbacks(this)
    }

    override fun run() {
      out = steady.taken().values.sumOf { it.size }.coerceAtLeast(out)
      main.post(this)
    }
  }

  private companion object {
    const val TAG = "pane"

    /** Where the strokes of the column are, in points, how many, and how many go in a step. */
    const val LEFT = 100f
    const val TOP = 60f
    const val APART = 20f
    const val ALL = 14
    const val STEP = 3
    const val NEAR = 3f

    /**
     * What it says when all is erased, and what it waits for, and where the names are kept
     * (Steady).
     */
    const val EMPTY = "an empty page"
    const val RUBBED = "the end of the rub"
    const val NAMES = "names"

    /** How many places a stroke has with which pencil makes pieces of it, and how many lines. */
    const val LONG = 20
    const val LINES = 5

    /** What it waits for when the save fails. */
    const val NOT_SAVED = "that it isn't saved"

    /** What the sheet calls the part that takes them out. */
    const val PART = "erased"

    /** What no stroke is called. */
    const val NONE = "999"

    /** How often it's put back, and how long it can take, in ms (Erased). */
    const val BACKS = 2
    const val LONGEST = 60_001L
    const val LATEST = 120_001L

    val PENS = listOf("PEN 3 #000000", "PENCIL 12 #0000DD", "HIGHLIGHTER 8 #FFFF00")
    val PRESSES = listOf(0, 5)

    /** How many series there are, of how many actions: write, erase, undo, redo, save, a step. */
    const val SERIES = 2
    const val ACTIONS = 50
    const val CHANCES = "wwwwweeeeuurssttttttt"

    /** How many pieces the PDF has when it's asked what it calls them. */
    const val PIECES = 8
  }
}
