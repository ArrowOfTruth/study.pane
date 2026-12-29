package study.pane.app

import android.content.Context
import java.io.File
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** Wkshts that gave way to another version: each stays a while, and can be put back. */
internal class KeptTest {
  @TempDir lateinit var folder: Path
  private lateinit var context: Context

  @BeforeEach
  fun begin() {
    context = Context(folder.toFile(), mutableMapOf())
  }

  private fun put(text: String, theirs: Boolean = false) {
    val from = folder.resolve("from").toFile().apply { writeText(text) }
    Kept.put(context = context, path = PATH, from = from, theirs = theirs)
  }

  @Test
  fun `the very same one is kept once, and each has its place, name, and time`() {
    put("one")
    put("one")
    put("two", theirs = true)
    val all = Kept.all(context)
    assertEquals(listOf(true, false), all.map { it.isTheirs })
    assertEquals(listOf(PATH, PATH), all.map { it.path })
    val one = all.last()
    assertEquals("a b.wksht.pdf", one.name)
    assertEquals(one.file.canonicalFile, Store.file(context, one.place))
    assertEquals(Kept.time(one.since), one.time)
    assertEquals(one, Kept.find(context, one.file.name))
    assertNull(Kept.find(context, "none"))
  }

  @Test
  fun `one is put back, and what was there with writing on it is kept in turn`() {
    put("one")
    assertTrue(Kept.back(context, Kept.all(context).single()))
    val here = File(Store.here(context), PATH)
    assertEquals("one", here.readText())
    assertTrue(Kept.all(context).isEmpty())
    here.writeText("/ObjStm")
    put("two")
    assertTrue(Kept.back(context, Kept.all(context).single()))
    assertEquals("two", here.readText())
    assertEquals("/ObjStm", Kept.all(context).single().file.readText())
  }

  @Test
  fun `after 30 days one goes, and nothing else in that folder does`() {
    put("one")
    val old = File(Kept.dir(context), "1.t.old.wksht.pdf").apply { writeText("x") }
    val other = File(Kept.dir(context), "notes").apply { writeText("x") }
    Kept.tidy(context)
    assertEquals(listOf(false, true), listOf(old, other).map(File::exists))
    assertEquals(1, Kept.all(context).size)
  }

  @Test
  fun `one that's kept again stays for 30 days from then on`() {
    put("one")
    val first = Kept.all(context).single().file
    val name = first.name.substringAfter('.')
    val almost = System.currentTimeMillis() - 29 * DAY
    assertTrue(first.renameTo(File(Kept.dir(context), "$almost.$name")))
    val before = System.currentTimeMillis()
    put("one", theirs = true)
    val one = Kept.all(context).single()
    assertTrue(one.since >= before, "it's from ${one.time}")
    assertEquals(true to "one", one.isTheirs to one.file.readText())
  }

  @Test
  fun `one that's kept later is always the newer one, also when the clock was set back`() {
    put("one")
    val first = Kept.all(context).single().file
    val name = first.name.substringAfter('.')
    val ahead = System.currentTimeMillis() + DAY
    assertTrue(first.renameTo(File(Kept.dir(context), "$ahead.$name")))
    put("two", theirs = true)
    put("new")
    assertEquals(listOf("new", "two", "one"), Kept.all(context).map { it.file.readText() })
    put("one")
    val all = Kept.all(context)
    assertEquals(listOf("one", "new", "two"), all.map { it.file.readText() })
    assertEquals(3, all.map { it.since }.toSet().size)
  }

  private companion object {
    const val DAY = 86_400_000L
    const val PATH = "kite.101/product/wkshts/lec/ch.03/a b.wksht.pdf"
  }
}
