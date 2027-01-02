package study.pane.app

import java.nio.ByteBuffer
import java.util.zip.CRC32
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** What's in a journal's file is read again by every later version, and as far as it's whole. */
internal class JournalFormatTest {
  private val pdf = fingerprint("a pdf".toByteArray())
  private val other = fingerprint("another".toByteArray())
  private val header = JournalFormat.header(JournalContent.Header(WKSHT_PATH, pdf))

  private fun journal(vararg entries: JournalEntry) =
    entries.fold(header) { all, one -> all + JournalFormat.entry(one) }

  private fun put(number: Int) = JournalEntry.Put(listOf(written(number)))

  private fun entries(bytes: ByteArray) = JournalFormat.read(bytes).entries.map { it.entry }

  @Test
  fun `version 1 is written and read by these very bytes`() {
    val bytes = V1.joinToString("").hexToByteArray()
    val read = JournalFormat.read(bytes)
    val path = JournaledMark.Path(color = PURPLE, width = 1.5f, points = POINTS)
    val box = JournaledMark.Box(left = 10.5f, top = 20.25f, right = 30.5f, bottom = 40.75f)
    val input =
      JournaledMark.Input(
        x = 10.5f,
        y = 20.25f,
        time = 7,
        pressure = 0.5f,
        tilt = 0.25f,
        orientation = -1f,
      )
    val pen =
      JournaledMark.Pen(
        brush = "pen 2",
        color = PURPLE,
        size = 1.5f,
        epsilon = 0.1f,
        inputs = listOf(input),
      )
    val ink = JournaledMark.Ink(page = 3, bounds = box, paths = listOf(path), pen = pen)
    val lines =
      listOf(
        JournaledMark.Box(left = 1f, top = 2f, right = 3f, bottom = 4f),
        JournaledMark.Box(left = 5f, top = 6f, right = 7f, bottom = 8f),
      )
    val moved =
      JournaledMark.Ink(
        page = 3,
        bounds = JournaledMark.Box(left = 11.5f, top = 21.25f, right = 31.5f, bottom = 41.75f),
        paths =
          listOf(
            path.copy(
              points =
                listOf(
                  JournaledMark.Point(x = 11.5f, y = 21.25f, command = 0),
                  JournaledMark.Point(x = 31.5f, y = 41.75f, command = 1),
                ),
            ),
          ),
      )
    val sum = ByteArray(32) { it.toByte() }.toHexString()
    val file = PdfFingerprint(size = 123_456, time = 1_800_000_000_000, sha256 = sum)
    val all =
      listOf(
        JournalEntry.Put(listOf(ink, JournaledMark.Highlight(page = 4, boxes = lines, YELLOW))),
        JournalEntry.Gone(listOf(ink.look())),
        JournalEntry.Moved(listOf(ink.look() to moved)),
        JournalEntry.Taken,
        JournalEntry.Saved(file),
        JournalEntry.Again(listOf(ink)),
      )
    assertEquals(JournalContent.Header("kite.101/a b.wksht.pdf", file), read.header)
    assertEquals(all, read.entries.map { it.entry })
    val again =
      all.fold(JournalFormat.header(read.header)) { a, one -> a + JournalFormat.entry(one) }
    assertEquals(bytes.toHexString(), again.toHexString())
  }

  @Test
  fun `numbers come back to the last bit`() {
    val odd = listOf(-0f, Float.MIN_VALUE, Float.MAX_VALUE, 0.1f, Float.NEGATIVE_INFINITY)
    val points = odd.map { JournaledMark.Point(x = it, y = -it, command = 255) }
    val ink = written(1).let { it.copy(paths = listOf(it.paths.first().copy(points = points))) }
    assertEquals(
      listOf(JournalEntry.Put(listOf(ink))),
      entries(journal(JournalEntry.Put(listOf(ink)))),
    )
  }

