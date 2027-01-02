package study.pane.sync

import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread
import kotlin.random.Random

/**
 * Three devices and a computer change the same files at random, and sync at random.
 *
 * Also in the middle of each other's syncs, with OneDrive failing now and then, and with Android
 * ending the app at any moment. Then everything settles, and it's checked that nothing anyone wrote
 * is gone, that nothing was put aside without you having chosen, and that all of them have the
 * same.
 *
 * Each round is made from its number, so one that goes wrong can mostly be run again by it: what
 * two of them do at the very same moment can come in another order.
 */
internal class Round(number: Long) : Devices("$number") {
  private val random = Random(number)

  /** The strokes that may be left with only a kept copy: you, or the computer, let go of them. */
  private val given = ConcurrentHashMap.newKeySet<String>()

  /** How often each marked something done. */
  private val done = ConcurrentHashMap<String, Int>()
  private var versions = 0
  private var depth = 0

  /** Whether nothing happens by itself. */
  @Volatile private var isCalm = true

  @Synchronized private fun chance(of: Double) = random.nextDouble() < of

  @Synchronized private fun <T> pick(from: List<T>) = from.random(random)

  @Synchronized private fun percent() = random.nextInt(100)

  @Synchronized private fun version() = ++versions

  /** Goes through it. */
  fun run() {
    for (n in 1..WKSHTS) cloud.put(path = wksht(n), text = "%PDF version ${version()}")
    cloud.put(path = "study.pane/cloud.sync/tablet/snapshot.json", text = "{}")
    for (who in NAMES) {
      start(who)
      val said = sync(who)
      expect(said.isEmpty()) { "the first sync: $said" }
    }
    isCalm = false
    cloud.meanwhile = ::meanwhile
    repeat(60) { something(during = null) }

    isCalm = true
    for (who in NAMES) {
      open(who, null)
      this[who].busy(on = false)
    }
    val isSettled = generateSequence(::settles).take(25).contains(true)
    expect(isSettled) { "it never settled" }
    nothingLost()
    clear()
  }

  // ---- what happens

  /** Has one of them do something. During: the device that's in the middle of a sync, if any. */
  private fun something(during: String?) {
    val who = pick(NAMES)
    val device = this[who]
    val what = percent()
    when {
      what < 34 -> writeSomewhere(who, isAlone = who != during)
      what < 42 -> {
        val count = done.getOrDefault(who, 0) + 1
        done[who] = count
        device.progress(course = Devices.COURSE, text = """{"n":$count}""")
      }
      what < 50 -> {
        val its = wkshts(device)
        open(who, if (device.current != null || its.isEmpty()) null else pick(its))
      }
      what < 60 -> answer(who)
      what < 66 -> computer()
      what < 76 -> device.busy(on = false)
      who != during -> sync(who)
    }
  }

  private fun wkshts(device: Device) =
    device.files().keys.filter { device.isYours(it) && it.endsWith(".pdf") }

  /** Alone: no sync of its own is under way, so the app can be ended right here. */
  private fun writeSomewhere(who: String, isAlone: Boolean) {
    val device = this[who]
    val its = wkshts(device)
    val isNew = its.isEmpty() || chance(0.1) && NOTES !in its
    val path = device.current ?: if (isNew) NOTES else pick(its)
    if (isAlone && chance(ENDS)) {
      writeAndEnd(who, path)
    } else {
      write(who, path, fails = chance(FAILS))
    }
  }

  private fun answer(who: String) {
    val device = this[who]
    for ((path, question) in device.asks()) {
      val there = cloud.text(path)
      val any = pick(listOf("mine", "theirs", "both"))
      val pick = if (any == "both" && there == null) "mine" else any // it isn't offered then
      val here = strokes(device.files()[path])
      if (device.answer(path, pick, question)) {
        if (pick == "mine") given += strokes(there)
        if (pick == "theirs") given += here
        story += "$who chooses $pick for $path"
      }
    }
  }

  /** Has the computer build a wksht again, take one away, or make something else. */
  private fun computer() {
    if (chance(0.2)) {
      progress()
      return
    }
    if (chance(0.3)) {
      pages()
      return
    }
    val wksht = wksht(pick((1..WKSHTS).toList()))
    val what = percent()
    if (what < 60) {
      val answers = "test.999/product/wksht.answers/lec/ch.01/a.wksht.answers.pdf"
      cloud.put(path = answers, text = "%PDF answers ${version()}")
      return
    }
    val isBuilt = what < 90
    val new = "%PDF version ${version()}"
    synchronized(cloud) {
      // What's written on that version is only kept: you're asked before a wksht is built again
      given += strokes(cloud.text(wksht))
      if (isBuilt) cloud.put(path = wksht, text = new) else cloud.remove(wksht)
    }
    story += "the computer ${if (isBuilt) "builds" else "takes away"} $wksht"
  }

