package study.pane.app

import android.content.Context
import java.io.File
import java.io.IOException
import java.nio.file.Path
import java.util.concurrent.ExecutionException
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

/** How a save gets into its place: over the wksht, beside it, or nowhere, and never half. */
internal class PaperTest {
  @TempDir lateinit var folder: Path
  private lateinit var context: Context
  private val wksht by lazy { File(Store.here(context), WKSHT) }
  private val place by lazy { File(Store.here(context), NOTES) }

  @BeforeEach
  fun begin() {
    context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    wksht.makeFolder()
    wksht.writeText(BLANK)
  }

  /** Opens a file. It has as many pages as it says in it. */
  private fun paper(file: File = wksht, path: String? = WKSHT, isFresh: Boolean = false) =
    Paper(context = context, file = file, path = path, isFresh = isFresh) { its ->
      its.readText().substringBefore(' ').toInt()
    }

  /** Has it saved with this in it, and gives its name when that's another one. */
  private fun Paper.saves(text: String, isCopy: Boolean = false): String? {
    val part = beside(isCopy)
    part.makeFolder()
    part.writeText(text)
    return keep(part).also { assertFalse(part.exists()) }
  }

  @Test
  fun `it goes over the wksht, and once all is erased that's what it was, to the letter`() {
    val its = paper()
    assertNull(its.saves(WRITTEN))
    assertEquals(WRITTEN, wksht.readText())
    assertNull(its.saves("$WRITTEN more"))
    assertNull(its.saves("2 pages, looking the same"))
    assertEquals(BLANK, wksht.readText())
    its.close()
  }

  @Test
  fun `one that isn't whole never takes its place`() {
    val its = paper()
    val part = its.beside(copy = false).apply { makeFolder() }
    part.writeText("1 page")
    assertEquals("the saved copy has the wrong number of pages", wrong { its.keep(part).orEmpty() })
    assertEquals(BLANK, wksht.readText())
    its.close()
  }

  @Test
  fun `one that changed from outside stays, and this one goes on beside it`() {
    val its = paper()
    wksht.writeText(NEWER)
    val name = checkNotNull(its.saves(WRITTEN))
    assertEquals(NEWER, wksht.readText())
    assertEquals(WKSHT.replaceAfterLast('/', name), its.path)
    assertEquals(WRITTEN, its.file.readText())
    assertNull(its.saves("$WRITTEN more"))
    val copy = paper(path = null)
    wksht.setLastModified(1)
    assertTrue(checkNotNull(copy.saves(WRITTEN, isCopy = true)).isNotEmpty())
    assertNull(copy.path)
  }

  /** Saves it with all erased, while something else comes there just before it's in its place. */
  private fun Paper.erases(between: () -> Unit): String? = held({ saves(ERASED) }, between)

  @Test
  fun `one that comes from outside right as all is erased stays, and this one goes beside it`() {
    val its = paper()
    assertNull(its.saves(WRITTEN))
    var n = 0
    val name = its.erases { if (n++ == 0) wksht.writeText(NEWER) }
    assertEquals(NEWER, wksht.readText())
    assertEquals(ERASED, File(wksht.parentFile, checkNotNull(name)).readText())
    its.close()
  }

  /** Has the wksht be what it was, or written on, as when an older save gets into its place. */
  private fun Paper.goesOn(text: String) {
    goesOn(wksht.apply { writeText(text) })
  }

  @Test
  fun `the empty one is right however often it changes right before it's put there`() {
    for (most in listOf(1, Int.MAX_VALUE)) {
      wksht.writeText(WRITTEN)
      val its = paper()
      var n = 0
      var last = ""
      val name = its.erases {
        if (n < most) last = if (n % 2 == 0) BLANK else WRITTEN
        its.goesOn(last)
        n++
      }
      assertNull(name)
      assertTrue(n > 0)
      // The save can be seen waiting more than once, so either can be the last. After one that was
      // written on, nobody has the empty one
      assertEquals(if (last == BLANK) BLANK else ERASED, wksht.readText())
      its.close()
    }
  }

