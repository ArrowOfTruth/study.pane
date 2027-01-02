package study.pane.app

import java.io.File
import java.io.IOException

/**
 * What goes wrong in the app is in this device's log, a line for each.
 *
 * device_log.py has the rest: what ended the app, and where the log goes.
 */
internal class Logged(private val on: Inside) {
  private val context = on.targetContext

  private fun lines(): List<String> =
    File(Store.here(context), "${Rules.LOGS}${Store.device()}")
      .listFiles()
      ?.asSequence()
      .orEmpty()
      .sorted()
      .flatMap(File::readLines)
      .toList()

  /** Waits until the log has just these of a kind, without when they were written. */
  private fun has(kind: String, vararg words: String) {
    val its = { lines().map { it.split(" | ").drop(2) }.filter { it.first() == kind } }
    on.wait("$kind in the log") { its().size >= words.size }
    val now = its().map { it.drop(1).joinToString(" | ") }
    check(now == words.toList()) { "$kind: $now" }
  }

  /** A save that fails is a line with the reason, however often it does, and so is the next one. */
  fun saves() {
    val pen = Penned(on)
    pen.write(pen.stroke(x = 100f, y = 100f))
    val saves = pen.desk.saves
    repeat(3) { on.main { saves.failed(IOException(FULL)) } }
    on.main { saves.failed(IllegalStateException(TYPED)) }
    on.main { saves.save() }
    on.wait("it's saved") { saves.isDone() }
    on.close(pen.screen)
    has("save works again", "${Inside.WKSHT}: after 4 that failed")
    val failed = lines().filter { " | save failed | " in it }
    check(failed.size == 2) { "$failed" }
    check(failed.first().endsWith("| ${Inside.WKSHT}: IOException: $FULL")) { failed.first() }
    val place = "IllegalStateException at study.pane.app.Logged"
    check(place in failed.last() && TYPED !in failed.last()) { failed.last() }
    check(lines().none { TYPED in it })
    others()
  }

  /** What's missing, damaged, or there twice. The places that say so have tests of their own. */
  private fun others() {
    val waits = Waits(File(context.cacheDir, "logged"), Quick)
    waits.hold(kind = "damaged", changes = """{"notes test.999 0": "$TYPED"}""")
    has("set aside", "what waited and is damaged: notes test.999 0")
    val note = "lec/2027-01-19"
    repeat(2) { DeviceLog.both(course = "test.999", key = note, at = 0) }
    DeviceLog.both(course = TYPED, key = note, at = 0) // that's no course, so it's not written
    DeviceLog.say(kind = "last", words = "")
    on.wait("the last line") { lines().any { " | last |" in it } }
    val both = lines().filter { " | both texts kept | " in it }
    check(both.size == 1 && "test.999, $note, typed at 19" in both.first()) { "$both" }
  }

  private object Quick : Waits.Disk {
    override fun settle(file: File) = Unit

    override fun settleNames(folder: File) = Unit
  }

  /** An error that nobody catches, on a thread of the app's own. It ends the app. */
  fun throws() {
    on.open(MainActivity::class)
    Thread { error(TYPED) }.start()
    on.wait("the end of the app") { false }
  }

  private companion object {
    const val FULL = "write failed: ENOSPC (No space left on device)"
    const val TYPED = "what I typed"
  }
}
