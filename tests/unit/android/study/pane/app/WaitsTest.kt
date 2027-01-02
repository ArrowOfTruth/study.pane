package study.pane.app

import java.io.File
import java.io.IOException
import java.nio.file.Path
import org.json.JSONObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** What you made that can't be written yet: it's still there after the app was ended. */
internal class WaitsTest {
  @TempDir lateinit var files: Path

  private lateinit var folder: File
  private val disk = Disk()

  /** Notes what it was asked to wait for, and can be full. */
  private class Disk : Waits.Disk {
    val asked = mutableListOf<String>()

    /** Says whether there's no room for this one. */
    var isFull: (File) -> Boolean = { false }

    override fun settle(file: File) {
      asked += "all of ${file.name.substringAfter('.')}"
      if (isFull(file)) throw IOException("no room")
    }

    override fun settleNames(folder: File) {
      asked += "the names in ${folder.name}"
    }
  }

  @BeforeEach
  fun begin() {
    folder = files.resolve("waits").toFile()
  }

  /** The app, started anew: it knows only what's on the disk. */
  private fun started() = Waits(folder, disk)

  private fun bytes(size: Int) = "$size bytes"

  private fun text(vararg its: Pair<String, String>) = JSONObject(mapOf(*its)).toString()

  private fun all() = folder.listFiles().orEmpty().sortedBy(File::getName)

  @Test
  fun `each thing that waits is there after the app was ended, to the letter`() {
    val note = """[{"note":{"html":"<div>\"a\" \\ b</div>"},"last":null}]"""
    started().apply {
      hold(kind = NOTES, changes = text(KITE to note, TIDE to "second"))
      hold(kind = CARDS, changes = text(KITE to ANSWERS))
    }
    assertEquals(3, all().size, "a file for each")
    val its = started()
    assertEquals(note, JSONObject(its.held(NOTES)).getString(KITE))
    assertEquals("second", JSONObject(its.held(NOTES)).getString(TIDE))
    assertEquals(text(KITE to ANSWERS), its.held(CARDS))
    assertEquals("", its.held("colors"))
  }

  @Test
  fun `the disk has all of it before it gets its name, and then the name`() {
    started().hold(kind = NOTES, changes = text(KITE to "a"))
    val (above, whole, names) = disk.asked
    assertEquals("the names in ${files.toFile().name}", above)
    assertEquals("all of json.tmp", whole)
    assertEquals("the names in waits", names)
    assertEquals(3, disk.asked.size)
  }

  @Test
  fun `what's written is gone, also after the app was ended, and the rest stays`() {
    val its = started()
    its.hold(kind = NOTES, changes = text(KITE to "a", TIDE to "b"))
    disk.asked.clear()
    its.hold(kind = NOTES, changes = text(TIDE to "b"))
    assertEquals(listOf("the names in waits"), disk.asked)
    assertEquals(text(TIDE to "b"), its.held(NOTES))
    assertEquals(text(TIDE to "b"), started().held(NOTES))
    its.hold(kind = NOTES, changes = "")
    assertEquals(listOf("", ""), listOf(its.held(NOTES), started().held(NOTES)))
    assertEquals(emptyList<File>(), all())
  }

  @Test
  fun `it says when more waits than before, which the note's other place has to hear of`() {
    val its = started()
    fun waits(vararg all: Pair<String, String>) = its.hold(kind = NOTES, changes = text(*all))
    assertEquals(true, waits(KITE to "alpha bravo"))
    assertEquals(false, waits(KITE to "alpha bravo"), "tried again, and it's the same")
    assertEquals(true, waits(KITE to "alpha charlie, bravo"))
    assertEquals(true, waits(KITE to "alpha charlie, bravo", TIDE to "b"))
    assertEquals(false, waits(TIDE to "b"), "one is written, which is told by itself")
    assertEquals(false, its.hold(kind = NOTES, changes = ""))
    disk.isFull = { true }
    assertEquals(true, waits(KITE to "only in the app"))
    assertEquals(false, waits(KITE to "only in the app"))
  }

  @Test
  fun `it's the same after 3 starts, and nothing is written again that's there`() {
    val now = text(KITE to "a")
    started().hold(kind = NOTES, changes = now)
    disk.asked.clear()
    repeat(3) {
      val its = started()
      assertEquals(now, its.held(NOTES))
      its.hold(kind = NOTES, changes = now)
    }
    assertEquals(emptyList<String>(), disk.asked)
    assertEquals(1, all().size)
  }

  @Test
  fun `the oldest is first, also when the clock was set back`() {
    folder.mkdirs()
    val late = System.currentTimeMillis() + 1_000_000
    File(folder, "$late.json").writeText(text("kind" to NOTES, "of" to TIDE, "what" to "old"))
    File(folder, "9.json").writeText(text("kind" to NOTES, "of" to FIRST, "what" to "oldest"))
    val its = started()
    val were = text(FIRST to "oldest", TIDE to "old")
    assertEquals(were, its.held(NOTES))
    its.hold(
      kind = NOTES,
      changes = text(FIRST to "oldest, changed", TIDE to "old", KITE to "new"),
    )
    assertEquals(
      text(FIRST to "oldest, changed", TIDE to "old", KITE to "new"),
      started().held(NOTES),
    )
  }