  @Test
  fun `when the empty one can't be copied, what you saved is kept, and doesn't count as saved`() {
    wksht.writeText(WRITTEN)
    val its = paper()
    val part = its.beside(copy = false).apply { makeFolder() }
    part.writeText(ERASED)
    var n = 0
    val no =
      assertThrows(ExecutionException::class.java) {
        held({ its.keep(part) }) {
          if (n++ == 0) {
            its.goesOn(BLANK)
            val inTheWay = File(part, "x")
            inTheWay.makeFolder()
            inTheWay.writeText("x")
          }
        }
      }
    assertTrue(no.cause is IOException && its.isHeld())
    assertEquals(BLANK, wksht.readText())
    assertTrue(part.deleteRecursively())
    assertEquals(setOf(WKSHT), Unsaved.settle(context))
    assertEquals(ERASED, wksht.readText())
    its.close()
  }

  @ParameterizedTest
  @CsvSource("2 PAGES, 1000", "'2 pages, newer', 0")
  fun `another one is noticed by its time, or by its size when that's the same`(
    text: String,
    later: Long,
  ) {
    val its = paper()
    val time = wksht.lastModified()
    wksht.writeText(text)
    wksht.setLastModified(time + later)
    assertTrue(its.saves(WRITTEN) != null, "it was saved over a newer one")
    assertEquals(text, wksht.readText())
    its.close()
  }

  @Test
  fun `a new one is only there once something is written on it`() {
    val empty = { File(folder.toFile(), "new.pdf").apply { writeText(BLANK) } }
    val its = paper(file = empty(), path = NOTES, isFresh = true)
    assertNull(its.saves(BLANK))
    assertFalse(place.exists())
    assertTrue(its.isFresh)
    assertEquals(place.name, its.saves(WRITTEN))
    assertEquals(listOf(WRITTEN, place), listOf(place.readText(), its.file))
    assertFalse(its.isFresh)
    val other = paper(file = empty(), path = NOTES, isFresh = true)
    assertTrue(other.saves("$WRITTEN here") != place.name)
    assertEquals(WRITTEN, place.readText())
  }

  /** Opens new notes whose first save has just failed: something was in the way of their folder. */
  private fun failedOnce(): Paper {
    val file = File(folder.toFile(), "cache/notes/${place.name}")
    file.makeFolder()
    file.writeText(BLANK)
    val its = paper(file = file, path = NOTES, isFresh = true)
    val inTheWay = checkNotNull(place.parentFile)
    inTheWay.makeFolder()
    inTheWay.writeText("in the way")
    val part = its.beside(copy = false).apply { makeFolder() }
    part.writeText(WRITTEN)
    assertThrows(IOException::class.java) { its.keep(part) }
    assertTrue(!part.exists() && inTheWay.delete())
    return its
  }

  @Test
  fun `a first save that fails is begun again, and what's written is there once it's closed`() {
    val its = failedOnce()
    assertNull(its.saves(WRITTEN))
    assertFalse(its.isFresh)
    its.close()
    assertEquals(WRITTEN, place.readText())
  }

  @Test
  fun `its folder is made again when a sync took it away since`() {
    val its = failedOnce()
    assertTrue(File(Store.here(context), NOTES.substringBefore("/lec/")).deleteRecursively())
    assertNull(its.saves(WRITTEN))
    its.close()
    assertEquals(WRITTEN, place.readText())
  }

  @Test
  fun `when the pages came since a first save that failed, it goes beside them, and says so`() {
    val its = failedOnce()
    place.makeFolder()
    place.writeText(BLANK)
    val name = checkNotNull(its.saves(WRITTEN))
    its.close()
    assertEquals(NOTES.replaceAfterLast('/', name), its.path)
    assertEquals(listOf(BLANK, WRITTEN), listOf(place, its.file).map(File::readText))
  }

  @Test
  fun `when all is erased since a first save that failed, there's still none`() {
    val its = failedOnce()
    assertNull(its.saves(BLANK))
    assertTrue(its.isFresh)
    assertFalse(place.exists())
    assertNull(its.saves(WRITTEN))
    its.close()
    assertEquals(WRITTEN, place.readText())
  }

  private companion object {
    const val BLANK = "2 pages"
    const val NOTES = "kite.101/product/notes/lec/2026.12.28/kite.101.2026.12.28.notes.pdf"
    const val ERASED = "2 pages, all erased"
    const val NEWER = "2 pages, newer"
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"
    const val WRITTEN = "2 pages /ObjStm"
  }
}
