package study.pane.app

import android.content.ContentValues
import android.database.Cursor
import android.graphics.Color
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.provider.OpenableColumns
import android.widget.TextView
import androidx.pdf.annotation.content.StampAnnotation
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONObject

/**
 * The list of a wksht's slides, and its file as others see it.
 *
 * What's in the list and where each line goes, a sync that brings a newer copy while the screen is
 * busy, a kept version that's broken, and another app that opens a file.
 */
internal class Listing(private val on: Inside) {
  private val context = on.targetContext
  private val here = File(Store.here(context), Inside.WKSHT)

  /** Does all of it. */
  fun run() {
    paper(here)
    lists()
    busy()
    broken()
    others()
    specks()
    marks()
  }

  /** A speck doesn't make two versions of a page look different. */
  private fun specks() {
    val speck = File(context.cacheDir, "speck.pdf")
    Kept.dir(context).deleteRecursively()
    paper(here)
    paper(speck, hasSpeck = true)
    Kept.put(context = context, path = Inside.WKSHT, from = speck, theirs = false)
    val screen =
      on.open(CompareActivity::class) {
        putExtra("path", Inside.WKSHT).putExtra("kept", Kept.all(context).first().file.name)
      }
    val where = Its(screen).lazy<TextView>("where")
    on.wait("that they look alike") { "${where.text}" == "No page looks different" }
    on.close(screen)
    speck.delete()
  }

  /** Marking a wksht completed says so. */
  private fun marks() {
    val screen =
      on.open(WkshtActivity::class) {
        putExtra("path", Inside.WKSHT).putExtra("key", "test.999|w1")
      }
    on.wait("the wksht") { screen.desk?.run { sheet.isReady } == true }
    on.press(MENU)
    val said = runCatching {
      on.uiAutomation.executeAndWaitForEvent(
        { on.press(DONE) },
        { "This wksht is marked completed." in "${it.text}" },
        SAID_WITHIN,
      )
    }
    check(said.isSuccess) { "it didn't say that the wksht is marked completed" }
    check(JSONObject(Store.waiting(context)).has("test.999|w1")) { Store.waiting(context) }
    on.close(screen)
  }

  /** Makes a wksht with a title on some of its pages, as a vid's has. */
  private fun paper(to: File, hasSpeck: Boolean = false) {
    val titles =
      listOf(
        "Cover",
        "Slide 1: WKSHT Q 1/2: The bridle (0:21:05–0:24:40)",
        "Slide 1: WKSHT Q 1/2: The bridle (0:21:05–0:24:40)",
        "no title",
        "Slide 1: WKSHT Q 1/2: The reel",
        "Slide 2: WKSHT Q 2/2: The reel",
      )
    val its = PdfDocument()
    val pen = Paint().apply { textSize = 16f }
    for (title in titles) {
      val page = its.startPage(PdfDocument.PageInfo.Builder(1224, 792, 1).create())
      page.canvas.drawColor(Color.WHITE)
      page.canvas.drawText(title, 40f, 60f, pen)
      if (hasSpeck) page.canvas.drawRect(300f, 300f, 301.5f, 301.5f, pen)
      its.finishPage(page)
    }
    to.outputStream().use(its::writeTo)
    its.close()
  }

  /** Each part has one line, with its pages and what you wrote, and leads to its first page. */
  private fun lists() {
    val pen = Penned(on)
    val desk = pen.desk
    val goes = { line: String, to: Int ->
      on.main { Its(desk).call(CONTENTS) }
      on.press(line)
      on.wait("page $to") { desk.sheet.page() == to }
    }
    pen.write(pen.stroke(x = 100f, y = 300f))
    val bridle = "Slide 1  The bridle\n0:21:05–0:24:40   2 pages"
    goes(bridle, 1)
    goes("Slide 1  The reel\n1 page", 4)
    goes("Slide 2  The reel\n1 page", 5)
    writes(pen, page = 2)
    goes("$bridle   1 written on", 1)
    writes(pen, page = 1)
    goes("$bridle   written on   you're here", 1)
    goes("First page", 0)
    on.main { Its(desk).call(CONTENTS) }
    on.press("First page  you're here")
    on.main { Its(desk).call(CONTENTS) }
    on.press("Close")
    on.main { desk.sheet.go(0) }
    on.wait("the first page") { desk.sheet.page() == 0 }
    on.main { desk.saves.save() }
    on.wait("it's saved") { desk.saves.isDone() }
    on.close(pen.screen)
  }