  @Test
  fun `cut off at any byte, the one before it is whole, and the rest too`() {
    val its = started()
    its.hold(kind = NOTES, changes = text(KITE to "before"))
    its.hold(kind = CARDS, changes = text(KITE to ANSWERS))
    val (note) = all()
    val next = text("kind" to NOTES, "of" to KITE, "what" to "after").toByteArray()
    for (size in 0..next.size) {
      val part = File(folder, "${note.name}.tmp")
      part.writeBytes(next.copyOf(size))
      val anew = started()
      assertEquals(text(KITE to "before"), anew.held(NOTES), bytes(size))
      assertEquals(text(KITE to ANSWERS), anew.held(CARDS))
      assertTrue(!part.exists())
    }
  }

  @Test
  fun `one that can't be read is left as it is, and holds up none of the others`() {
    val its = started()
    its.hold(kind = NOTES, changes = text(KITE to "a"))
    its.hold(kind = CARDS, changes = text(KITE to ANSWERS))
    val (note) = all()
    val whole = note.readBytes()
    for (size in 0 until whole.size) {
      note.writeBytes(whole.copyOf(size))
      val anew = started()
      assertEquals("", anew.held(NOTES), bytes(size))
      assertEquals(text(KITE to ANSWERS), anew.held(CARDS))
      anew.hold(kind = NOTES, changes = text(TIDE to "b"))
      assertEquals(size.toLong(), note.length(), "it's never written over")
      anew.hold(kind = NOTES, changes = "")
      assertEquals(2, all().size)
    }
  }

  @Test
  fun `with no room at all it waits in the app, and goes to the disk once there is some`() {
    val its = started()
    its.hold(kind = NOTES, changes = text(KITE to "a"))
    disk.isFull = { true }
    its.hold(kind = NOTES, changes = text(KITE to "ab"))
    assertEquals(text(KITE to "ab"), its.held(NOTES))
    assertEquals(text(KITE to "a"), started().held(NOTES), "the one before it stays")
    assertEquals(1, all().size, "and nothing half")
    disk.isFull = { false }
    its.hold(kind = NOTES, changes = text(KITE to "ab")) // the next try
    assertEquals(text(KITE to "ab"), started().held(NOTES))
  }

  @Test
  fun `a folder that can't be made is no different`() {
    folder.writeText(IN_THE_WAY)
    val its = started()
    its.hold(kind = NOTES, changes = text(KITE to "a"))
    assertEquals(text(KITE to "a"), its.held(NOTES))
    check(folder.delete())
    its.hold(kind = CARDS, changes = text(KITE to "b")) // anything that comes next takes it along
    assertEquals(text(KITE to "a"), started().held(NOTES))
  }

  @Test
  fun `what the disk doesn't let go of is tried again each time it's asked`() {
    val its = started()
    its.hold(kind = NOTES, changes = text(KITE to "a"))
    val (note) = all()
    // a folder with something in it can't be deleted
    check(note.delete() && File(note, IN_THE_WAY).mkdirs())
    its.hold(kind = NOTES, changes = "")
    assertTrue(note.exists())
    check(File(note, IN_THE_WAY).delete())
    assertEquals("", its.held(NOTES))
    assertTrue(!note.exists(), "asked for, before anything newer is written")
    disk.asked.clear()
    its.held(NOTES)
    assertEquals(emptyList<String>(), disk.asked, "and then no more")
  }

  @Test
  fun `a folder that can be made later has its own name on the disk too`() {
    folder.writeText(IN_THE_WAY)
    val its = started()
    its.hold(kind = NOTES, changes = text(KITE to "a"))
    check(folder.delete())
    disk.asked.clear()
    its.hold(kind = NOTES, changes = text(KITE to "a"))
    assertEquals("the names in ${files.toFile().name}", disk.asked.first())
  }

  @Test
  fun `a mark counts as taken only once the progress it's in is on the disk`() {
    val its = started()
    val mark = text("mark $KITE|a" to "1 100")
    disk.isFull = { PROGRESS in it.readText() }
    its.hold(kind = PROGRESS, changes = text(KITE to DONE))
    its.hold(kind = TAKEN, changes = mark)
    assertEquals(mark, its.held(TAKEN))
    assertEquals(listOf("", ""), started().run { listOf(held(PROGRESS), held(TAKEN)) })
    disk.isFull = { false }
    its.hold(kind = PROGRESS, changes = text(KITE to DONE))
    assertEquals(mark, started().held(TAKEN))
  }

  @Test
  fun `when something can't be read, no mark counts as taken, since it can have been in that`() {
    val its = started()
    its.hold(kind = PROGRESS, changes = text(KITE to DONE))
    its.hold(kind = NOTES, changes = text(KITE to "a"))
    its.hold(kind = TAKEN, changes = text("mark $KITE|a" to "1 100"))
    val (progress, _, taken) = all()
    val whole = progress.readBytes()
    val were = taken.readBytes()
    for (size in 0 until whole.size) {
      progress.writeBytes(whole.copyOf(size))
      taken.writeBytes(were)
      val anew = started()
      assertEquals("", anew.held(TAKEN), bytes(size))
      assertEquals(text(KITE to "a"), anew.held(NOTES))
      assertTrue(!taken.exists(), "it's gone for good")
      assertTrue(progress.exists())
    }
  }

  private companion object {
    const val KITE = "kite.101"
    const val TIDE = "tide.102"
    const val FIRST = "first.1"
    const val ANSWERS = "answers"
    const val NOTES = "notes"
    const val IN_THE_WAY = "in the way"
    const val CARDS = "cards"
    const val PROGRESS = "progress"
    const val TAKEN = "taken"
    const val DONE = "a is done"
  }
}
