package study.pane.app

import android.R as Android
import android.app.AlertDialog
import android.graphics.Typeface
import android.text.SpannableStringBuilder
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StyleSpan
import android.widget.ArrayAdapter
import androidx.lifecycle.lifecycleScope
import androidx.pdf.PdfDocument
import java.util.function.IntConsumer
import kotlin.math.max
import kotlinx.coroutines.launch

/**
 * The wksht's slides or sections, read from the title at the top of each page.
 *
 * It's "Slide 14: WKSHT Q 1/3: <title> (0:21:05–0:24:40)".
 */
internal class Sections(private val activity: WkshtActivity, document: PdfDocument) {
  /** One of them: what it's called, where in the vid it is, and its pages. */
  private data class Section(
    val label: String,
    val title: String,
    val where: String?,
    val pages: IntRange,
  )

  private val all = mutableListOf<Section>()
  private val count = document.pageCount

  /** The last page that was read. */
  private var read = 0

  /** The list is open: shows what's new in it. */
  private var more: (() -> Unit)? = null

  init {
    activity.lifecycleScope.launch {
      for (page in 1 until count) {
        read = page
        more?.invoke()
        val texts = document.getPageContent(page)?.textContents.orEmpty()
        for (text in texts) if (add(page, text.text)) break
      }
      read = count
      more?.invoke()
    }
  }

  /** Looks for a page's title in this text, and says whether it's there. */
  private fun add(page: Int, text: String): Boolean {
    val its = text.lineSequence().firstNotNullOfOrNull(TITLE::matchEntire) ?: return false
    val (label, title) = its.destructured
    val last = all.lastOrNull()
    if (last?.label == label && last.title == title) {
      all[all.lastIndex] = last.copy(pages = last.pages.first..page)
    } else {
      val where = its.groups[3]?.value
      all.add(Section(label = label, title = title, where = where, pages = page..page))
    }
    return true
  }

  /** Shows the list. The section that page `at` is in is marked. */
  fun show(at: Int, written: History, go: IntConsumer) {
    val list =
      ArrayAdapter<CharSequence>(activity, Android.layout.simple_list_item_1, mutableListOf())
    val on = mutableSetOf<Int>()
    val fill = {
      list.clear()
      list.add(line(first = "First page", then = if (at == 0) "  $HERE" else "", note = null))
      for (section in all) list.add(line(section, at, on))
      if (read < count) list.add("Reading the rest of the pages")
    }
    fill()
    val dialog =
      AlertDialog.Builder(activity)
        .setTitle("Go to")
        .setAdapter(list) { _, which ->
          if (which == 0) {
            go.accept(0)
          } else if (which <= all.size) {
            go.accept(all[which - 1].pages.first)
          }
        }
        .setNegativeButton("Close", null)
        .create()
    dialog.setOnDismissListener { more = null }
    more = fill
    Opener.still(dialog)
    dialog.listView.setSelection(max(0, all.indexOfFirst { at in it.pages } - 1))
    written.strokes(0 until count) { strokes ->
      if (strokes != null) on.addAll(strokes.filterValues { it.isNotEmpty() }.keys)
      if (dialog.isShowing) fill()
    }
  }

  private fun line(section: Section, at: Int, on: Set<Int>): CharSequence {
    val pages = section.pages.count()
    val parts =
      listOfNotNull(
        section.where,
        if (pages == 1) "1 page" else "$pages pages",
        when (val written = section.pages.count(on::contains)) {
          0 -> null
          pages -> "written on"
          else -> "$written written on"
        },
        HERE.takeIf { at in section.pages },
      )
    return line(
      first = section.label,
      then = "  ${section.title}",
      note = parts.joinToString("   "),
    )
  }

  private fun line(first: String, then: String, note: String?): CharSequence {
    val line = SpannableStringBuilder(first).append(then)
    line.setSpan(StyleSpan(Typeface.BOLD), 0, first.length, 0)
    if (note != null) {
      val from = line.length
      line.append("\n").append(note)
      line.setSpan(ForegroundColorSpan(Look.color(activity, R.color.soft)), from, line.length, 0)
      line.setSpan(RelativeSizeSpan(0.8f), from, line.length, 0)
    }
    return line
  }

  private companion object {
    const val HERE = "you're here"
    val TITLE = Regex("""\s*(.{1,60}?): WKSHT Q \d+(?:/\d+)?: (.+?)(?: \(([^()]*\d[^()]*)\))?\s*""")
  }
}
