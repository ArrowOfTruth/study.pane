package study.pane.app

import android.content.Context
import android.system.Os
import java.io.File
import java.nio.file.Path
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread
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

  private fun put(text: String, theirs: Boolean = false, path: String = PATH) {
    val from = folder.resolve("from").toFile().apply { writeText(text) }
    Kept.put(context = context, path = path, from = from, theirs = theirs)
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
    here.writeText(WRITTEN)
    put("two")
    assertTrue(Kept.back(context, Kept.all(context).single()))
    assertEquals("two", here.readText())
    assertEquals(WRITTEN, Kept.all(context).single().file.readText())
  }

  @Test
  fun `the same words in another wksht are kept too, and so is another one just as long`() {
    put("one")
    put("two")
    put("two", path = OTHER)
    val all = Kept.all(context).map { it.path to it.file.readText() }
    assertEquals(setOf(PATH to "one", PATH to "two", OTHER to "two"), all.toSet())
  }

  @Test
  fun `one never takes the place of another that was kept in the same moment`() {
    put("one")
    val end = Kept.all(context).single().file.name.substringAfter('.')
    val now = System.currentTimeMillis()
    val before = List(MOMENTS) { File(Kept.dir(context), "${now + it}.$end") }
    before.forEachIndexed { i, file -> file.writeText("before $i") }
    put("two")
    assertEquals(List(MOMENTS) { "before $it" }, before.map(File::readText))
    assertEquals("two", Kept.all(context).first().file.readText())
  }

  @Test
  fun `one that's the very same as what's there is put back with nothing changed or lost`() {
    val here = File(Store.here(context), PATH)
    here.makeFolder()
    here.writeText(WRITTEN)
    put(WRITTEN, theirs = true)
    val one = Kept.all(context).single()
    val before = System.currentTimeMillis()
    assertTrue(Kept.back(context, one))
    assertEquals(WRITTEN, here.readText())
    val now = Kept.all(context).single()
    assertEquals(WRITTEN, now.file.readText())
    assertTrue(now.since >= before, "it's from ${now.time}")
    assertTrue(Kept.back(context, one)) // from a list that still has its old name
    assertEquals(1, Kept.all(context).size)
  }

  @Test
  fun `one that was kept again meanwhile is still found and put back by its old name`() {
    put("one")
    val one = Kept.all(context).single()
    repeat(2) { put("one") }
    put("two")
    assertEquals("one", checkNotNull(Kept.find(context, one.file.name)).file.readText())
    assertTrue(Kept.back(context, one))
    assertEquals("one", File(Store.here(context), PATH).readText())
    assertEquals("two", Kept.all(context).single().file.readText())
  }

  /** Gives what's half done in there. */
  private fun half() = Kept.dir(context).list().orEmpty().filter { it.endsWith(".tmp") }

  @Test
  fun `what's saved right as another one is put back is what's kept, however often that is`() {
    val here = File(Store.here(context), PATH)
    here.makeFolder()
    here.writeText(WRITTEN)
    for (most in listOf(1, Int.MAX_VALUE)) {
      put("put back $most")
      val one = Kept.all(context).first()
      var n = 0
      val isBack =
        held({ Kept.back(context, one) }) {
          if (n < most && "put back" !in here.readText()) here.writeText("$WRITTEN $most ${++n}")
        }
      assertTrue(isBack && n > 0)
      assertEquals("put back $most", here.readText())
      assertEquals("$WRITTEN $most $n", Kept.all(context).first().file.readText())
      assertEquals(emptyList<String>(), half())
      here.writeText(WRITTEN)
    }
  }

  @Test
  fun `pressed twice, it's put back once, and what was there is kept once`() {
    val here = File(Store.here(context), PATH)
    here.makeFolder()
    here.writeText(WRITTEN)
    put("one")
    val one = Kept.all(context).single()
    val jobs = List(2) { FutureTask { Kept.back(context, one) } }
    jobs.map { job -> thread { job.run() } }.forEach(Thread::join)
    assertEquals(listOf(true, true), jobs.map { it.get() })
    assertEquals("one", here.readText())
    assertEquals(listOf(WRITTEN), Kept.all(context).map { it.file.readText() })
    assertTrue(Kept.back(context, one))
    assertEquals("one", here.readText())
    assertEquals(emptyList<String>(), half())
  }

  @Test
  fun `one that's gone for good can't be put back, and what's there stays`() {
    put("one")
    val one = Kept.all(context).single()
    assertTrue(one.file.delete())
    val here = File(Store.here(context), PATH)
    here.makeFolder()
    here.writeText(BUILT)
    wrong { Kept.back(context, one) }
    assertEquals(BUILT, here.readText())
  }

  @Test
  fun `a copy is on the disk before anything is done with it`() {
    val from = folder.resolve("from").toFile().apply { writeText(WRITTEN) }
    Os.settled.clear()
    Kept.ahead(context, from) { assertEquals(listOf(WRITTEN), Os.settled.toList()) }
  }

  @Test
  fun `a copy that can't be made leaves nothing, and one the app was ended in goes after a while`() {
    wrong { Kept.ahead(context, folder.resolve("none").toFile()) { "a copy" } }
    assertEquals(emptyList<String>(), half())
    val (old, new) = List(2) { File(Kept.dir(context), "new$it.tmp").apply { writeText(BUILT) } }
    assertTrue(old.setLastModified(System.currentTimeMillis() - 2 * HOUR))
    Kept.tidy(context)
    assertEquals(listOf(false, true), listOf(old, new).map(File::exists))
  }

  @Test
  fun `what was there with nothing written on it isn't kept`() {
    put("one")
    val here = File(Store.here(context), PATH)
    here.makeFolder()
    here.writeText(BUILT)
    assertTrue(Kept.back(context, Kept.all(context).single()))
    assertEquals("one", here.readText())
    assertTrue(Kept.all(context).isEmpty())
    assertEquals(here.parentFile, Os.waited.last()) // the disk has its name before it's said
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
    const val HOUR = 3_600_000L
    const val BUILT = "from the builder"
    /** For how many ms after now there is one already: longer than keeping one takes. */
    const val MOMENTS = 2000
    const val OTHER = "kite.101/product/wkshts/lec/ch.04/a.wksht.pdf"
    const val WRITTEN = "/ObjStm"
    const val PATH = "kite.101/product/wkshts/lec/ch.03/a b.wksht.pdf"
  }
}
