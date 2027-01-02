package study.pane.app

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.util.zip.CRC32

/**
 * The bytes of a journal. The layout is the app's own, and written down here, number by number.
 *
 * A file is the letters "PaneJrnl", the version (Int), and then blocks. A block is the length of
 * what it holds (Int), its kind (Byte), what it holds, and a CRC32 (Int) of everything in it before
 * that. The first block is the header, of kind 0, and its CRC32 is of the letters and the version
 * too. All numbers are big-endian.
 *
 * What a later version may do, and what an older one then does with it:
 * - **A new kind of entry:** the older one passes over it, and reads on. So a new kind never
 *   changes what the ones before or after it mean.
 * - **More at the end of what a block holds:** the older one leaves it out.
 * - **Anything else is a new version number.** The older one reads nothing of that file, and it's
 *   kept as it is (JournalFolder). A newer one reads every version before it, for good.
 */
internal object JournalFormat {
  /** The version that's written. */
  const val VERSION: Int = 1
  private const val HEADER = 0
  private const val PUT = 1
  private const val GONE = 2
  private const val MOVED = 3
  private const val TAKEN = 4
  private const val SAVED = 5
  private const val AGAIN = 6

  private const val INK = 1
  private const val HIGHLIGHT = 2
  private val MAGIC = "PaneJrnl".toByteArray(Charsets.US_ASCII)
  private const val DIGEST = 32
  private const val INT = 4

  /** What a block has beside what it holds: its length and kind before that, and the CRC32. */
  private const val BEFORE = INT + 1
  private const val AROUND = BEFORE + INT

  /** Writes how a journal begins. */
  fun header(header: JournalContent.Header): ByteArray {
    val first = bytes {
      write(MAGIC)
      writeInt(VERSION)
    }
    return first +
      block(HEADER, before = first) {
        text(header.path)
        writeBoolean(header.after != null)
        header.after?.let { fingerprint(it) }
      }
  }

  /** Writes an entry. */
  fun entry(entry: JournalEntry): ByteArray =
    when (entry) {
      is JournalEntry.Put -> block(PUT) { all(entry.marks) { mark(it) } }
      is JournalEntry.Again -> block(AGAIN) { all(entry.marks) { mark(it) } }
      is JournalEntry.Gone -> block(GONE) { all(entry.looks) { mark(it) } }
      is JournalEntry.Moved ->
        block(MOVED) {
          all(entry.marks) { (from, to) ->
            mark(from)
            mark(to)
          }
        }
      JournalEntry.Taken -> block(TAKEN) {}
      is JournalEntry.Saved -> block(SAVED) { fingerprint(entry.file) }
      is JournalEntry.Unknown -> throw IllegalArgumentException("only a newer version can write it")
    }

  /** Reads a journal as far as it's whole. It fails when not even its header is. */
  fun read(bytes: ByteArray): JournalContent {
    wrong(bytes)?.let { throw UnreadableJournalException(it) }
    val begins = MAGIC.size + INT
    val first = whole(bytes, begins, before = begins)
    val header = first?.takeIf { it.kind == HEADER }?.let { held(bytes, it) { header() } }
    if (header == null) throw UnreadableJournalException("its header is damaged")
    val entries =
      generateSequence(whole(bytes, first.end)) { whole(bytes, it.end) }
        .map { JournalContent.Located(entry = entry(bytes, it), start = it.start, end = it.end) }
        .toList()
    val good = entries.lastOrNull()?.end ?: first.end
    return JournalContent(
      header = header,
      entries = entries,
      start = first.end,
      good = good,
      isDamaged = isDamaged(bytes, good),
    )
  }

  /** Says why this version can't read it, going by its first letters and its version. */
  private fun wrong(bytes: ByteArray): String? {
    val isJournal = bytes.size >= MAGIC.size + INT && bytes.copyOf(MAGIC.size).contentEquals(MAGIC)
    if (!isJournal) return "it's no journal"
    val version = number(bytes, MAGIC.size)
    return if (version == VERSION) null else "it's of version $version"
  }

  // ---- blocks

  private data class Block(val start: Int, val kind: Int, val end: Int)

  private fun bytes(write: DataOutputStream.() -> Unit): ByteArray =
    ByteArrayOutputStream().also { out -> DataOutputStream(out).use { it.write() } }.toByteArray()

  private fun block(
    kind: Int,
    before: ByteArray = ByteArray(0),
    write: DataOutputStream.() -> Unit,
  ): ByteArray {
    val its = bytes(write)
    val block = bytes {
      writeInt(its.size)
      writeByte(kind)
      write(its)
    }
    val crc = CRC32()
    crc.update(before)
    crc.update(block)
    return block + bytes { writeInt(crc.value.toInt()) }
  }

  private fun number(bytes: ByteArray, at: Int): Int = ByteBuffer.wrap(bytes).getInt(at)

  /** Gives where the block that starts here ends by its length, or nothing if that can't be. */
  private fun end(bytes: ByteArray, start: Int): Int? {
    val room = bytes.size - start - AROUND
    if (room < 0) return null
    return number(bytes, start).takeIf { it in 0..room }?.let { start + AROUND + it }
  }

  /** Gives the block that starts here if it's whole. Its CRC32 is also of this many before it. */
  private fun whole(bytes: ByteArray, start: Int, before: Int = 0): Block? {
    val end = end(bytes, start) ?: return null
    val crc = CRC32()
    crc.update(bytes, start - before, end - INT - start + before)
    if (crc.value.toInt() != number(bytes, end - INT)) return null
    return Block(start = start, kind = bytes[start + INT].toInt() and 0xff, end = end)
  }

