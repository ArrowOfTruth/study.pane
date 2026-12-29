package study.pane.app

import android.content.Context
import java.io.File
import java.io.IOException
import java.nio.file.Path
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
    wksht.writeText("2 pages, newer")
    val name = checkNotNull(its.saves(WRITTEN))
    assertEquals("2 pages, newer", wksht.readText())
    assertEquals(WKSHT.replaceAfterLast('/', name), its.path)
    assertEquals(WRITTEN, its.file.readText())
    assertNull(its.saves("$WRITTEN more"))
    val copy = paper(path = null)
    wksht.setLastModified(1)
    assertTrue(checkNotNull(copy.saves(WRITTEN, isCopy = true)).isNotEmpty())
    assertNull(copy.path)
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
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"
    const val WRITTEN = "2 pages /ObjStm"
  }
}
