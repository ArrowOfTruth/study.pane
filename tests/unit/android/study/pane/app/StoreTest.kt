package study.pane.app

import android.app.Activity
import android.content.Context
import android.os.Build
import java.io.File
import java.nio.file.Path
import kotlin.concurrent.thread
import kotlin.io.path.writeText
import org.json.JSONArray
import org.json.JSONObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

/** Whether a wksht counts as written on: only then is a copy kept before it's replaced. */
internal class StoreTest {
  @TempDir lateinit var folder: Path

  private fun written(pdf: String): Boolean =
    Store.written(folder.resolve(WKSHT).apply { writeText(pdf) }.toFile())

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

  @ParameterizedTest
  @CsvSource(
    "a.PDF, application/pdf",
    "a.docx, application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "a.pptx, application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "a.apk, application/vnd.android.package-archive",
    "a.png, image/png",
    "a, application/octet-stream",
  )
  fun `other apps hear what kind of file it is`(name: String, kind: String) {
    assertEquals(kind, Store.type(name))
  }

  @Test
  fun `nothing outside its folder is ever given`() {
    val context = Context(folder.toFile(), mutableMapOf())
    val file = { path: String ->
      File(Store.here(context), path).apply {
        check(parentFile?.isDirectory == true || parentFile?.mkdirs() == true)
        writeText("x")
      }
    }
    val inside = file(FILE)
    check(!file("../x.md").path.isEmpty())
    assertNull(Store.file(context, FILE), "not before the first sync")
    Store.begin(context)
    assertEquals(inside, Store.file(context, FILE))
    for (path in listOf(null, "", "a", "a/c.md", "../x.md", "a/../../x.md", "lent/x", "kept/x")) {
      assertNull(Store.file(context, path), path)
    }
  }

  @Test
  fun `each device keeps its own progress, and all of it is read`() {
    val context = Context(folder.toFile(), mutableMapOf())
    val mine = { Store.mine(context, KITE) }
    assertEquals("no place for kite.101", wrong(mine))
    Store.begin(context)
    for ((model, name) in listOf("SM-X910" to "sm.x910", "!" to "android")) {
      Build.MODEL = model
      assertEquals(name, Store.device())
      assertEquals("", mine())
      Store.keep(context, course = KITE, text = model)
      assertEquals(model, mine())
      Store.keep(context, course = "$KITE.cards", text = "$model's")
    }
    assertEquals("no place for ../x", wrong { Store.mine(context, "../x") })
    val all = Store.files(context, course = KITE, ext = CARDS)
    assertEquals(
      """[{"device":"android","text":"!'s"},{"device":"sm.x910","text":"SM-X910's"}]""",
      all,
    )
    assertTrue(Store.stampOf(context, CARDS).startsWith("androidkite.101.cards.json"))
    assertEquals("", Store.cardStamp(context))
    assertNull(Store.anyWksht(Context(folder.resolve("new").toFile(), mutableMapOf())))
    Build.MODEL = ""
  }

  @Test
  fun `when its folder can't be made, it says which, and what was there stays`() {
    val context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    val inTheWay = File(Store.here(context), Store.MINE)
    inTheWay.makeFolder()
    inTheWay.writeText("in the way")
    val said = wrong { Store.keep(context, course = KITE, text = "mine") }
    assertTrue(said.startsWith("can't make ") && said.endsWith("android"), said)
    assertEquals("in the way", inTheWay.readText())
  }

  @Test
  fun `another device's that can't be read hides none of the others`() {
    val context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    Store.keep(context, course = "$KITE.cards", text = "mine")
    Store.keep(context, course = "tide.102.cards", text = "another course's")
    val broken = File(Store.here(context), "${Store.MINE}broken/$KITE.cards.json")
    check(broken.mkdirs()) // there, and not to be read
    assertEquals(
      """[{"device":"android","text":"mine"},{"device":"broken","text":""}]""",
      Store.files(context, course = KITE, ext = CARDS),
    )
  }

  @Test
  fun `another list of flashcards is seen by its stamp`() {
    val context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    val list = File(Store.here(context), "${Store.CARDS}cards.json")
    list.makeFolder()
    val stamps =
      listOf("[]", "[1]").map { text ->
        list.writeText(text)
        Store.cardStamp(context)
      }
    assertEquals(2, stamps.toSet().size, "$stamps")
    assertEquals(stamps.last(), Store.cardStamp(context))
  }

  @Test
  fun `the first wksht of all`() {
    val context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    assertNull(Store.anyWksht(context))
    val at = File(Store.here(context), "kite.101/product/wkshts/lec/ch.03")
    check(at.mkdirs())
    for (name in listOf("readme.md", "b.wksht.pdf", WKSHT)) File(at, name).writeText("x")
    assertEquals(File(at, WKSHT), Store.anyWksht(context))
  }

