package study.pane.app

import java.io.File

/**
 * What the journal asks of the disk. Each of them is over only once the disk has confirmed it, and
 * fails when it can't. All of it is on the journal's own thread.
 */
internal interface JournalDisk {
  /** Gives what's in a file, or nothing when there is none. */
  fun read(file: File): ByteArray?

  /**
   * Writes this from that place on, in place of whatever was there.
   *
   * It says no, and changes nothing, when the file is gone or doesn't reach that far.
   */
  fun append(file: File, at: Long, bytes: ByteArray): Boolean

  /** Writes a whole file, over the one that's there. At any moment there's either one or none. */
  fun replace(file: File, bytes: ByteArray)

  /** Takes a file away. */
  fun delete(file: File)

  /** Gives a file another name. */
  fun move(from: File, to: File)
}
