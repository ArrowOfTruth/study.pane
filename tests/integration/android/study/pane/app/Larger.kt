package study.pane.app

import android.graphics.Color
import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.ScrollView
import android.widget.TextView
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket

/**
 * Text that's set larger on the device, on the screens that aren't pages: every word stays whole.
 *
 * In Settings, over a wksht that changed in two places, and where any color is picked. Nothing is
 * laid out another way with the text as it comes. On a phone's screen (inside.py).
 */
internal class Larger(private val on: Inside) {
  private val context = on.targetContext
  private val here = File(Store.here(context), Inside.WKSHT)

  /** Does all of it. */
  fun run() {
    ServerSocket(0, 9, InetAddress.getLoopbackAddress()).use { silent ->
      // OneDrive's version never comes, so the bars stay while they're looked at
      Inside.signIn(context, "http://127.0.0.1:${silent.localPort}")
      Inside.pdf(here, Color.WHITE)
      val wrong = mutableListOf<String>()
      for (scale in listOf("1.0", "1.3", "2.0")) {
        on.asks("shell settings put system font_scale $scale")
        val size = scale.toFloat()
        on.wait("text $scale times as large") { context.resources.configuration.fontScale == size }
        wrong += settings(size).map { "$scale, Settings: $it" }
        wrong += choose(size).map { "$scale, two versions: $it" }
        wrong += back().map { "$scale, an old version: $it" }
        wrong += color(size).map { "$scale, any color: $it" }
      }
      check(wrong.isEmpty()) { wrong.joinToString("\n", prefix = "\n") }
    }
  }

  private fun settings(scale: Float): List<String> {
    val screen = on.open(DriveActivity::class)
    val all = screen.window.decorView
    val wrong = wrong(all)
    if (scale == 1f) {
      isInLine(all, "Settings", "GitHub", "Done")
      isInLine(all, "Mobile + Wi-Fi", "Wi-Fi only")
    }
    on.close(screen)
    return wrong
  }

  /** Both versions of one that's asked about, on a phone one at a time. */
  private fun choose(scale: Float): List<String> {
    Asks.take(context, emptyMap())
    val its = Asks.question(here = "a", there = "b").put("mine", 1L).put("theirs", 1L)
    Asks.take(context, mapOf(Inside.WKSHT to its))
    val screen = on.open(CompareActivity::class) { putExtra("path", Inside.WKSHT) }
    val all = screen.window.decorView
    val wrong = wrong(all).toMutableList()
    if (scale == 1f) {
      isInLine(all, "This device's", "OneDrive's", "Keep both")
      isInLine(all, "Previous", "Getting OneDrive's", "Next")
    }
    on.press("OneDrive's")
    wrong += wrong(all)
    on.close(screen)
    Asks.take(context, emptyMap())
    return wrong
  }

  /** One that was replaced, beside the one that's here now. */
  private fun back(): List<String> {
    Kept.dir(context).deleteRecursively()
    Kept.put(context = context, path = Inside.WKSHT, from = here, theirs = false)
    val old = Kept.all(context).first().file.name
    val screen =
      on.open(CompareActivity::class) { putExtra("path", Inside.WKSHT).putExtra("kept", old) }
    val all = screen.window.decorView
    on.wait("both compared") { on.find(all, "No page looks different") != null }
    on.waitForIdleSync()
    val wrong = wrong(all).toMutableList()
    on.press("Replaced")
    wrong += wrong(all)
    on.close(screen)
    return wrong
  }

  private fun color(scale: Float): List<String> {
    val screen = on.open(DriveActivity::class)
    on.main { ColorDialog(screen, Color.WHITE) {}.show("Done") }
    val box = on.until("the box with colors") { on.windows().firstOrNull { it.isShows("Hex") } }
    on.waitForIdleSync()
    val wrong = wrong(box)
    if (scale == 1f) isInLine(box, "Hex", "Red", "Green", "Blue")
    on.press("Cancel")
    on.close(screen)
    return wrong
  }

  private fun View.isShows(words: String) = on.find(this, words) != null

  /** Says that these are on one line, as with the text as it comes. */
  private fun isInLine(all: View, vararg names: String) {
    val tops = on.main {
      names.map { name ->
        val place = Rect()
        checkNotNull(on.find(all, name)) { "no $name" }.getGlobalVisibleRect(place)
        place.centerY()
      }
    }
    check(tops.max() - tops.min() <= Look.px(context, 2f)) { "not on one line: ${names.toList()}" }
  }

  /** Gives which words in a view aren't whole, and how. */
  private fun wrong(all: View): List<String> = on.main {
    texts(all).mapNotNull { its -> how(its, all)?.let { "\"${its.text}\" is $it" } }.toList()
  }

  private fun texts(view: View): Sequence<TextView> = sequence {
    if (!view.isShown) return@sequence
    if (view is TextView && view.text.isNotEmpty()) yield(view)
    if (view is ViewGroup) for (i in 0 until view.childCount) yieldAll(texts(view.getChildAt(i)))
  }

  private fun how(its: TextView, all: View): String? {
    val layout = checkNotNull(its.layout) { "\"${its.text}\" isn't laid out" }
    val lines = 0 until layout.lineCount
    val wide = its.width - its.totalPaddingLeft - its.totalPaddingRight
    val high = its.height - its.totalPaddingTop - its.totalPaddingBottom
    val place = IntArray(2).also(its::getLocationInWindow)
    return when {
      lines.any { layout.getEllipsisCount(it) > 0 } -> "cut short"
      lines.any { layout.getLineWidth(it) > wide + 1 } -> "wider than its place"
      its !is EditText && layout.height > high + 1 -> "higher than its place"
      lines.drop(1).any { isInWord(layout.text, layout.getLineStart(it)) } -> "broken in a word"
      place[0] < 0 || place[0] + its.width > all.width -> "off the screen"
      isCut(its) -> "cut by what it's in"
      else -> null
    }
  }

  private fun isInWord(text: CharSequence, at: Int) =
    at in 1 until text.length && text[at - 1].isLetterOrDigit() && text[at].isLetterOrDigit()

  /** Says whether something around it that doesn't slide is too low for it. */
  private fun isCut(its: View): Boolean =
    generateSequence(its) { it.parent as? View }
      .zipWithNext()
      .takeWhile { (_, around) -> around !is ScrollView }
      .any { (part, around) -> part.bottom > around.height + 1 || part.top < -1 }
}
