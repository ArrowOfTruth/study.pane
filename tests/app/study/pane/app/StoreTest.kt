package study.pane.app

import java.nio.file.Path
import kotlin.io.path.writeText
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** Whether a wksht counts as written on: only then is a copy kept before it's replaced. */
internal class StoreTest {
  @TempDir lateinit var folder: Path

  private fun written(pdf: String): Boolean =
    Store.written(folder.resolve("a.wksht.pdf").apply { writeText(pdf) }.toFile())

  @Test
  fun `one straight from the builder isn't`() {
    assertFalse(written("1 0 obj << /Type /Page >> endobj"))
  }

  @Test
  fun `one with a stroke that the page names is`() {
    assertTrue(written("1 0 obj << /Annots [ 30 0 R ] >> endobj 30 0 obj << /Stamp >> endobj"))
  }

  @Test
  fun `one with only an erased stroke, which nothing names anymore, isn't`() {
    assertFalse(written("1 0 obj << /Annots [ ] >> endobj 30 0 obj << /Stamp >> endobj"))
  }

  @Test
  fun `the number has to be the whole number`() {
    assertFalse(written("1 0 obj << /Annots [ 130 0 R ] >> endobj 30 0 obj << /Ink >> endobj"))
  }

  @Test
  fun `one that can't be read counts as written on`() {
    assertTrue(written("1 0 obj << /Type /ObjStm >> endobj"))
  }

  @Test
  fun `its answers are beside it`() {
    assertEquals(
      "kite.101/product/wksht.answers/lec/ch.03/a.wksht.answers.pdf",
      Store.answersOf("kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"),
    )
  }

  @Test
  fun `only wkshts and notes are written on`() {
    assertTrue(Store.writable("kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"))
    assertFalse(Store.writable("kite.101/product/wksht.answers/lec/ch.03/a.wksht.answers.pdf"))
  }
}
