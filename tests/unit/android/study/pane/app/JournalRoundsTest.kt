package study.pane.app

import java.io.File
import java.io.IOException
import kotlin.random.Random
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Writes on a made-up page, saves it, and ends the app or the device at any moment, over and over.
 *
 * After each end, the saved page and the journal together have every stroke that was finished, once
 * and in order. Each round is made from its number, so one that goes wrong can be run again by it.
 */
internal class JournalRoundsTest {
  /** One wksht, from one end to the next, as the app goes about it. */
  private class Round(number: Int) {
    private val random = Random(number)
    private val disk = MadeUpDisk(random)
    private val folder = File("files")
    private val place = File(folder, "pdf")
    private val whole = File(folder, "pdf.whole")
    private val part = File(folder, "pdf.part")
    private lateinit var journal: Journal
    private var last = 0

    /** What's on the pages, as the library has it. */
    private val page = mutableListOf<JournaledMark>()

    /** What was written, and never was on the disk: the app ended first. */
    private val gone = mutableSetOf<Int>()

    /** The last stroke that the disk has for certain. */
    private var certain = 0

    /** Whether a save went to its place though the journal couldn't be told. */
    private var isUntold = false

    fun run() {
      disk.replace(place, pdf(emptyList()))
      repeat(SESSIONS) {
        open()
        disk.left = random.nextInt(from = 1, until = MOST)
        try {
          repeat(OFTEN) { something() }
        } catch (_: MadeUpDisk.Ended) {
          // right in the middle of it
        } catch (e: IOException) {
          assertTrue(disk.isEnded) { "$e" } // or in the middle of something that was waited for
        }
        disk.end(isDevice = random.nextBoolean())
      }
      open()
    }

    /** Writes a PDF. Saving gives all there is other numbers, as Android's own PDF part does. */
    private fun pdf(marks: List<JournaledMark>) =
      JournalFormat.entry(JournalEntry.Put(marks.map { rounded(it as JournaledMark.Ink) }))

    private fun rounded(ink: JournaledMark.Ink) =
      ink.copy(bounds = ink.bounds.copy(left = ink.bounds.left + 0.001f), pen = null)

    private fun read(pdf: ByteArray): List<JournaledMark> {
      val before = JournalFormat.header(JournalContent.Header("", null))
      return (JournalFormat.read(before + pdf).entries.single().entry as JournalEntry.Put).marks
    }

    private fun open() {
      // As Unsaved does: a save that was written to its end still goes to its place
      if (whole.name in disk.all()) disk.move(from = whole, to = place)
      val its = checkNotNull(disk.read(place))
      journal = JournalFolder(folder, disk, Runnable::run).journal("a.wksht.pdf")
      val opened = journal.open(fingerprint(its))
      page.clear()
      page += read(its)
      page += opened.entries.strokesToPutBack(page).flatten()
      assertEquals(page, page + opened.entries.strokesToPutBack(page).flatten()) {
        "put back twice"
      }
      val numbers = page.map { it.number() }
      assertEquals(numbers.distinct().sorted(), numbers) { "each once, and in order" }
      val kept =
        opened.aside?.let { aside ->
          assertTrue(isUntold) { "it's put aside: ${opened.why.orEmpty()}" }
          val content = JournalFormat.read(checkNotNull(disk.read(aside)))
          content.entries.mapNotNull { it.entry as? JournalEntry.Put }.flatMap { it.marks }
        }
      val there = numbers + kept.orEmpty().map { it.number() }
      assertEquals(emptyList<Int>(), (certain downTo 1).filter { it !in there && it !in gone })
      gone += (1..last).filter { it !in numbers }
      isUntold = false
      certain = last
    }

    private fun something() {
      when (random.nextInt(10)) {
        0,
        1 -> save()
        2 -> disk.isFull = random.nextInt(3) == 0
        3 -> journal.again()
        else -> page.add(write())
      }
      if (disk.isEnded) throw MadeUpDisk.Ended()
      if (journal.unwritten == 0) certain = last
    }

    private fun write(): JournaledMark {
      val its = written(number = ++last)
      journal.put { listOf(its) }
      return its
    }

    private fun save() {
      journal.taken()
      val its = pdf(page)
      // This save doesn't have it, and the journal can hear of it once more when that's over
      val meanwhile = if (random.nextInt(3) == 0) write() else null
      if (journal.unwritten == 0) certain = last
      try {
        if (random.nextInt(5) > 0) keep(its)
      } catch (e: IOException) {
        if (disk.isEnded) throw e
      }
      if (meanwhile != null) {
        if (random.nextBoolean()) journal.put { listOf(meanwhile) }
        page += meanwhile
      }
    }

    private fun keep(pdf: ByteArray) {
      disk.replace(part, pdf)
      val print = fingerprint(pdf)
      try {
        journal.saved(print)
      } catch (e: IOException) {
        if (disk.isEnded) throw e
        isUntold = true
      }
      if (random.nextInt(8) == 0) return // something else goes wrong
      disk.move(from = part, to = whole)
      disk.move(from = whole, to = place)
      journal.placed("a.wksht.pdf", print)
      if (journal.failure == null) isUntold = false
    }
  }

  @Test
  fun `the saved page and the journal always have all that was finished, wherever it ends`() {
    for (number in 1..ROUNDS) {
      try {
        Round(number).run()
      } catch (e: AssertionError) {
        throw AssertionError("round $number: ${e.message.orEmpty()}", e)
      }
    }
  }

  private companion object {
    const val ROUNDS = 3000
    const val SESSIONS = 6

    /** How much is done in one of them, at most, and after how many steps of the disk it ends. */
    const val OFTEN = 60
    const val MOST = 150
  }
}
