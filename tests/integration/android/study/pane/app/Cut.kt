package study.pane.app

import java.io.File

/**
 * A save that was cut short, as on a device that's full: it never takes the wksht's place.
 *
 * Android's PDF reader puts together what's left of a broken file. It must never count all its
 * pages then though something that was written on them is gone.
 */
internal class Cut(private val on: Inside) {
  private val folder = File(on.targetContext.cacheDir, "cut")

  /** Does all of it. */
  fun run() {
    val its = Penned(on)
    repeat(STROKES) { its.write(its.stroke(x = 100f, y = 100f + 20 * it)) }
    on.main { its.desk.saves.save() }
    on.wait("it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
    val whole = File(Store.here(on.targetContext), Inside.WKSHT).readBytes()
    on.close(its.screen)
    folder.mkdirs()
    try {
      val wrong = cuts(whole.size).filter { !isSafe(whole, it) }
      check(wrong.isEmpty()) { "of ${whole.size} bytes, it took it with only $wrong" }
      check(keeps(whole)) { "it didn't take the whole one" }
    } finally {
      folder.deleteRecursively()
    }
  }

  /** Gives where it's cut: all along the file, and at each of its last bytes. */
  private fun cuts(size: Int): List<Int> =
    (0 until size step size / PLACES) + (size - END until size - 1)

  /** Says whether it was refused, or has all that was written: the last bytes only say where. */
  private fun isSafe(whole: ByteArray, size: Int): Boolean =
    !keeps(whole.copyOf(size)) || Held.written(wksht()).size == STROKES

  private fun wksht() = File(folder, "wksht.pdf")

  /** Has this take the place of a wksht, and says whether it did. */
  private fun keeps(save: ByteArray): Boolean {
    val before = File(Store.here(on.targetContext), Inside.WKSHT).readBytes()
    wksht().writeBytes(before)
    val paper =
      Paper(
        context = on.targetContext,
        file = wksht(),
        path = null,
        isFresh = false,
        count = WkshtActivity::count,
      )
    val part = File(folder, "wksht.pdf.tmp")
    part.writeBytes(save)
    val isKept = runCatching { paper.keep(part) }.isSuccess
    if (!isKept) check(wksht().readBytes().contentEquals(before)) { "the wksht isn't what it was" }
    paper.close()
    return isKept
  }

  private companion object {
    const val STROKES = 5
    const val PLACES = 60
    const val END = 60
  }
}