  @Test
  fun `cut off at any byte, all before the last whole entry counts`() {
    val its = listOf(put(1), JournalEntry.Taken, put(2), JournalEntry.Saved(pdf), put(3))
    val bytes = journal(*its.toTypedArray())
    val ends = JournalFormat.read(bytes).entries.map { it.end }
    assertEquals(bytes.size, ends.last())
    for (size in 0..bytes.size) {
      val cut = bytes.copyOf(size)
      if (size < header.size) {
        assertThrows(UnreadableJournalException::class.java) { JournalFormat.read(cut) }
        continue
      }
      for (rest in listOf(cut, cut + ByteArray(bytes.size - size))) { // or zeros from there on
        val read = JournalFormat.read(rest)
        val count = ends.count { it <= size }
        assertEquals(its.take(count), read.entries.map { it.entry }) { "cut off at $size" }
        assertEquals(ends.take(count).lastOrNull() ?: header.size, read.good)
        assertFalse(read.isDamaged)
      }
    }
  }

  @Test
  fun `one wrong byte anywhere ends the reading there, and says when there was more`() {
    val its = listOf(put(1), put(2), put(3))
    val bytes = journal(*its.toTypedArray())
    val ends = JournalFormat.read(bytes).entries.map { it.end }
    for (at in bytes.indices) {
      val wrong = bytes.copyOf().also { it[at] = (it[at].toInt() xor 0x10).toByte() }
      if (at < header.size) {
        assertThrows(UnreadableJournalException::class.java) { JournalFormat.read(wrong) }
      } else {
        val read = JournalFormat.read(wrong)
        val count = ends.count { it <= at }
        assertEquals(its.take(count), read.entries.map { it.entry }) { "wrong at $at" }
        assertEquals(count < its.lastIndex, read.isDamaged) { "wrong at $at" }
      }
    }
  }

  @Test
  fun `an entry of a later kind is passed over, and what comes after it still counts`() {
    val later = JournalFormat.entry(JournalEntry.Taken).copyOf()
    later[4] = 99
    val sum = CRC32().apply { update(later, 0, 5) }.value.toInt()
    for (i in 0..3) later[5 + i] = (sum ushr 8 * (3 - i)).toByte()
    val bytes = journal(put(1)) + later + JournalFormat.entry(put(2))
    assertEquals(listOf(put(1), JournalEntry.Unknown(99), put(2)), entries(bytes))
  }

  @Test
  fun `what a later version adds at the end of an entry is left out`() {
    val its = JournalFormat.entry(put(1))
    val held = its.copyOfRange(fromIndex = 5, toIndex = its.size - 4) + byteArrayOf(1, 2, 3)
    val longer = block(kind = 1, holds = held)
    assertEquals(listOf(put(1), put(2)), entries(header + longer + JournalFormat.entry(put(2))))
  }

  @Test
  fun `numbers that can't be are no entry, and never ask for all the memory`() {
    val many = block(kind = 1, holds = byteArrayOf(0x7f, -1, -1, -1))
    assertEquals(
      listOf(JournalEntry.Unknown(1), put(2)),
      entries(header + many + JournalFormat.entry(put(2))),
    )
  }

  private fun block(kind: Int, holds: ByteArray): ByteArray {
    val its = ByteBuffer.allocate(holds.size + 9)
    its.putInt(holds.size).put(kind.toByte()).put(holds)
    val sum = CRC32().apply { update(its.array(), 0, holds.size + 5) }
    return its.putInt(sum.value.toInt()).array()
  }

  @Test
  fun `a file of a later version, or no journal at all, isn't read`() {
    val later = journal(put(1)).also { it[11] = 2 }
    val why = assertThrows(UnreadableJournalException::class.java) { JournalFormat.read(later) }
    assertEquals("it's of version 2", why.message)
    val other = "%PDF-1.7 and a lot more".toByteArray()
    assertThrows(UnreadableJournalException::class.java) { JournalFormat.read(other) }
  }

  // ---- which of it a PDF lacks

  private fun since(now: PdfFingerprint?, vararg entries: JournalEntry) =
    JournalFormat.read(journal(*entries)).since(now)

  @Test
  fun `the PDF it comes after lacks all of it, whatever became of a save since`() {
    val all = arrayOf(put(1), JournalEntry.Taken, JournalEntry.Saved(other), put(2))
    assertEquals(all.toList(), since(pdf.copy(time = 5), *all))
  }

