package study.pane.app

import java.io.File
import java.io.IOException
import kotlin.random.Random

/**
 * A disk in memory, for ending the app, or the whole device, at any step of what the journal does.
 *
 * It knows of each file what was written and what of that is confirmed, and the same of the names.
 * When only the app ends, all that was written is still there. When the device does, each that
 * wasn't confirmed can be there, or not, or in part, or as zeros.
 */
internal class MadeUpDisk(private val random: Random) : JournalDisk {
  /** The app has ended: nothing it asks of the disk happens anymore. */
  class Ended : Error("the app has ended")

  private class Content(var confirmed: ByteArray, var written: ByteArray) {
    /** The disk has all of it for certain. */
    fun confirm() {
      confirmed = written
    }
  }

  private var names = emptyMap<String, Content>()
  private var confirmedNames = emptyMap<String, Content>()

  /** After how many more steps the app ends. */
  var left: Int = Int.MAX_VALUE

  /** Whether there's no room for anything more. */
  var isFull: Boolean = false

  /** Whether the app has ended. */
  val isEnded: Boolean
    get() = left <= 0

  private fun step(before: () -> Unit = {}) {
    if (left > 0) left--
    if (left > 0) return
    before()
    throw Ended()
  }

  private fun part(bytes: ByteArray) = bytes.copyOf(random.nextInt(bytes.size + 1))

  override fun read(file: File): ByteArray? {
    if (isEnded) throw Ended()
    return names[file.name]?.written
  }

  /** Gives the names of all files. */
  fun all(): Set<String> = names.keys

  override fun append(file: File, at: Long, bytes: ByteArray): Boolean {
    if (isEnded) throw Ended()
    val its = names[file.name]?.takeIf { it.written.size >= at } ?: return false
    fill(its, before = its.written.copyOf(at.toInt()), bytes = bytes)
    return true
  }

  private fun fill(its: Content, before: ByteArray, bytes: ByteArray) {
    step { its.written = before + part(bytes) }
    if (isFull) {
      its.written = before + part(bytes)
      throw IOException("No space left on device")
    }
    its.written = before + bytes
    step()
    its.confirm()
  }

  override fun replace(file: File, bytes: ByteArray) {
    if (isEnded) throw Ended()
    val its = Content(confirmed = ByteArray(0), written = ByteArray(0))
    val part = File(file.path + FileJournalDisk.PART)
    names += part.name to its
    fill(its, before = ByteArray(0), bytes = bytes)
    move(from = part, to = file)
  }

  override fun delete(file: File) {
    step()
    names -= file.name
  }

  override fun move(from: File, to: File) {
    step()
    names = names - from.name + (to.name to names.getValue(from.name))
    step()
    confirmedNames = names
  }

  /** Ends the app, or the device with it, and starts again with what the disk has then. */
  fun end(isDevice: Boolean) {
    if (isDevice) {
      names =
        (names.keys + confirmedNames.keys)
          .mapNotNull { name ->
            val its = (if (random.nextBoolean()) names else confirmedNames)[name]
            its?.let { name to it }
          }
          .toMap()
      for (its in names.values) its.written = found(its)
    }
    names = names.mapValues { Content(confirmed = it.value.written, written = it.value.written) }
    confirmedNames = names
    left = Int.MAX_VALUE
    isFull = false
  }

  private fun found(its: Content): ByteArray {
    val same = its.confirmed.zip(its.written).takeWhile { (a, b) -> a == b }.size
    val kept = its.written.copyOf(random.nextInt(from = same, until = its.written.size + 1))
    return when (random.nextInt(4)) {
      0 -> its.confirmed
      1 -> its.written
      2 -> kept
      else -> kept + ByteArray(its.written.size - kept.size)
    }
  }
}