  @Test
  fun `a copy beside it never takes another one's place`() {
    val file = folder.resolve(WKSHT).toFile()
    val names =
      List(3) {
        Store.beside(file).apply { writeText("x") }.name
      }
    assertEquals(3, names.toSet().size)
    assertTrue(names.all { it.startsWith("a.android.") && it.endsWith(".wksht.pdf") }, "$names")
    val notes = Store.beside(folder.resolve("2027.01.28.notes.pdf").toFile()).name
    assertTrue(notes.startsWith("2027.01.28.android.") && notes.endsWith(".notes.pdf"), notes)
  }

  @Test
  fun `what's added never takes another one's place`() {
    val context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    val add = { path: String, text: String ->
      val from = folder.resolve("shared.part").apply { writeText(text) }.toFile()
      Store.add(context, from, path).also { assertFalse(from.exists()) }
    }
    assertEquals(listOf(ONE, "$ADDED/one 2.pdf"), listOf(add(ONE, "1"), add(ONE, "2")))
    assertEquals(listOf("$ADDED/a", "$ADDED/a 2"), List(2) { add("$ADDED/a", "3") })
    val texts = listOf(ONE, "$ADDED/one 2.pdf").map { File(Store.here(context), it).readText() }
    assertEquals(listOf("1", "2"), texts)
  }

  /** A sync holds the lock while it takes an empty folder away. */
  @Test
  fun `what's added makes no folder while a sync takes empty ones away`() {
    val context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    val from = folder.resolve("shared.part").apply { writeText("x") }.toFile()
    val adds = thread(start = false) { Store.add(context, from, ONE) }
    val place = File(Store.here(context), ONE)
    synchronized(Store.lock) {
      adds.start()
      while (adds.isAlive && adds.state != Thread.State.BLOCKED) adds.join(5)
      assertFalse(place.parentFile?.exists() == true, "its folder could go before it's in it")
    }
    adds.join()
    assertEquals("x", place.readText())
  }

  @Test
  fun `a mark stays until just that one was written down`() {
    val context = Context(folder.toFile(), mutableMapOf())
    Store.mark(context, key = "a", done = true)
    Store.mark(context, key = "b", done = false)
    val all = JSONObject(Store.waiting(context))
    assertTrue(all.getString("a").startsWith("1 ") && all.getString("b").startsWith("0 "))
    Store.marked(context, key = "a", was = all.getString("a"))
    Store.marked(context, key = "b", was = "an older one")
    assertFalse("\"a\"" in Store.waiting(context))
    assertTrue("\"b\"" in Store.waiting(context))
    assertEquals("", Store.spot(context, "a"))
    Store.spot(context, key = "a", what = "here")
    assertEquals("here", Store.spot(context, "a"))
    assertEquals("""{"a":"here"}""", Store.spotted(context))
    Store.spotted(context, key = "a", was = "here")
    assertEquals("{}", Store.spotted(context))
  }

  @Test
  fun `a vid of the list, or none`() {
    val context = Context(folder.toFile(), mutableMapOf())
    assertNull(Store.vid(context, "a"))
    Store.vids(context, """{"a": {"file": "x"}}""")
    assertEquals("x", Store.vid(context, "a")?.optString("file"))
    assertNull(Store.vid(context, null))
    Store.vids(context, "no JSON")
    assertNull(Store.vid(context, "a"))
  }

  /** A new device that has had everything once. */
  private fun device(at: File = folder.toFile()): Context =
    Context(at, mutableMapOf()).also(Store::begin)

  @Test
  fun `a note that can't be read counts as written on, so it's listed`() {
    val device = device()
    val note = File(Store.here(device), "$KITE/product/notes/lec/2026.01.02/a.notes.pdf")
    note.makeFolder()
    note.writeText("pages")
    val listed = unreadable(note) { Note.written(device, KITE) }
    assertEquals("product/notes/lec/2026.01.02/a.notes.pdf", JSONArray(listed).optString(0))
  }

  @Test
  fun `a name that no file can have gives no file`() {
    val device = device()
    assertNull(Store.file(device, "$KITE/a\u0000.pdf"))
  }

  @Test
  fun `when the true place of the app's folder can't be told, it's used by its own name`() {
    val device = device(File("a\u0000b"))
    assertEquals("onedrive", Store.here(device).name)
  }

  @Test
  fun `progress that can't be read or kept is said to be, never that there's none`() {
    val screen = Activity(device())
    val page = Yours(screen)
    File(Store.here(screen), "${Store.MINE}${Store.device()}/$KITE.json").mkdirs()
    assertNull(page.mine(KITE))
    assertFalse(page.keep(course = KITE, text = "{}"))
  }

  private companion object {
    const val CARDS = ".cards"
    const val KITE = "kite.101"
    const val FILE = "a/b.md"
    const val WKSHT = "a.wksht.pdf"
    const val ADDED = "study.pane/cloud.sync/added/files/android.1"
    const val ONE = "$ADDED/one.pdf"
  }
}