  @Test
  fun `its own save lacks only what came after the pages were taken for it`() {
    val third = fingerprint("a third".toByteArray())
    val all =
      arrayOf(
        put(1),
        JournalEntry.Taken, // this one failed
        put(2),
        JournalEntry.Taken,
        put(3),
        JournalEntry.Saved(other),
        put(4),
        JournalEntry.Taken,
        JournalEntry.Saved(third),
        put(5),
      )
    assertEquals(all.drop(4), since(other, *all))
    assertEquals(all.drop(8), since(third, *all))
  }

  @Test
  fun `a PDF that it doesn't know gets nothing of it, also when a save was under way`() {
    assertNull(since(other, put(1), JournalEntry.Taken))
    assertNull(since(null, put(1)))
    assertNull(since(pdf.copy(size = 1), put(1)))
  }

  @Test
  fun `notes without a file have a journal too, until their first save`() {
    val before =
      JournalFormat.header(JournalContent.Header(WKSHT_PATH, null)) + JournalFormat.entry(put(1))
    val read = JournalFormat.read(before)
    assertEquals(listOf(put(1)), read.since(null))
    assertNull(read.since(pdf))
  }

  @Test
  fun `a look has only what a save leaves as it is`() {
    val pen = quickPen()
    val long =
      written(1, pen = pen).let { ink ->
        val middle = JournaledMark.Point(x = 1f, y = 1f, command = 1)
        ink.copy(paths = ink.paths.map { it.copy(points = it.points + middle + it.points) })
      }
    assertEquals(written(1), long.look())
    assertTrue(JournaledMark.Highlight(0, emptyList(), 1).run { look() === this })
  }

  private companion object {
    const val WKSHT_PATH = "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"
    const val PURPLE: Int = 0xff112233.toInt()
    const val YELLOW: Int = 0x66ffee00
    val POINTS =
      listOf(
        JournaledMark.Point(x = 10.5f, y = 20.25f, command = 0),
        JournaledMark.Point(x = 20f, y = 30f, command = 1),
        JournaledMark.Point(x = 30.5f, y = 40.75f, command = 1),
      )

    /** Made from the description in JournalFormat.kt, by another program. Never change these. */
    val V1 =
      listOf(
        // header
        "50616e654a726e6c000000010000004b00000000166b6974652e3130312f6120622e776b7368742e",
        "70646601000000000001e240000001a3185c5000000102030405060708090a0b0c0d0e0f10111213",
        "1415161718191a1b1c1d1e1faa551f98",
        // a stroke and a highlight, put
        "000000a7010000000201000000034128000041a2000041f400004223000000000001ff1122333fc0",
        "0000000000034128000041a200000041a0000041f000000141f40000422300000101000000057065",
        "6e2032ff1122333fc000003dcccccd000000014128000041a2000000000000000000073f0000003e",
        "800000bf8000000200000004000000023f80000040000000404000004080000040a0000040c00000",
        "40e000004100000066ffee0067a7c77e",
        // gone
        "0000003c020000000101000000034128000041a2000041f400004223000000000001ff1122333fc0",
        "0000000000024128000041a200000041f400004223000001000da9c4ae",
        // moved
        "00000074030000000101000000034128000041a2000041f400004223000000000001ff1122333fc0",
        "0000000000024128000041a200000041f4000042230000010001000000034138000041aa000041fc",
        "00004227000000000001ff1122333fc00000000000024138000041aa00000041fc00004227000001",
        "00bf0eb5c3",
        // taken
        "0000000004c14f3304",
        // saved
        "0000003005000000000001e240000001a3185c5000000102030405060708090a0b0c0d0e0f101112",
        "131415161718191a1b1c1d1e1fde5caf4f",
        // told again
        "0000007a060000000101000000034128000041a2000041f400004223000000000001ff1122333fc0",
        "0000000000034128000041a200000041a0000041f000000141f40000422300000101000000057065",
        "6e2032ff1122333fc000003dcccccd000000014128000041a2000000000000000000073f0000003e",
        "800000bf800000fa0e13f0",
      )
  }
}
