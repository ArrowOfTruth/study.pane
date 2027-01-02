package study.pane.app

import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.StandardOpenOption

/** What the log asks of the disk. */
internal open class LogDisk(private val free: () -> Long) {
  /** Gives how much room there is, in bytes. */
  open fun room(): Long = free()

  /** Writes this at the end of a file, all of it or nothing. */
  @Throws(IOException::class)
  open fun append(file: File, bytes: ByteArray) {
    FileChannel.open(file.toPath(), StandardOpenOption.CREATE, StandardOpenOption.WRITE).use { out
      ->
      val end = out.size()
      out.position(end)
      try {
        val left = ByteBuffer.wrap(bytes)
        while (left.hasRemaining()) out.write(left)
      } catch (e: IOException) {
        out.truncate(end) // a disk that's full can take a part of it
        throw e
      }
    }
  }
}
