package study.pane.app

import java.io.File
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** Every wksht has a journal's file of its own, however long its name is. */
internal class JournalFolderTest {
  @TempDir lateinit var files: Path
  private val disk = FileJournalDisk(settleNames = {})

  private fun folder() = JournalFolder(files.toFile(), disk)

  @Test
  fun `it's called as its wksht, as in an address`() {
    val name = folder().file("kite.101/a b.wksht.pdf").name
    assertEquals("kite.101%2Fa%20b.wksht.pdf.journal", name)
  }

  @Test
  fun `the longest name there is still fits, and so does one that's kept`() {
    for (length in listOf(200, 217, 218, 223, 224, 255, 700)) {
      val path = "k".repeat(length)
      val journal = folder().journal(path)
      journal.open(null)
      journal.put { listOf(written(length)) }
      journal.settle()
      val its = folder().journal(path)
      assertEquals(listOf(length), its.open(null).numbers()) { "$length" }
      val kept = checkNotNull(folder().journal(path).open(fingerprint(ByteArray(1))).aside)
      assertTrue(kept.isFile && kept.name.length <= 255) { "$length: ${kept.name.length}" }
    }
  }

  @Test
  fun `two long names that begin the same are two files`() {
    val one = folder().file("k".repeat(300) + "1")
    val two = folder().file("k".repeat(300) + "2")
    assertNotEquals(one, two)
    assertEquals(one, folder().file("k".repeat(300) + "1"))
  }

  @Test
  fun `one that's kept never goes over another`() {
    val folder = folder()
    val file = folder.file("a.wksht.pdf")
    val all = List(20) { folder.aside(file).apply { writeText("$it") } }
    assertEquals(20, all.toSet().size)
    assertEquals(List(20) { "$it" }, all.map(File::readText))
  }
}