  /** Writes a line on another page, which needn't show. */
  private fun writes(pen: Penned, page: Int) {
    val its = pen.stroke(x = 100f, y = 300f) as StampAnnotation
    pen.write(StampAnnotation(page, its.bounds, its.pdfObjects))
  }

  /** The screen is busy when a newer copy comes: it isn't put there, also not a moment later. */
  private fun busy() {
    val pen = Penned(on)
    val rest = Its(Its(pen.screen).get<Rest>("rest"))
    on.wait("nothing to save") { pen.desk.isResting() }
    val swaps = AtomicInteger()
    val said = AtomicReference<Boolean>()
    val sync = Thread { said.set(WkshtActivity.take(Inside.WKSHT) { swaps.incrementAndGet() > 0 }) }
    pen.screen.runOnUiThread {
      for (name in listOf("touched", "hovered")) rest.set(name, 0L)
      sync.start()
      sync.join() // it gives up while this goes on
    }
    on.wait("the sync went on") { said.get() != null }
    on.waitForIdleSync()
    check(said.get() == false && swaps.get() == 0) { "it was put there after all" }
    check(!pen.screen.isFinishing)
    on.close(pen.screen)
  }

  /**
   * A kept version that can't be read is said to be so, and one goes back only when it's closed.
   */
  private fun broken() {
    Kept.dir(context).deleteRecursively()
    Kept.put(context = context, path = Inside.WKSHT, from = here, theirs = false)
    val old = Kept.all(context).first()
    val was = old.file.readBytes()
    val pen = Penned(on)
    check(!Kept.back(context, old)) { "it was replaced under your hands" }
    on.close(pen.screen)
    old.file.writeText("no PDF")
    val screen =
      on.open(CompareActivity::class) {
        putExtra("path", Inside.WKSHT).putExtra("kept", old.file.name)
      }
    val where = Its(screen).lazy<TextView>("where")
    on.wait("why nothing is compared") { "${where.text}" == "What differs can't be found" }
    on.close(screen)
    old.file.writeBytes(was)
    on.wait("the wksht closed") { WkshtActivity.open() == null }
    check(Kept.back(context, old) && here.readBytes().contentEquals(was))
  }

  private fun ask(uri: Uri, vararg columns: String): List<String?> {
    val all = columns.toList().toTypedArray().takeIf { it.isNotEmpty() }
    val rows =
      context.contentResolver.query(uri, all, null, null, null)?.use { its ->
        if (its.moveToFirst()) List(its.columnCount) { its.text(it) } else emptyList()
      }
    return checkNotNull(rows) { "it doesn't answer at all" }
  }

  private fun Cursor.text(at: Int): String? = if (isNull(at)) null else getString(at)

  /**
   * Another app may read one file that it was given, and never write it or see what isn't there.
   */
  private fun others() {
    val uri = Files.uri(Inside.WKSHT)
    val size = "${here.length()}"
    check(ask(uri).take(3) == listOf(here.name, size, "application/pdf")) { "${ask(uri)}" }
    check(ask(uri, OpenableColumns.SIZE, "owner") == listOf(size, null))
    val none = Files.uri("test.999/none.pdf")
    check(ask(none).isEmpty()) { "it tells of a file that isn't there" }
    val opens = { its: Uri, how: String ->
      try {
        context.contentResolver.openFileDescriptor(its, how)?.use { it.statSize }
      } catch (_: FileNotFoundException) {
        null
      }
    }
    check(opens(uri, "r") == here.length() && opens(none, "r") == null)
    check(opens(uri, "rw") == null) { "another app can write over your wksht" }
    val resolver = context.contentResolver
    val other = ContentValues().apply { put(OpenableColumns.DISPLAY_NAME, "other.pdf") }
    check(resolver.delete(uri, null, null) == 0 && here.isFile) { "another app can delete it" }
    check(resolver.insert(uri, other) == null) { "another app can add a file" }
    check(resolver.update(uri, other, null, null) == 0) { "another app can change it" }
  }

  private companion object {
    const val CONTENTS = "contents"
    const val SAID_WITHIN = 10_000L
    const val MENU = "Menu"
    const val DONE = "Completed"
  }
}