  /** Has someone take a device's own progress away in OneDrive, or put an older one back. */
  private fun progress() {
    val who = pick(NAMES)
    val count = done[who] ?: return
    val isGone = chance(0.5)
    val older = pick((1..count).toList())
    if (isGone) {
      cloud.remove(progress(who))
    } else {
      cloud.put(path = progress(who), text = "{\"n\":$older}")
    }
    story += "$who's progress is ${if (isGone) "gone" else "number $older again"} in OneDrive"
  }

  /**
   * Has the computer make the pages for a class ahead of time.
   *
   * They're taken away again when the class moves, but only with nothing on them.
   */
  private fun pages() {
    synchronized(cloud) {
      when (cloud.text(NOTES)) {
        null -> cloud.put(path = NOTES, text = Cloud.pages)
        Cloud.pages -> cloud.remove(NOTES)
        else -> return
      }
    }
    story += "the computer makes the notes' pages, or takes the empty ones away"
  }

  // ---- in the middle of a sync

  private fun meanwhile(who: String, what: String, isAfter: Boolean) {
    try {
      happens(who, what, isAfter)
    } catch (e: AssertionError) {
      if (fault == null) fault = e.cause ?: e
      throw e
    }
  }

  private fun happens(who: String, what: String, isAfter: Boolean) {
    expect(who in busy || cloud.isDead(who)) { "$who is at work after its sync ended: $what" }
    if (isCalm) return
    if (cloud.isDead(who)) throw Cloud.Ended()
    val time = "${if (isAfter) "after" else "before"} $what"
    // only there nothing else of that device is at work
    val isAlone = what.startsWith("since") || what.startsWith("upload")
    if (isAlone && chance(0.03)) {
      story += "$who is ended $time"
      cloud.end(who)
    }
    if (chance(0.02)) {
      story += "$who loses the network $time"
      throw IOException("the network went away")
    }
    val path = what.substringAfter(delimiter = ' ', missingDelimiterValue = "")
    // the very file that's on its way
    if ("/product/" in path && this[who].isYours(path) && chance(0.25)) {
      if (chance(0.7)) {
        write(who, path, fails = chance(FAILS))
      } else if (this[who].current == null) {
        open(who, path)
      }
    }
    between(who)
  }

  /** Has something else happen in between, though never more than one thing at a time. */
  private fun between(who: String) {
    synchronized(this) {
      if (depth > 0 || !chance(0.12)) return
      depth++
    }
    var wrong: Throwable? = null
    // on its own: the app may interrupt this one
    val other = thread(start = false) { something(during = who) }
    other.setUncaughtExceptionHandler { _, e -> wrong = e }
    other.start()
    while (other.isAlive) {
      try {
        other.join()
      } catch (_: InterruptedException) {
        continue // it still has to end
      }
    }
    synchronized(this) { depth-- }
    wrong?.let { throw it as? AssertionError ?: AssertionError(it) }
  }

  // ---- the end of it

  /** Has all of them sync and answer once more, and says whether there's nothing left to do. */
  private fun settles(): Boolean {
    var isSettled = true
    for (who in NAMES) {
      val said = said(who)
      expect(said.isEmpty()) { "$who says, with nothing in its way: $said" }
      if (this[who].asks().isNotEmpty()) {
        answer(who)
        isSettled = false
      }
      if (this[who].waiting() > 0) isSettled = false
    }
    return isSettled && NAMES.all(::isSame)
  }

  /**
   * Has one sync, on Windows a few times if it has to.
   *
   * Its virus scanner holds a file that was just written, and then no file can take its place.
   * Android and GitHub's computers never do that. The app says so and goes on with the next sync,
   * as here.
   */
  private fun said(who: String): String {
    var said = sync(who)
    val isWindows = File.separatorChar == '\\'
    repeat(5) {
      if (isWindows && "AccessDeniedException" in said) {
        Thread.sleep(100)
        said = sync(who)
      }
    }
    return said
  }

  private fun isSame(who: String) = this[who].files() == cloud.files()

  private fun nothingLost() {
    val there = cloud.files()
    val up = there.values.flatMap(::strokes).toSet()
    val here = NAMES.flatMap { this[it].files().values + this[it].kept().values }
    val lost = written - up - here.flatMap(::strokes).toSet()
    expect(lost.isEmpty()) { "gone everywhere: $lost" }
    val aside = written - up - given
    expect(aside.isEmpty()) { "left with only a kept copy, though nobody chose that: $aside" }
    for (who in NAMES) {
      val progress = there[progress(who)]
      val count = done[who]
      expect(count == null || progress == """{"n":$count}""") {
        "$who's progress isn't the newest in OneDrive"
      }
    }
  }

  private companion object {
    const val WKSHTS = 3

    /** How many of the saves have to be tried again. */
    const val FAILS = 0.1

    /** How many of them never are, since the app is ended before that. */
    const val ENDS = 0.05
  }
}