  /**
   * Says whether a whole entry comes after one that's wrong.
   *
   * Then it's no end that was cut off: the disk has lost something in the middle. After a crash,
   * the end of a file can also be zeros, and those are never an entry.
   */
  private fun isDamaged(bytes: ByteArray, good: Int): Boolean =
    (good + 1..bytes.size - AROUND).any { whole(bytes, it) != null }

  /** Reads what a block holds, or gives nothing when it isn't what its kind says. */
  private fun <T> held(bytes: ByteArray, block: Block, holds: DataInputStream.() -> T): T? {
    val from = block.start + BEFORE
    return try {
      DataInputStream(ByteArrayInputStream(bytes, from, block.end - INT - from)).use { it.holds() }
    } catch (_: IOException) {
      null
    }
  }

  private fun entry(bytes: ByteArray, block: Block): JournalEntry =
    held(bytes, block) {
      when (block.kind) {
        PUT -> JournalEntry.Put(all { mark() })
        AGAIN -> JournalEntry.Again(all { mark() })
        GONE -> JournalEntry.Gone(all { mark() })
        MOVED -> JournalEntry.Moved(all { mark() to mark() })
        TAKEN -> JournalEntry.Taken
        SAVED -> JournalEntry.Saved(fingerprint())
        else -> null
      }
    } ?: JournalEntry.Unknown(block.kind)

  // ---- what they hold, each written and then read

  private fun <T> DataOutputStream.all(its: List<T>, write: DataOutputStream.(T) -> Unit) {
    writeInt(its.size)
    for (one in its) write(one)
  }

  private fun <T> DataInputStream.all(one: DataInputStream.() -> T): List<T> {
    val count = readInt()
    // Each has a byte at least. So a number that can't be never asks for all the memory there is
    if (count !in 0..available()) throw IOException("there can't be $count")
    return List(count) { one() }
  }

  private fun DataOutputStream.text(text: String) {
    val its = text.toByteArray()
    writeInt(its.size)
    write(its)
  }

  private fun DataInputStream.text(): String {
    val size = readInt()
    if (size !in 0..available()) throw IOException("there can't be $size letters")
    return String(ByteArray(size).also(::readFully))
  }

  private fun DataInputStream.header() =
    JournalContent.Header(path = text(), after = if (readBoolean()) fingerprint() else null)

  private fun DataOutputStream.fingerprint(its: PdfFingerprint) {
    writeLong(its.size)
    writeLong(its.time)
    write(its.sha256.hexToByteArray())
  }

  private fun DataInputStream.fingerprint() =
    PdfFingerprint(
      size = readLong(),
      time = readLong(),
      sha256 = ByteArray(DIGEST).also(::readFully).toHexString(),
    )

  private fun DataOutputStream.mark(mark: JournaledMark) {
    when (mark) {
      is JournaledMark.Ink -> {
        writeByte(INK)
        writeInt(mark.page)
        box(mark.bounds)
        all(mark.paths) { path(it) }
        writeBoolean(mark.pen != null)
        mark.pen?.let { pen(it) }
      }
      is JournaledMark.Highlight -> {
        writeByte(HIGHLIGHT)
        writeInt(mark.page)
        all(mark.boxes) { box(it) }
        writeInt(mark.color)
      }
    }
  }

  private fun DataInputStream.mark(): JournaledMark =
    when (val kind = readUnsignedByte()) {
      INK ->
        JournaledMark.Ink(
          page = readInt(),
          bounds = box(),
          paths = all { path() },
          pen = if (readBoolean()) pen() else null,
        )
      HIGHLIGHT ->
        JournaledMark.Highlight(page = readInt(), boxes = all { box() }, color = readInt())
      else -> throw IOException("nothing of kind $kind is written on a page")
    }

  private fun DataOutputStream.path(path: JournaledMark.Path) {
    writeInt(path.color)
    writeFloat(path.width)
    all(path.points) { point ->
      writeFloat(point.x)
      writeFloat(point.y)
      writeByte(point.command)
    }
  }

  private fun DataInputStream.path() =
    JournaledMark.Path(
      color = readInt(),
      width = readFloat(),
      points =
        all { JournaledMark.Point(x = readFloat(), y = readFloat(), command = readUnsignedByte()) },
    )

  private fun DataOutputStream.box(box: JournaledMark.Box) {
    writeFloat(box.left)
    writeFloat(box.top)
    writeFloat(box.right)
    writeFloat(box.bottom)
  }

  private fun DataInputStream.box() =
    JournaledMark.Box(
      left = readFloat(),
      top = readFloat(),
      right = readFloat(),
      bottom = readFloat(),
    )

  private fun DataOutputStream.pen(pen: JournaledMark.Pen) {
    text(pen.brush)
    writeInt(pen.color)
    writeFloat(pen.size)
    writeFloat(pen.epsilon)
    all(pen.inputs) { input ->
      writeFloat(input.x)
      writeFloat(input.y)
      writeLong(input.time)
      writeFloat(input.pressure)
      writeFloat(input.tilt)
      writeFloat(input.orientation)
    }
  }

  private fun DataInputStream.pen() =
    JournaledMark.Pen(
      brush = text(),
      color = readInt(),
      size = readFloat(),
      epsilon = readFloat(),
      inputs =
        all {
          JournaledMark.Input(
            x = readFloat(),
            y = readFloat(),
            time = readLong(),
            pressure = readFloat(),
            tilt = readFloat(),
            orientation = readFloat(),
          )
        },
    )
}
